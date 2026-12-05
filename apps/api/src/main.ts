import { Pool } from "pg";
import { buildApp } from "./app";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL required");
  const app = await buildApp(new Pool({ connectionString: url }));
  await app.listen(Number(process.env.PORT ?? 3000), "127.0.0.1");
  console.log("7looks api on 127.0.0.1:" + (process.env.PORT ?? 3000));
}
main().catch((e) => { console.error(e); process.exit(1); });
