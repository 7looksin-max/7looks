import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { Pool } from "pg";
import { resetDb } from "../helpers";
import { buildApp } from "../../apps/api/src/app";
import { hashToken, issueSession } from "../../apps/api/src/sessions";

const url = process.env.DATABASE_URL; if (!url) throw new Error("DATABASE_URL required: no mocks allowed");
const pool = new Pool({ connectionString: url });
let app: Awaited<ReturnType<typeof buildApp>>;
let u1: string, u2: string, u3: string, u4: string, u5: string, t1: string, t2: string, t3: string, t4: string, t5: string, A: string, B: string, cashierM: string, invId: string;

const call = (o: { method: string; url: string; token?: string; org?: string; body?: unknown; headers?: Record<string, string> }) =>
  app.getHttpAdapter().getInstance().inject({ method: o.method as any, url: o.url, payload: o.body as any,
    headers: { ...(o.token ? { authorization: `Bearer ${o.token}` } : {}), ...(o.org ? { "x-org-id": o.org } : {}), ...(o.headers ?? {}) } });
const mkUser = async (e: string, verified = true) =>
  (await pool.query("INSERT INTO users(email,email_verified_at) VALUES($1,$2) RETURNING id", [e, verified ? new Date() : null])).rows[0].id as string;
const org = { country: "IN", currency: "INR", timezone: "Asia/Kolkata" };

beforeAll(async () => {
  await resetDb(pool);
  app = await buildApp(pool);
  u1 = await mkUser("o@a.io"); u2 = await mkUser("o2@b.io"); u3 = await mkUser("c@a.io"); u4 = await mkUser("i@a.io"); u5 = await mkUser("unv@a.io", false);
  [t1, t2, t3, t4, t5] = [await issueSession(pool, u1), await issueSession(pool, u2), await issueSession(pool, u3), await issueSession(pool, u4), await issueSession(pool, u5)];
  A = (await call({ method: "POST", url: "/v1/organizations", token: t1, body: { name: "A", ...org } })).json().id;
  B = (await call({ method: "POST", url: "/v1/organizations", token: t2, body: { name: "B", ...org } })).json().id;
  const role = (await pool.query("INSERT INTO roles(organization_id,name,permissions) VALUES($1,'cashier','{sale.create}') RETURNING id", [A])).rows[0].id;
  cashierM = (await pool.query("INSERT INTO memberships(organization_id,user_id,role_id) VALUES($1,$2,$3) RETURNING id", [A, u3, role])).rows[0].id;
});
afterAll(async () => { await app.close(); await pool.end(); });

