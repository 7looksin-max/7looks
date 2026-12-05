// Applies packages/db/migrations in order, once each. Usage: DATABASE_URL=... npm run db:migrate
import { readFileSync, readdirSync } from "node:fs";
import { Pool } from "pg";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL required");
  const pool = new Pool({ connectionString: url });
  await pool.query("CREATE TABLE IF NOT EXISTS schema_migrations(name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())");
  for (const f of readdirSync("packages/db/migrations").sort()) {
    if ((await pool.query("SELECT 1 FROM schema_migrations WHERE name=$1", [f])).rowCount) continue;
    await pool.query(readFileSync(`packages/db/migrations/${f}`, "utf8"));
    await pool.query("INSERT INTO schema_migrations(name) VALUES($1)", [f]);
    console.log("applied", f);
  }
  await pool.end();
}
main().catch((e) => { console.error(e); process.exit(1); });
