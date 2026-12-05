import { readFileSync, readdirSync } from "node:fs";
import type { Pool } from "pg";
export async function resetDb(pool: Pool) {
  await pool.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  for (const f of readdirSync("packages/db/migrations").sort())
    await pool.query(readFileSync(`packages/db/migrations/${f}`, "utf8"));
}
