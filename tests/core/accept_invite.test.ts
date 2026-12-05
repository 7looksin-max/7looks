import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { Pool } from "pg";
import { resetDb } from "../helpers";
import { createOrganization, withTenant, addLocation, inviteStaff, revokeMembership, acceptInvite, Forbidden } from "../../modules/core/tenancy";

const url = process.env.DATABASE_URL; if (!url) throw new Error("DATABASE_URL required: no mocks allowed");
const pool = new Pool({ connectionString: url });
const org = { country: "IN", currency: "INR", timezone: "Asia/Kolkata" };
let owner: string, owner2: string, invitee: string, other: string, unv: string, exp: string, cx: string, A: string, B: string, inv1: string, mem1: string;
const mkUser = async (e: string, verified = true) =>
  (await pool.query("INSERT INTO users(email,email_verified_at) VALUES($1,$2) RETURNING id", [e, verified ? new Date() : null])).rows[0].id as string;
const asA = <T>(fn: (c: any) => Promise<T>) => withTenant(pool, { userId: owner, orgId: A }, fn);
const count = async (sql: string, p: any[]) => (await pool.query(sql, p)).rowCount;

beforeAll(async () => {
  await resetDb(pool);
  owner = await mkUser("o@a.io"); owner2 = await mkUser("o2@b.io"); invitee = await mkUser("i@a.io"); other = await mkUser("x@a.io");
  unv = await mkUser("unv@a.io", false); exp = await mkUser("e@a.io"); cx = await mkUser("cx@a.io");
  A = await createOrganization(pool, owner, { name: "A", ...org });
  B = await createOrganization(pool, owner2, { name: "B", ...org });
  await pool.query("INSERT INTO roles(organization_id,name,permissions) VALUES($1,'cashier','{sale.create}')", [A]);
});
afterAll(() => pool.end());

describe("R01-14 accept invite (real PostgreSQL)", () => {
  it("verified invitee joins with the invited role, invite closes, audit written", async () => {
    inv1 = (await asA(c => inviteStaff(c, { email: "i@a.io", roleName: "cashier" }))).inviteId;
    mem1 = await acceptInvite(pool, invitee, A, inv1);
    const m = (await pool.query("SELECT status,org_wide FROM memberships WHERE id=$1", [mem1])).rows[0];
    expect(m).toEqual({ status: "active", org_wide: false });
    expect((await pool.query("SELECT status FROM invites WHERE id=$1", [inv1])).rows[0].status).toBe("accepted");
    expect(await count("SELECT 1 FROM audit_events WHERE action='staff.joined' AND target=$1", [mem1])).toBe(1);
    await withTenant(pool, { userId: invitee, orgId: A }, async (c) => expect(c.membershipId).toBe(mem1));
  });
  it("unverified email cannot accept", async () => {
    const id = (await asA(c => inviteStaff(c, { email: "unv@a.io", roleName: "cashier" }))).inviteId;
    await expect(acceptInvite(pool, unv, A, id)).rejects.toThrow(Forbidden);
    expect(await count("SELECT 1 FROM memberships WHERE user_id=$1", [unv])).toBe(0);
  });
  it("a different user cannot accept someone else's invite", async () => {
    const id = (await asA(c => inviteStaff(c, { email: "w@a.io", roleName: "cashier" }))).inviteId;
    await expect(acceptInvite(pool, other, A, id)).rejects.toThrow(Forbidden);
    expect(await count("SELECT 1 FROM memberships WHERE user_id=$1", [other])).toBe(0);
  });
  it("retrying accept returns the same membership, no duplicate", async () => {
    expect(await acceptInvite(pool, invitee, A, inv1)).toBe(mem1);
    expect(await count("SELECT 1 FROM memberships WHERE user_id=$1", [invitee])).toBe(1);
  });
  it("expired invite is refused", async () => {
    const id = (await asA(c => inviteStaff(c, { email: "e@a.io", roleName: "cashier" }))).inviteId;
    await pool.query("UPDATE invites SET expires_at = now() - interval '1 day' WHERE id=$1", [id]);
    await expect(acceptInvite(pool, exp, A, id)).rejects.toThrow(Forbidden);
  });
  it("invite id cannot be used against another tenant", async () => {
    const id = (await asA(c => inviteStaff(c, { email: "cx@a.io", roleName: "cashier" }))).inviteId;
    await expect(acceptInvite(pool, cx, B, id)).rejects.toThrow(Forbidden);
    expect(await count("SELECT 1 FROM memberships WHERE user_id=$1", [cx])).toBe(0);
  });
  it("revoked member re-invited is reactivated without stale branch access", async () => {
    const loc = await asA(c => addLocation(c, "r1"));
    await pool.query("INSERT INTO membership_locations VALUES($1,$2,$3)", [A, mem1, loc]);
    await asA(c => revokeMembership(c, mem1));
    const id = (await asA(c => inviteStaff(c, { email: "i@a.io", roleName: "cashier" }))).inviteId;
    expect(await acceptInvite(pool, invitee, A, id)).toBe(mem1);
    expect((await pool.query("SELECT status FROM memberships WHERE id=$1", [mem1])).rows[0].status).toBe("active");
    expect(await count("SELECT 1 FROM membership_locations WHERE membership_id=$1", [mem1])).toBe(0);
  });
});
