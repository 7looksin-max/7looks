// Needs real PostgreSQL: DATABASE_URL=postgres://superuser... ; applies migration, then runs as app_user.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { Client } from "pg";
import { readFileSync, readdirSync } from "node:fs";
const url = process.env.DATABASE_URL; if (!url) throw new Error("DATABASE_URL required: no mocks allowed");
const admin = new Client({ connectionString: url });
let A: string, B: string, locA: string, locB: string, mA: string, userA: string;
const asTenant = async (org: string | null, fn: (c: Client) => Promise<any>) => {
  await admin.query("BEGIN"); await admin.query("SET LOCAL ROLE app_user");
  await admin.query("SELECT set_config('app.org_id',$1,true)", [org ?? ""]);
  try { return await fn(admin); } finally { await admin.query("ROLLBACK"); }
};
beforeAll(async () => {
  await admin.connect();
  await admin.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  for (const f of readdirSync("packages/db/migrations").sort()) await admin.query(readFileSync("packages/db/migrations/"+f,"utf8"));
  const o = async (n: string) => (await admin.query("INSERT INTO organizations(name,country,currency,timezone) VALUES($1,'IN','INR','Asia/Kolkata') RETURNING id",[n])).rows[0].id;
  A = await o("A"); B = await o("B");
  userA = (await admin.query("INSERT INTO users(email) VALUES('a@x.io') RETURNING id")).rows[0].id;
  const role = async (org: string) => (await admin.query("INSERT INTO roles(organization_id,name) VALUES($1,'cashier') RETURNING id",[org])).rows[0].id;
  const rA = await role(A); await role(B);
  locA = (await admin.query("INSERT INTO locations(organization_id,name) VALUES($1,'s1') RETURNING id",[A])).rows[0].id;
  locB = (await admin.query("INSERT INTO locations(organization_id,name) VALUES($1,'s1') RETURNING id",[B])).rows[0].id;
  mA = (await admin.query("INSERT INTO memberships(organization_id,user_id,role_id) VALUES($1,$2,$3) RETURNING id",[A,userA,rA])).rows[0].id;
});
afterAll(() => admin.end());
describe("M01A tenant isolation", () => {
  it("A reads only A locations", () => asTenant(A, async c => { const r = await c.query("SELECT id FROM locations"); expect(r.rows.map(x=>x.id)).toEqual([locA]); }));
  it("no tenant set => zero rows", () => asTenant(null, async c => { expect((await c.query("SELECT 1 FROM locations")).rowCount).toBe(0); }));
  it("A cannot write B rows (RLS)", () => asTenant(A, async c => { await expect(c.query("INSERT INTO locations(organization_id,name) VALUES($1,'x')",[B])).rejects.toThrow(/row-level security/i); }));
  it("composite FK blocks cross-tenant link", async () => {
    await expect(admin.query("INSERT INTO membership_locations VALUES($1,$2,$3)",[A,mA,locB])).rejects.toThrow(/foreign key/i); });
  it("duplicate membership rejected", async () => {
    const role = (await admin.query("SELECT id FROM roles WHERE organization_id=$1",[A])).rows[0].id;
    await expect(admin.query("INSERT INTO memberships(organization_id,user_id,role_id) VALUES($1,$2,$3)",[A,userA,role])).rejects.toThrow(/unique/i); });
  it("branch-scoped member: no assignment => no access, assigned => access", async () => {
    await asTenant(A, async c => expect((await c.query("SELECT has_location_access($1,$2)",[mA,locA])).rows[0].has_location_access).toBe(false));
    await admin.query("INSERT INTO membership_locations VALUES($1,$2,$3)",[A,mA,locA]);
    await asTenant(A, async c => expect((await c.query("SELECT has_location_access($1,$2)",[mA,locA])).rows[0].has_location_access).toBe(true)); });
  it("audit is append-only", async () => {
    await admin.query("INSERT INTO audit_events(organization_id,action,correlation_id) VALUES($1,'t',gen_random_uuid())",[A]);
    await expect(admin.query("UPDATE audit_events SET action='x'")).rejects.toThrow(/append-only/); });
  it("app_user has no BYPASSRLS", async () => { expect((await admin.query("SELECT rolbypassrls FROM pg_roles WHERE rolname='app_user'")).rows[0].rolbypassrls).toBe(false); });
});
