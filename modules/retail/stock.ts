// R05 stock slice: R05-01 available/reserved, R05-02 locations, R05-03 opening, R05-04 adjustments,
// R05-08 atomic reservations, R05-09 immutable ledger, R05-12 negative stock prevention, R05-11 reconciliation.
import { NotFound, need, requireLocation } from "../core/tenancy";
import type { Ctx } from "../core/tenancy";
import { Conflict, InsufficientStock, Invalid } from "./errors";
import { auditEvent, decimal } from "./util";

const pgCode = (e: unknown) => (e as any)?.code as string | undefined;
const isStockCheck = (e: unknown) => pgCode(e) === "23514" && (e as any)?.table === "stock_balances";

export type Movement = { locationId: string; variantId: string; quantity: string; kind: "opening" | "adjustment"; reason?: string; idempotencyKey?: string };

async function requirePhysical(ctx: Ctx, variantId: string) {
  const v = await ctx.db.query("SELECT p.type FROM variants v JOIN products p ON p.organization_id=v.organization_id AND p.id=v.product_id WHERE v.id=$1", [variantId]);
  if (v.rowCount !== 1) throw new NotFound("variant");
  if (v.rows[0].type !== "physical") throw new Conflict("only physical products hold stock");
}

export async function recordMovement(ctx: Ctx, m: Movement): Promise<{ movementId: string; created: boolean }> {
  need(ctx, "stock.adjust");
  const qty = decimal(m.quantity, "quantity", { signed: true, nonZero: true });
  if (m.kind === "opening" && Number(qty) < 0) throw new Invalid("opening stock must be positive");
  if (m.kind === "adjustment" && !m.reason?.trim()) throw new Invalid("reason is required for adjustments");
  await requireLocation(ctx, m.locationId);
  await requirePhysical(ctx, m.variantId);
  let r;
  try {
    r = await ctx.db.query(
      `INSERT INTO stock_movements(organization_id,location_id,variant_id,quantity,kind,reason,idempotency_key,created_by,correlation_id)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (organization_id,idempotency_key) DO NOTHING RETURNING id`,
      [ctx.orgId, m.locationId, m.variantId, qty, m.kind, m.reason ?? null, m.idempotencyKey ?? null, ctx.membershipId, ctx.correlationId]);
  } catch (e) {
    if (isStockCheck(e)) throw new InsufficientStock("stock cannot go below zero or below reserved quantity");
    if (pgCode(e) === "23505") throw new Conflict("opening stock already recorded");
    throw e;
  }
  if (r.rowCount === 1) { await auditEvent(ctx, "stock.moved", r.rows[0].id); return { movementId: r.rows[0].id, created: true }; }
  const ex = (await ctx.db.query("SELECT id,location_id,variant_id,quantity,kind FROM stock_movements WHERE idempotency_key=$1", [m.idempotencyKey])).rows[0];
  if (!ex || ex.location_id !== m.locationId || ex.variant_id !== m.variantId || Number(ex.quantity) !== Number(qty) || ex.kind !== m.kind)
    throw new Conflict("idempotency key reused with a different request");
  return { movementId: ex.id, created: false };
}

// Atomic: the UPDATE's WHERE re-checks available stock after row lock, so two buyers cannot both take the last unit.
export async function reserveStock(ctx: Ctx, i: { locationId: string; variantId: string; quantity: string; reference?: string; idempotencyKey?: string }): Promise<{ reservationId: string; created: boolean }> {
  need(ctx, "stock.reserve");
  const qty = decimal(i.quantity, "quantity", { positive: true });
  await requireLocation(ctx, i.locationId);
  const ins = await ctx.db.query(
    `INSERT INTO stock_reservations(organization_id,location_id,variant_id,quantity,reference,idempotency_key,created_by)
     VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (organization_id,idempotency_key) DO NOTHING RETURNING id`,
    [ctx.orgId, i.locationId, i.variantId, qty, i.reference ?? null, i.idempotencyKey ?? null, ctx.membershipId]);
  if (ins.rowCount === 1) {
    const u = await ctx.db.query(
      `UPDATE stock_balances SET reserved = reserved + $4 WHERE organization_id=$1 AND location_id=$2 AND variant_id=$3 AND on_hand - reserved >= $4 RETURNING 1`,
      [ctx.orgId, i.locationId, i.variantId, qty]);
    if (u.rowCount !== 1) throw new InsufficientStock("not enough available stock"); // transaction rolls the reservation row back
    return { reservationId: ins.rows[0].id, created: true };
  }
  const ex = (await ctx.db.query("SELECT id,location_id,variant_id,quantity FROM stock_reservations WHERE idempotency_key=$1", [i.idempotencyKey])).rows[0];
  if (!ex || ex.location_id !== i.locationId || ex.variant_id !== i.variantId || Number(ex.quantity) !== Number(qty))
    throw new Conflict("idempotency key reused with a different request");
  return { reservationId: ex.id, created: false };
}

// true = released now, false = was already released (safe retry)
export async function releaseReservation(ctx: Ctx, reservationId: string): Promise<boolean> {
  need(ctx, "stock.reserve");
  const r = await ctx.db.query("UPDATE stock_reservations SET status='released' WHERE id=$1 AND status='active' RETURNING location_id,variant_id,quantity", [reservationId]);
  if (r.rowCount === 1) {
    const x = r.rows[0];
    await requireLocation(ctx, x.location_id);
    await ctx.db.query("UPDATE stock_balances SET reserved = reserved - $4 WHERE organization_id=$1 AND location_id=$2 AND variant_id=$3", [ctx.orgId, x.location_id, x.variant_id, x.quantity]);
    return true;
  }
  const s = await ctx.db.query("SELECT status FROM stock_reservations WHERE id=$1", [reservationId]);
  if (s.rowCount === 1 && s.rows[0].status === "released") return false;
  throw new NotFound("reservation");
}

export async function getBalances(ctx: Ctx): Promise<{ location_id: string; variant_id: string; on_hand: string; reserved: string; available: string }[]> {
  need(ctx, "stock.read");
  return (await ctx.db.query(
    `SELECT b.location_id,b.variant_id,b.on_hand,b.reserved,(b.on_hand-b.reserved) AS available
     FROM stock_balances b WHERE has_location_access($1,b.location_id) ORDER BY b.location_id,b.variant_id`, [ctx.membershipId])).rows;
}

// R05-11: projection must equal the ledger; reserved must equal active reservations. Empty array = reconciled.
export async function reconcile(ctx: Ctx) {
  need(ctx, "stock.read");
  return (await ctx.db.query(
    `SELECT location_id, variant_id, b.on_hand, m.ledger, b.reserved, r.active_reserved
     FROM stock_balances b
     FULL JOIN (SELECT location_id,variant_id,sum(quantity) AS ledger FROM stock_movements GROUP BY 1,2) m USING (location_id,variant_id)
     FULL JOIN (SELECT location_id,variant_id,sum(quantity) AS active_reserved FROM stock_reservations WHERE status='active' GROUP BY 1,2) r USING (location_id,variant_id)
     WHERE (coalesce(b.on_hand,0) <> coalesce(m.ledger,0) OR coalesce(b.reserved,0) <> coalesce(r.active_reserved,0))
       AND has_location_access($1,location_id)`, [ctx.membershipId])).rows;
}
