import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { productionPasswordHasher } from "../src/domain/password/passwordHash.ts";

const run = promisify(execFile);
const email = process.env.SUPERADMIN_EMAIL;
const name = process.env.SUPERADMIN_NAME;
const password = process.env.SUPERADMIN_PASSWORD;
if (!email || !name || !password)
  throw new Error(
    "SUPERADMIN_EMAIL, SUPERADMIN_NAME and SUPERADMIN_PASSWORD are required",
  );
const local = process.argv.includes("--local");
const argValue = (flag: string) => {
  const index = process.argv.indexOf(flag);
  return index === -1 ? undefined : process.argv[index + 1];
};
const configPath = argValue("--config");
const persistTo = argValue("--persist-to");
const environment = process.argv[2] === "--env" ? process.argv[3] : "staging";
const hash = await productionPasswordHasher.hashPassword(password);
const sql = `INSERT INTO users (id,email,display_name,password_hash,is_super_admin,suspended,created_at) SELECT lower(hex(randomblob(16))), '${email.replaceAll("'", "''")}', '${name.replaceAll("'", "''")}', '${hash}', 1, 0, datetime('now') WHERE NOT EXISTS (SELECT 1 FROM users WHERE email='${email.replaceAll("'", "''")}');`;
await run(
  "npx",
  [
    "wrangler",
    ...(configPath ? ["--config", configPath] : []),
    "d1",
    "execute",
    "DB",
    ...(local
      ? ["--local"]
      : environment === "production"
        ? ["--remote"]
        : ["--remote", "--env", environment]),
    ...(persistTo ? ["--persist-to", persistTo] : []),
    "--command",
    sql,
  ],
  { stdio: "inherit" },
);
