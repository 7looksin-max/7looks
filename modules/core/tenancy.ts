// M01A tenancy service. Tenant comes ONLY from a verified active membership, never from the request.
// Covers R01-01, R01-08, R01-14, R15-01/02, R30-02, R30-03, R30-06 at service level (no HTTP layer yet).
import type { Pool, PoolClient } from "pg";
import { randomUUID } from "node:crypto";

export class Forbidden extends Error { constructor(m = "forbidden") { super(m); this.name = "Forbidden"; } }
export class NotFound extends Error { constructor(m = "not found") { super(m); this.name = "NotFound"; } }

export type Ctx = {
  userId: string; orgId: string; membershipId: string;
  permissions: string[]; orgWide: boolean; correlationId: string; db: PoolClient;
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function tx<T>(pool: Pool, fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    await c.query("SET LOCAL ROLE app_user"); // RLS applies from here
    const r = await fn(c);
    await c.query("COMMIT");
    return r;
  } catch (e) { await c.query("ROLLBACK"); throw e; } finally { c.release(); }
}

export function need(ctx: Ctx, perm: string) {
  if (!(ctx.permissions.includes("*") || ctx.permissions.includes(perm))) throw new Forbidden(`missing ${perm}`);
}

export async function withTenant<T>(pool: Pool, req: { userId: string; orgId: string; correlationId?: string }, fn: (ctx: Ctx) => Promise<T>): Promise<T> {
  if (!UUID.test(req.userId) || !UUID.test(req.orgId)) throw new Forbidden("not an active member");
  return tx(pool, async (db) => {
    await db.query("SELECT set_config('app.org_id',$1,true), set_config('app.user_id',$2,true)", [req.orgId, req.userId]);
    const m = await db.query(
      `SELECT m.id, m.org_wide, r.permissions FROM memberships m
       JOIN roles r ON r.organization_id=m.organization_id AND r.id=m.role_id
       WHERE m.user_id=$1 AND m.status='active'`, [req.userId]);
    if (m.rowCount !== 1) throw new Forbidden("not an active member"); // same error for unknown org and non-member
    const row = m.rows[0];
    return fn({ userId: req.userId, orgId: req.orgId, membershipId: row.id, permissions: row.permissions,
      orgWide: row.org_wide, correlationId: req.correlationId ?? randomUUID(), db });
  });
}

async function audit(ctx: Ctx, action: string, target?: string) {
  await ctx.db.query("INSERT INTO audit_events(organization_id,actor_membership_id,action,target,correlation_id) VALUES($1,$2,$3,$4,$5)",
    [ctx.orgId, ctx.membershipId, action, target ?? null, ctx.correlationId]);
}

// R01-01
export async function createOrganization(pool: Pool, userId: string, i: { name: string; country: string; currency: string; timezone: string }): Promise<string> {
  const correlationId = randomUUID();
  return tx(pool, async (db) => {
    const orgId: string = (await db.query("SELECT gen_random_uuid() AS id")).rows[0].id;
    await db.query("SELECT set_config('app.org_id',$1,true), set_config('app.user_id',$2,true)", [orgId, userId]);
    await db.query("INSERT INTO organizations(id,name,country,currency,timezone) VALUES($1,$2,$3,$4,$5)", [orgId, i.name, i.country, i.currency, i.timezone]);
    const roleId = (await db.query("INSERT INTO roles(organization_id,name,permissions) VALUES($1,'Owner','{*}') RETURNING id", [orgId])).rows[0].id;
    const mId = (await db.query("INSERT INTO memberships(organization_id,user_id,role_id,org_wide) VALUES($1,$2,$3,true) RETURNING id", [orgId, userId, roleId])).rows[0].id;
    await db.query("INSERT INTO audit_events(organization_id,actor_membership_id,action,target,correlation_id) VALUES($1,$2,'organization.created',$4,$3)", [orgId, mId, correlationId, orgId]);
    return orgId;
  });
}

// R01-08
export async function addLocation(ctx: Ctx, name: string): Promise<string> {
  need(ctx, "location.create");
  const id = (await ctx.db.query("INSERT INTO locations(organization_id,name) VALUES($1,$2) RETURNING id", [ctx.orgId, name])).rows[0].id;
  await audit(ctx, "location.created", id);
  return id;
}

export async function listLocations(ctx: Ctx): Promise<{ id: string; name: string }[]> {
  return (await ctx.db.query("SELECT id,name FROM locations l WHERE has_location_access($1,l.id) ORDER BY name", [ctx.membershipId])).rows;
}

