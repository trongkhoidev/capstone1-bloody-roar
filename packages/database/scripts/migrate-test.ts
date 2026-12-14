import { spawnSync } from "node:child_process";
import { assertTestDatabase } from "../src/test-guard";

const url = process.env.TEST_DATABASE_URL;
assertTestDatabase(url);
const env = { ...process.env, DATABASE_URL: url, DIRECT_URL: url };
for (const variable of ["DATABASE_URL", "DIRECT_URL"] as const) assertTestDatabase(env[variable]);
const migrate = spawnSync("bun", ["run", "prisma", "migrate", "deploy"], { env, stdio: "inherit" });
process.exit(migrate.status ?? 1);
