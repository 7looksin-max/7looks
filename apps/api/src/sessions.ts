import { createHash, randomBytes } from "node:crypto";
import type { Pool } from "pg";
import { tx } from "../../../modules/core/tenancy";

export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

// Called by the future OIDC callback after identity is proven. Never exposed as an HTTP route.
export async function issueSession(pool: Pool, userId: string, ttlSeconds = 12 * 3600): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await tx(pool, (db) => db.query("SELECT create_session($1,$2,$3)", [userId, hashToken(token), ttlSeconds]));
  return token;
}
export async function lookupSession(pool: Pool, token: string): Promise<string | null> {
  const r = await tx(pool, (db) => db.query("SELECT session_user_for($1) AS uid", [hashToken(token)]));
  return r.rows[0]?.uid ?? null;
}
export async function revokeSession(pool: Pool, token: string): Promise<void> {
  await tx(pool, (db) => db.query("SELECT revoke_session($1)", [hashToken(token)]));
}
