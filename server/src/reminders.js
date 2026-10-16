import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { pool } from "./db.js";
import { escapeHtml, mail } from "./mail.js";

export async function queueDueLicenseReminders(db) {
  const c = await db.connect();
  let queued = 0;
  try {
    await c.query("BEGIN");
    const { rows } = await c.query(
      `SELECT u.id, u.email, u.business_name,
              to_char(u.license_expiry AT TIME ZONE 'UTC',
                      'YYYY-MM-DD"T"HH24:MI:SS.US') AS expiry_key,
              to_char(u.license_expiry AT TIME ZONE 'UTC',
                      'YYYY-MM-DD') AS expiry_date,
              CASE
                WHEN (u.license_expiry AT TIME ZONE 'UTC')::date -
                     (now() AT TIME ZONE 'UTC')::date <= 0 THEN 0
                WHEN (u.license_expiry AT TIME ZONE 'UTC')::date -
                     (now() AT TIME ZONE 'UTC')::date <= 7 THEN 7
                ELSE 30
              END AS reminder_days
       FROM users u
       WHERE u.status IN ('active', 'approved')
         AND u.license_expiry IS NOT NULL
         AND (u.license_expiry AT TIME ZONE 'UTC')::date <=
             (now() AT TIME ZONE 'UTC')::date + 30
       ORDER BY u.license_expiry
       FOR UPDATE OF u SKIP LOCKED`,
    );

    for (const user of rows) {
      const claim = await c.query(
        `INSERT INTO reminder_log(user_id, expiry, days)
         VALUES($1, $2, $3)
         ON CONFLICT(user_id, expiry, days) DO NOTHING
         RETURNING user_id`,
        [user.id, user.expiry_key, user.reminder_days],
      );
      if (!claim.rows.length) continue;

      const reminderDays = Number(user.reminder_days);
      const subject =
        reminderDays === 0
          ? "Your UniPOS license has expired"
          : `Your UniPOS license renewal reminder`;
      const heading =
        reminderDays === 0
          ? "Your license has expired"
          : `Your license expires on ${user.expiry_date}`;
      const bucketDescription =
        reminderDays === 0
          ? "This is your expiry-day reminder."
          : `This is your ${reminderDays}-day renewal reminder.`;
      await mail(
        c,
        user.email,
        subject,
        `<p>Hello ${escapeHtml(user.business_name)},</p><p>${heading}.</p><p>${bucketDescription} Renew your UniPOS license to keep your business account active.</p>`,
        "license_reminder",
      );
      queued += 1;
    }
    await c.query("COMMIT");
    return queued;
  } catch (error) {
    await c.query("ROLLBACK");
    throw error;
  } finally {
    c.release();
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    const queued = await queueDueLicenseReminders(pool);
    console.log(`Queued ${queued} license reminder(s).`);
  } catch (error) {
    console.error("License reminder job failed:", error.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
