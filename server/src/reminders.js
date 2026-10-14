import { pool } from "./db.js";
try {
  console.log(
    "Renewal reminder emails are disabled; email is reserved for registration.",
  );
} finally {
  await pool.end();
}