// R30-03 branch scope
export async function requireLocation(ctx: Ctx, locationId: string) {
  const r = await ctx.db.query("SELECT has_location_access($1,id) AS ok FROM locations WHERE id=$2", [ctx.membershipId, locationId]);
  if (r.rowCount !== 1 || !r.rows[0].ok) throw new Forbidden("no access to location");
}

// R01-14 idempotent invite; cannot grant more than you hold (segregation / no escalation)
export async function inviteStaff(ctx: Ctx, i: { email: string; roleName: string }): Promise<{ inviteId: string; created: boolean }> {
  need(ctx, "staff.invite");
  const role = (await ctx.db.query("SELECT id,permissions FROM roles WHERE name=$1", [i.roleName])).rows[0];
  if (!role) throw new NotFound("role");
  if (!ctx.permissions.includes("*") && role.permissions.some((p: string) => !ctx.permissions.includes(p)))
    throw new Forbidden("cannot grant permissions you do not hold");
  const ins = await ctx.db.query(
    `INSERT INTO invites(organization_id,email,role_id,invited_by) VALUES($1,$2,$3,$4)
     ON CONFLICT (organization_id, lower(email)) WHERE status='pending' DO NOTHING RETURNING id`,
    [ctx.orgId, i.email, role.id, ctx.membershipId]);
  if (ins.rowCount === 1) { await audit(ctx, "staff.invited", ins.rows[0].id); return { inviteId: ins.rows[0].id, created: true }; }
  const ex = await ctx.db.query("SELECT id FROM invites WHERE lower(email)=lower($1) AND status='pending'", [i.email]);
  return { inviteId: ex.rows[0].id, created: false };
}

// R30-02 revocation: effective on the very next request (membership checked every call)
export async function revokeMembership(ctx: Ctx, membershipId: string) {
  need(ctx, "staff.manage");
  if (membershipId === ctx.membershipId) throw new Forbidden("cannot revoke self");
  const r = await ctx.db.query("UPDATE memberships SET status='revoked' WHERE id=$1 AND status<>'revoked' RETURNING id", [membershipId]);
  if (r.rowCount !== 1) throw new NotFound("membership"); // other tenant's id is invisible under RLS
  await audit(ctx, "membership.revoked", membershipId);
}

// R01-14 accept: user must have a VERIFIED email matching the invite; generic error hides why (no oracle).
export async function acceptInvite(pool: Pool, userId: string, orgId: string, inviteId: string): Promise<string> {
  if (![userId, orgId, inviteId].every((v) => UUID.test(v))) throw new Forbidden("invite not valid");
  return tx(pool, async (db) => {
    await db.query("SELECT set_config('app.org_id',$1,true), set_config('app.user_id',$2,true)", [orgId, userId]);
    const u = await db.query("SELECT email FROM users WHERE id=$1 AND email_verified_at IS NOT NULL", [userId]);
    if (u.rowCount !== 1) throw new Forbidden("invite not valid");
    const inv = await db.query(
      "SELECT id,role_id,status FROM invites WHERE id=$1 AND lower(email)=lower($2) AND status IN ('pending','accepted') AND expires_at > now()",
      [inviteId, u.rows[0].email]);
    if (inv.rowCount !== 1) throw new Forbidden("invite not valid");
    const existing = await db.query("SELECT id,status FROM memberships WHERE user_id=$1", [userId]);
    if (inv.rows[0].status === "accepted") { // retry
      if (existing.rowCount === 1 && existing.rows[0].status === "active") return existing.rows[0].id as string;
      throw new Forbidden("invite not valid");
    }
    if (existing.rowCount === 1 && existing.rows[0].status === "active") { // already a member: never change their role
      await db.query("UPDATE invites SET status='accepted' WHERE id=$1", [inviteId]);
      return existing.rows[0].id as string;
    }
    const m = await db.query(
      `INSERT INTO memberships(organization_id,user_id,role_id,status,org_wide) VALUES($1,$2,$3,'active',false)
       ON CONFLICT (organization_id,user_id) DO UPDATE SET status='active', role_id=EXCLUDED.role_id, org_wide=false RETURNING id`,
      [orgId, userId, inv.rows[0].role_id]);
    const mid: string = m.rows[0].id;
    await db.query("DELETE FROM membership_locations WHERE membership_id=$1", [mid]); // no stale branch grants after re-join
    await db.query("UPDATE invites SET status='accepted' WHERE id=$1", [inviteId]);
    await db.query("INSERT INTO audit_events(organization_id,actor_membership_id,action,target,correlation_id) VALUES($1,$2,'staff.joined',$3,$4)",
      [orgId, mid, mid, randomUUID()]);
    return mid;
  });
}
