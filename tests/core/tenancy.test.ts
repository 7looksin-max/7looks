import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { Pool } from "pg";
import { resetDb } from "../helpers";
import { createOrganization, withTenant, addLocation, listLocations, inviteStaff, revokeMembership, requireLocation, Forbidden, NotFound } from "../../modules/core/tenancy";

const url = process.env.DATABASE_URL; if (!url) throw new Error("DATABASE_URL required: no mocks allowed");
const pool = new Pool({ connectionString: url });
const org = { country: "IN", currency: "INR", timezone: "Asia/Kolkata" };
let u1: string, u2: string, u3: string, u4: string, u5: string, A: string, B: string, locA1: string, locA2: string, cashierM: string;
const mkUser = async (e: string) => (await pool.query("INSERT INTO users(email) VALUES($1) RETURNING id", [e])).rows[0].id;
const asA = <T>(userId: string, fn: (c: any) => Promise<T>) => withTenant(pool, { userId, orgId: A }, fn);
const asB = <T>(userId: string, fn: (c: any) => Promise<T>) => withTenant(pool, { userId, orgId: B }, fn);
const mkRole = async (orgId: string, name: string, perms: string) =>
  (await pool.query("INSERT INTO roles(organization_id,name,permissions) VALUES($1,$2,$3) RETURNING id", [orgId, name, perms])).rows[0].id;

beforeAll(async () => {
  await resetDb(pool);
  [u1, u2, u3, u4, u5] = [await mkUser("u1@a.io"), await mkUser("u2@b.io"), await mkUser("u3@a.io"), await mkUser("u4@out.io"), await mkUser("u5@a.io")];
  A = await createOrganization(pool, u1, { name: "A", ...org });
  B = await createOrganization(pool, u2, { name: "B", ...org });
  locA1 = await asA(u1, c => addLocation(c, "s1"));
  locA2 = await asA(u1, c => addLocation(c, "s2"));
  await asB(u2, c => addLocation(c, "b1"));
  await asB(u2, c => inviteStaff(c, { email: "x@b.io", roleName: "Owner" }));
  const cashier = await mkRole(A, "cashier", "{sale.create}");
  cashierM = (await pool.query("INSERT INTO memberships(organization_id,user_id,role_id) VALUES($1,$2,$3) RETURNING id", [A, u3, cashier])).rows[0].id;
  await pool.query("INSERT INTO membership_locations VALUES($1,$2,$3)", [A, cashierM, locA1]);
  const inviter = await mkRole(A, "inviter", "{staff.invite}");
  await pool.query("INSERT INTO memberships(organization_id,user_id,role_id) VALUES($1,$2,$3)", [A, u5, inviter]);
});
afterAll(() => pool.end());

describe("M01A tenancy service (real PostgreSQL)", () => {
  it("R01-01 creator becomes org-wide owner and an audit event exists", async () => {
    const m = await pool.query("SELECT org_wide,status FROM memberships WHERE organization_id=$1 AND user_id=$2", [A, u1]);
    expect(m.rows[0]).toEqual({ org_wide: true, status: "active" });
    expect((await pool.query("SELECT 1 FROM audit_events WHERE organization_id=$1 AND action='organization.created'", [A])).rowCount).toBe(1);
  });
  it("R01-08 each tenant sees only its own locations", async () => {
    expect((await asA(u1, c => listLocations(c))).map(l => l.name)).toEqual(["s1", "s2"]);
    expect((await asB(u2, c => listLocations(c))).map(l => l.name)).toEqual(["b1"]);
  });
  it("R30-03 client-supplied tenant id is rejected for non-members", async () => {
    await expect(withTenant(pool, { userId: u2, orgId: A }, async () => 1)).rejects.toThrow(Forbidden);
    await expect(withTenant(pool, { userId: u4, orgId: A }, async () => 1)).rejects.toThrow(Forbidden);
    await expect(withTenant(pool, { userId: u1, orgId: "not-a-uuid" }, async () => 1)).rejects.toThrow(Forbidden);
  });
  it("R15 deny by default: cashier cannot add location or invite", async () => {
    await expect(asA(u3, c => addLocation(c, "x"))).rejects.toThrow(Forbidden);
    await expect(asA(u3, c => inviteStaff(c, { email: "n@a.io", roleName: "cashier" }))).rejects.toThrow(Forbidden);
  });
  it("R01-14 invite retry creates one invite and one audit event", async () => {
    const first = await asA(u1, c => inviteStaff(c, { email: "new@a.io", roleName: "cashier" }));
    const again = await asA(u1, c => inviteStaff(c, { email: "NEW@a.io", roleName: "cashier" }));
    expect(first.created).toBe(true); expect(again.created).toBe(false); expect(again.inviteId).toBe(first.inviteId);
    expect((await pool.query("SELECT 1 FROM invites WHERE organization_id=$1 AND lower(email)='new@a.io'", [A])).rowCount).toBe(1);
    expect((await pool.query("SELECT 1 FROM audit_events WHERE organization_id=$1 AND action='staff.invited' AND target=$2", [A, first.inviteId])).rowCount).toBe(1);
  });
  it("R15 no privilege escalation through invites", async () => {
    await expect(asA(u5, c => inviteStaff(c, { email: "e1@a.io", roleName: "Owner" }))).rejects.toThrow(Forbidden);
    await expect(asA(u5, c => inviteStaff(c, { email: "e2@a.io", roleName: "cashier" }))).rejects.toThrow(Forbidden);
    expect((await asA(u5, c => inviteStaff(c, { email: "e3@a.io", roleName: "inviter" }))).created).toBe(true);
  });
  it("R30-03 branch scope limits a cashier to assigned locations", async () => {
    expect((await asA(u3, c => listLocations(c))).map(l => l.name)).toEqual(["s1"]);
    await asA(u3, c => requireLocation(c, locA1));
    await expect(asA(u3, c => requireLocation(c, locA2))).rejects.toThrow(Forbidden);
  });
  it("users table does not leak other tenants' emails", async () => {
    const emails = (await asA(u1, async c => c.db.query("SELECT email FROM users"))).rows.map((r: any) => r.email).sort();
    expect(emails).toEqual(["u1@a.io", "u3@a.io", "u5@a.io"]);
  });
  it("every tenant table exposes only own-org rows", async () => {
    for (const t of ["roles", "memberships", "locations", "membership_locations", "audit_events", "invites"]) {
      const r = await asA(u1, async c => c.db.query(`SELECT count(*)::int AS n FROM ${t} WHERE organization_id <> $1`, [A]));
      expect(r.rows[0].n, t).toBe(0);
    }
    expect((await asA(u1, async c => c.db.query("SELECT id FROM organizations"))).rows.map((r: any) => r.id)).toEqual([A]);
  });
  it("R30-03 cross-tenant revoke fails and leaves the other tenant untouched", async () => {
    const bm = (await pool.query("SELECT id FROM memberships WHERE organization_id=$1", [B])).rows[0].id;
    await expect(asA(u1, c => revokeMembership(c, bm))).rejects.toThrow(NotFound);
    expect((await pool.query("SELECT status FROM memberships WHERE id=$1", [bm])).rows[0].status).toBe("active");
  });
  it("R30-02 revocation blocks the member on the next request and is audited", async () => {
    await asA(u3, c => listLocations(c)); // works before
    await asA(u1, c => revokeMembership(c, cashierM));
    await expect(asA(u3, c => listLocations(c))).rejects.toThrow(Forbidden);
    expect((await pool.query("SELECT 1 FROM audit_events WHERE organization_id=$1 AND action='membership.revoked'", [A])).rowCount).toBe(1);
  });
});
