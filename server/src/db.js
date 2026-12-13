import pg from "pg";
import { getDatabase } from "@netlify/database";

export const pool =
  process.env.USE_NETLIFY_DATABASE === "true"
    ? getDatabase().pool
    : new pg.Pool({
        connectionString: process.env.DATABASE_URL,
        ssl:
          process.env.DB_SSL === "true" ? { rejectUnauthorized: true } : false,
      });
export async function transaction(db, fn) {
  const c = await db.connect();
  try {
    await c.query("BEGIN");
    const result = await fn(c);
    await c.query("COMMIT");
    return result;
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}