describe("M01A HTTP API (real PostgreSQL, NestJS + Fastify)", () => {
  it("rejects missing and garbage tokens with problem+json", async () => {
    const a = await call({ method: "GET", url: "/v1/me" });
    expect(a.statusCode).toBe(401); expect(a.headers["content-type"]).toContain("application/problem+json");
    expect((await call({ method: "GET", url: "/v1/me", token: "x".repeat(43) })).statusCode).toBe(401);
  });
  it("valid session identifies the user", async () => {
    const r = await call({ method: "GET", url: "/v1/me", token: t1 });
    expect(r.statusCode).toBe(200); expect(r.json().userId).toBe(u1);
  });
  it("organization input is validated server-side", async () => {
    const r = await call({ method: "POST", url: "/v1/organizations", token: t1, body: { name: "X", country: "IN", currency: "inr", timezone: "Asia/Kolkata" } });
    expect(r.statusCode).toBe(422);
    expect((await call({ method: "POST", url: "/v1/organizations", token: t1, body: { name: "X", country: "IN", currency: "INR", timezone: "Mars/Base" } })).statusCode).toBe(422);
  });
  it("owner adds and lists locations; other tenant and missing header are refused", async () => {
    expect((await call({ method: "POST", url: "/v1/locations", token: t1, org: A, body: { name: "s1" } })).statusCode).toBe(201);
    const l = await call({ method: "GET", url: "/v1/locations", token: t1, org: A });
    expect(l.json().items.map((x: any) => x.name)).toEqual(["s1"]);
    expect((await call({ method: "GET", url: "/v1/locations", token: t2, org: A })).statusCode).toBe(403);
    expect((await call({ method: "GET", url: "/v1/locations", token: t1 })).statusCode).toBe(400);
  });
  it("cashier without permission cannot add a location", async () => {
    expect((await call({ method: "POST", url: "/v1/locations", token: t3, org: A, body: { name: "x" } })).statusCode).toBe(403);
  });
  it("invite is idempotent over HTTP (201 then 200, same id)", async () => {
    const body = { email: "i@a.io", roleName: "cashier" };
    const a = await call({ method: "POST", url: "/v1/invites", token: t1, org: A, body });
    const b = await call({ method: "POST", url: "/v1/invites", token: t1, org: A, body });
    expect(a.statusCode).toBe(201); expect(b.statusCode).toBe(200); expect(b.json().id).toBe(a.json().id);
    invId = a.json().id;
  });
  it("accept: unverified email refused; verified invitee joins; retry is safe", async () => {
    const un = (await call({ method: "POST", url: "/v1/invites", token: t1, org: A, body: { email: "unv@a.io", roleName: "cashier" } })).json().id;
    expect((await call({ method: "POST", url: `/v1/organizations/${A}/invites/${un}/accept`, token: t5 })).statusCode).toBe(403);
    const ok = await call({ method: "POST", url: `/v1/organizations/${A}/invites/${invId}/accept`, token: t4 });
    expect(ok.statusCode).toBe(200);
    const again = await call({ method: "POST", url: `/v1/organizations/${A}/invites/${invId}/accept`, token: t4 });
    expect(again.json().membershipId).toBe(ok.json().membershipId);
  });
  it("cross-tenant revoke is 404 and changes nothing", async () => {
    const r = await call({ method: "POST", url: `/v1/memberships/${cashierM}/revoke`, token: t2, org: B });
    expect(r.statusCode).toBe(404);
    expect((await pool.query("SELECT status FROM memberships WHERE id=$1", [cashierM])).rows[0].status).toBe("active");
  });
  it("revoking a member blocks them on the next request", async () => {
    expect((await call({ method: "GET", url: "/v1/locations", token: t3, org: A })).statusCode).toBe(200);
    expect((await call({ method: "POST", url: `/v1/memberships/${cashierM}/revoke`, token: t1, org: A })).statusCode).toBe(204);
    expect((await call({ method: "GET", url: "/v1/locations", token: t3, org: A })).statusCode).toBe(403);
  });
  it("logout revokes the session", async () => {
    expect((await call({ method: "POST", url: "/v1/sessions/current/revoke", token: t4 })).statusCode).toBe(204);
    expect((await call({ method: "GET", url: "/v1/me", token: t4 })).statusCode).toBe(401);
  });
  it("expired session is refused", async () => {
    const t = await issueSession(pool, u1);
    await pool.query("UPDATE sessions SET expires_at = now() - interval '1 second' WHERE token_hash=$1", [hashToken(t)]);
    expect((await call({ method: "GET", url: "/v1/me", token: t })).statusCode).toBe(401);
  });
  it("correlation id: valid one echoed, invalid one replaced, present in problem body", async () => {
    const id = "11111111-2222-4333-8444-555555555555";
    const ok = await call({ method: "GET", url: "/v1/me", token: t1, headers: { "x-correlation-id": id } });
    expect(ok.headers["x-correlation-id"]).toBe(id);
    const bad = await call({ method: "GET", url: "/v1/locations", token: t1, headers: { "x-correlation-id": "evil\\nvalue" } });
    expect(bad.headers["x-correlation-id"]).toMatch(/^[0-9a-f-]{36}$/);
    expect(bad.json().correlationId).toBe(bad.headers["x-correlation-id"]);
  });
  it("tokens are stored only as hashes and app_user cannot read the sessions table", async () => {
    expect((await pool.query("SELECT 1 FROM sessions WHERE token_hash=$1", [t1])).rowCount).toBe(0);
    const c = await pool.connect();
    try {
      await c.query("BEGIN"); await c.query("SET LOCAL ROLE app_user");
      await expect(c.query("SELECT * FROM sessions")).rejects.toThrow(/permission denied/i);
    } finally { await c.query("ROLLBACK"); c.release(); }
  });
});
