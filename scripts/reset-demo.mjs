import { PGlite } from "@electric-sql/pglite";
import { access } from "node:fs/promises";
import { resolve } from "node:path";
import bcrypt from "bcryptjs";
import { password, email } from "../server/src/domain.js";
import { acquireLocalDatabaseLock } from "./local-db-lock.mjs";
if (process.env.NODE_ENV === "production")
  throw new Error("Demo recovery cannot run in production.");
await access(".local-data/postgres");
const ownerEmail = email.parse(process.env.DEMO_EMAIL || "owner@example.com");
const adminEmail = email.parse(process.env.ADMIN_EMAIL || "admin@example.com");
const ownerPassword = password.parse(process.env.DEMO_PASSWORD);
const adminPassword = password.parse(process.env.ADMIN_PASSWORD);
const ownerHash = await bcrypt.hash(ownerPassword, 12);
const adminHash = await bcrypt.hash(adminPassword, 12);
const releaseDatabaseLock = await acquireLocalDatabaseLock(
  resolve(".local-data"),
);
let db;
try {
  db = new PGlite(resolve(".local-data/postgres"));
  await db.exec("BEGIN");
  const owner = await db.query(
    "UPDATE users SET password_hash=$1,status='active',license_expiry=$2 WHERE email=$3 RETURNING id",
    [ownerHash, new Date(Date.now() + 365 * 86400000), ownerEmail],
  );
  const admin = await db.query(
    "UPDATE admin_users SET password_hash=$1 WHERE email=$2 RETURNING id",
    [adminHash, adminEmail],
  );
  if (owner.rows.length !== 1 || admin.rows.length !== 1)
    throw new Error(
      "Demo accounts not found. Check DEMO_EMAIL and ADMIN_EMAIL in .env against your original demo configuration.",
    );
  await db.query("DELETE FROM sessions WHERE subject_id=ANY($1::uuid[])", [
    [owner.rows[0].id, admin.rows[0].id],
  ]);
  await db.exec("COMMIT");
  console.log(
    "\nLocal demo login restored. Products and orders were preserved.",
  );
  console.log("\nBUSINESS LOGIN: http://localhost:3001");
  console.log("Email: " + ownerEmail + "\nPassword: " + ownerPassword);
  console.log("\nADMIN LOGIN: http://localhost:3001/superadmin");
  console.log("Email: " + adminEmail + "\nPassword: " + adminPassword);
  console.log(
    "\nKeep these passwords private. Restart start-demo.cmd, then sign in with the credentials above.",
  );
} catch (e) {
  await db.exec("ROLLBACK");
  throw e;
} finally {
  try {
    if (db) await db.close();
  } finally {
    await releaseDatabaseLock();
  }
}
