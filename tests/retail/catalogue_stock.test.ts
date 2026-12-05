import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { Pool } from "pg";
import { resetDb } from "../helpers";
import { createOrganization, withTenant, addLocation, Forbidden } from "../../modules/core/tenancy";
import type { Ctx } from "../../modules/core/tenancy";
import { createProduct, addVariant, addBarcode, findByBarcode, setProductStatus, listVariants } from "../../modules/retail/catalogue";
import { recordMovement, reserveStock, releaseReservation, getBalances, reconcile } from "../../modules/retail/stock";
import { Conflict, InsufficientStock, Invalid } from "../../modules/retail/errors";

const url = process.env.DATABASE_URL; if (!url) throw new Error("DATABASE_URL required: no mocks allowed");
const pool = new Pool({ connectionString: url, max: 12 });
const org = { country: "IN", currency: "INR", timezone: "Asia/Kolkata" };
let owner: string, owner2: string, clerk: string, cashier: string, A: string, B: string, loc1: string, loc2: string, locB: string;
const asOwner = <T>(fn: (c: Ctx) => Promise<T>) => withTenant(pool, { userId: owner, orgId: A }, fn);
const asB = <T>(fn: (c: Ctx) => Promise<T>) => withTenant(pool, { userId: owner2, orgId: B }, fn);
const as = <T>(userId: string, fn: (c: Ctx) => Promise<T>) => withTenant(pool, { userId, orgId: A }, fn);
const mkUser = async (e: string) => (await pool.query("INSERT INTO users(email) VALUES($1) RETURNING id", [e])).rows[0].id as string;
async function mk(c: Ctx, sku: string, type: "physical" | "digital" | "service" = "physical") {
  const p = await createProduct(c, { name: sku, type });
  await setProductStatus(c, p, "active");
  return addVariant(c, { productId: p, sku, name: sku, price: "130.0000", currency: "INR" });
}
const open = (variantId: string, qty: string, locationId = loc1) => asOwner(c => recordMovement(c, { locationId, variantId, quantity: qty, kind: "opening" }));
const bal = async (variantId: string, locationId = loc1) =>
  (await asOwner(c => getBalances(c))).find(b => b.variant_id === variantId && b.location_id === locationId);

beforeAll(async () => {
  await resetDb(pool);
  [owner, owner2, clerk, cashier] = [await mkUser("o@a.io"), await mkUser("o@b.io"), await mkUser("clerk@a.io"), await mkUser("cashier@a.io")];
  A = await createOrganization(pool, owner, { name: "A", ...org });
  B = await createOrganization(pool, owner2, { name: "B", ...org });
  loc1 = await asOwner(c => addLocation(c, "s1")); loc2 = await asOwner(c => addLocation(c, "s2")); locB = await asB(c => addLocation(c, "b1"));
  const role = async (name: string, perms: string) => (await pool.query("INSERT INTO roles(organization_id,name,permissions) VALUES($1,$2,$3) RETURNING id", [A, name, perms])).rows[0].id;
  const join = async (user: string, roleId: string) => {
    const m = (await pool.query("INSERT INTO memberships(organization_id,user_id,role_id) VALUES($1,$2,$3) RETURNING id", [A, user, roleId])).rows[0].id;
    await pool.query("INSERT INTO membership_locations VALUES($1,$2,$3)", [A, m, loc1]);
  };
  await join(clerk, await role("clerk", "{catalogue.read,stock.read,stock.adjust,stock.reserve}"));
  await join(cashier, await role("cashier", "{catalogue.read,stock.read}"));
});
afterAll(() => pool.end());

describe("01B-1 catalogue (R04) on real PostgreSQL", () => {
  it("product, variant, exact decimal price; barcode scan works only for ACTIVE products", async () => {
    const r = await asOwner(async c => {
      const p = await createProduct(c, { name: "Tee", type: "physical" });
      const v = await addVariant(c, { productId: p, sku: "TEE-M", name: "Tee M", price: "129.9900", currency: "INR" });
      await addBarcode(c, { variantId: v, code: "8901234567890" });
      const draft = await findByBarcode(c, "8901234567890");
      await setProductStatus(c, p, "active");
      const active = await findByBarcode(c, "8901234567890");
      await setProductStatus(c, p, "archived");
      const archived = await findByBarcode(c, "8901234567890");
      return { draft, active, archived };
    });
    expect(r.draft).toBeNull(); expect(r.archived).toBeNull();
    expect(r.active?.sku).toBe("TEE-M"); expect(r.active?.price).toBe("129.9900");
  });
  it("SKU is unique per tenant (case-insensitive) but reusable in another tenant", async () => {
    await asOwner(c => mk(c, "DUP-1"));
    await expect(asOwner(c => mk(c, "dup-1"))).rejects.toThrow(Conflict);
    await asB(c => mk(c, "DUP-1"));
  });
  it("barcode is unambiguous per tenant; same code in another tenant resolves to that tenant only", async () => {
    const [v1, v2] = await asOwner(async c => [await mk(c, "BC-A1"), await mk(c, "BC-A2")]);
    await asOwner(c => addBarcode(c, { variantId: v1, code: "BAR-1" }));
    await expect(asOwner(c => addBarcode(c, { variantId: v2, code: "BAR-1" }))).rejects.toThrow(Conflict);
    const vb = await asB(c => mk(c, "BC-B1"));
    await asB(c => addBarcode(c, { variantId: vb, code: "BAR-1" }));
    expect((await asOwner(c => findByBarcode(c, "BAR-1")))?.sku).toBe("BC-A1");
    expect((await asB(c => findByBarcode(c, "BAR-1")))?.sku).toBe("BC-B1");
  });
  it("tenants never see each other's catalogue", async () => {
    const a = (await asOwner(c => listVariants(c))).map(v => v.sku);
    const b = (await asB(c => listVariants(c))).map(v => v.sku);
    expect(a).not.toContain("BC-B1"); expect(b).not.toContain("BC-A1"); expect(b).toContain("BC-B1");
  });
  it("deny by default: clerk cannot manage catalogue, cashier cannot adjust stock", async () => {
    await expect(as(clerk, c => createProduct(c, { name: "x", type: "physical" }))).rejects.toThrow(Forbidden);
    const v = await asOwner(c => mk(c, "DENY-1"));
    await expect(as(cashier, c => recordMovement(c, { locationId: loc1, variantId: v, quantity: "1", kind: "opening" }))).rejects.toThrow(Forbidden);
  });
});

describe("01B-1 stock ledger (R05) on real PostgreSQL", () => {
  it("opening once, adjustment needs a reason, services hold no stock", async () => {
    const v = await asOwner(c => mk(c, "ST-1"));
    await open(v, "10");
    await expect(open(v, "5")).rejects.toThrow(Conflict);
    await expect(asOwner(c => recordMovement(c, { locationId: loc1, variantId: v, quantity: "-1", kind: "adjustment" }))).rejects.toThrow(Invalid);
    await asOwner(c => recordMovement(c, { locationId: loc1, variantId: v, quantity: "-3", kind: "adjustment", reason: "damaged" }));
    expect(Number((await bal(v))?.on_hand)).toBe(7);
    const svc = await asOwner(c => mk(c, "SVC-1", "service"));
    await expect(open(svc, "1")).rejects.toThrow(Conflict);
  });
  it("a valid decrease works; going below zero is prevented and leaves no trace", async () => {
    const v = await asOwner(c => mk(c, "NEG-1")); await open(v, "5");
    await asOwner(c => recordMovement(c, { locationId: loc1, variantId: v, quantity: "-2", kind: "adjustment", reason: "shrink" }));
    expect(Number((await bal(v))?.on_hand)).toBe(3);
    await expect(asOwner(c => recordMovement(c, { locationId: loc1, variantId: v, quantity: "-10", kind: "adjustment", reason: "x" }))).rejects.toThrow(InsufficientStock);
    expect(Number((await bal(v))?.on_hand)).toBe(3);
    expect((await pool.query("SELECT 1 FROM stock_movements WHERE variant_id=$1", [v])).rowCount).toBe(2);
  });
  it("a decrease with no stock record at all is refused", async () => {
    const v = await asOwner(c => mk(c, "NEG-2"));
    await expect(asOwner(c => recordMovement(c, { locationId: loc1, variantId: v, quantity: "-1", kind: "adjustment", reason: "x" }))).rejects.toThrow(InsufficientStock);
    expect((await pool.query("SELECT 1 FROM stock_movements WHERE variant_id=$1", [v])).rowCount).toBe(0);
  });
  it("the movement ledger is immutable", async () => {
    await expect(asOwner(c => c.db.query("UPDATE stock_movements SET quantity = 99"))).rejects.toThrow();
    await expect(asOwner(c => c.db.query("DELETE FROM stock_movements"))).rejects.toThrow();
  });
  it("movement with the same idempotency key is applied once", async () => {
    const v = await asOwner(c => mk(c, "IDEM-1")); await open(v, "1");
    const m = { locationId: loc1, variantId: v, quantity: "2", kind: "adjustment" as const, reason: "recount", idempotencyKey: "k-idem-1" };
    const a = await asOwner(c => recordMovement(c, m)); const b = await asOwner(c => recordMovement(c, m));
    expect(a.created).toBe(true); expect(b.created).toBe(false); expect(b.movementId).toBe(a.movementId);
    expect(Number((await bal(v))?.on_hand)).toBe(3);
    await expect(asOwner(c => recordMovement(c, { ...m, quantity: "9" }))).rejects.toThrow(Conflict);
  });
  it("reservations reduce available stock, release restores it, retries are safe", async () => {
    const v = await asOwner(c => mk(c, "RES-1")); await open(v, "5");
    const r1 = await asOwner(c => reserveStock(c, { locationId: loc1, variantId: v, quantity: "3", idempotencyKey: "res-1" }));
    const again = await asOwner(c => reserveStock(c, { locationId: loc1, variantId: v, quantity: "3", idempotencyKey: "res-1" }));
    expect(again.created).toBe(false); expect(again.reservationId).toBe(r1.reservationId);
    expect(Number((await bal(v))?.available)).toBe(2);
    await expect(asOwner(c => reserveStock(c, { locationId: loc1, variantId: v, quantity: "3" }))).rejects.toThrow(InsufficientStock);
    expect(await asOwner(c => releaseReservation(c, r1.reservationId))).toBe(true);
    expect(await asOwner(c => releaseReservation(c, r1.reservationId))).toBe(false);
    expect(Number((await bal(v))?.available)).toBe(5);
  });
  it("cannot remove stock that is reserved", async () => {
    const v = await asOwner(c => mk(c, "RES-2")); await open(v, "5");
    await asOwner(c => reserveStock(c, { locationId: loc1, variantId: v, quantity: "3" }));
    await expect(asOwner(c => recordMovement(c, { locationId: loc1, variantId: v, quantity: "-3", kind: "adjustment", reason: "x" }))).rejects.toThrow(InsufficientStock);
  });
  it("CONCURRENT last unit: of 8 simultaneous reservations exactly one succeeds", async () => {
    const v = await asOwner(c => mk(c, "LAST-1")); await open(v, "1");
    const res = await Promise.allSettled(Array.from({ length: 8 }, () => asOwner(c => reserveStock(c, { locationId: loc1, variantId: v, quantity: "1" }))));
    expect(res.filter(r => r.status === "fulfilled").length).toBe(1);
    for (const r of res) if (r.status === "rejected") expect(r.reason).toBeInstanceOf(InsufficientStock);
    const b = await bal(v); expect(Number(b?.reserved)).toBe(1); expect(Number(b?.available)).toBe(0);
  });
  it("CONCURRENT adjustments cannot drive stock negative", async () => {
    const v = await asOwner(c => mk(c, "CONC-2")); await open(v, "5");
    const res = await Promise.allSettled(Array.from({ length: 3 }, () => asOwner(c => recordMovement(c, { locationId: loc1, variantId: v, quantity: "-3", kind: "adjustment", reason: "race" }))));
    expect(res.filter(r => r.status === "fulfilled").length).toBe(1);
    expect(Number((await bal(v))?.on_hand)).toBe(2);
  });
  it("branch scope: clerk assigned to s1 cannot touch s2 and sees only s1 balances", async () => {
    const v = await asOwner(c => mk(c, "BR-1")); await open(v, "4", loc1); await open(v, "6", loc2);
    await expect(as(clerk, c => recordMovement(c, { locationId: loc2, variantId: v, quantity: "1", kind: "adjustment", reason: "x" }))).rejects.toThrow(Forbidden);
    await as(clerk, c => recordMovement(c, { locationId: loc1, variantId: v, quantity: "1", kind: "adjustment", reason: "found" }));
    const rows = await as(clerk, c => getBalances(c));
    expect(rows.length).toBeGreaterThan(0); expect(rows.every(r => r.location_id === loc1)).toBe(true);
  });
  it("stock in another tenant's location is refused", async () => {
    const v = await asOwner(c => mk(c, "XT-1"));
    await expect(asOwner(c => recordMovement(c, { locationId: locB, variantId: v, quantity: "1", kind: "opening" }))).rejects.toThrow(Forbidden);
  });
  it("projection reconciles with the ledger and active reservations", async () => {
    expect(await asOwner(c => reconcile(c))).toEqual([]);
    const sum = await pool.query("SELECT coalesce(sum(quantity),0)::text AS s FROM stock_movements WHERE organization_id=$1", [A]);
    const on = await pool.query("SELECT coalesce(sum(on_hand),0)::text AS s FROM stock_balances WHERE organization_id=$1", [A]);
    expect(Number(on.rows[0].s)).toBe(Number(sum.rows[0].s));
  });
});
