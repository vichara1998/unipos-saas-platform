import { pool, transaction } from "./db.js";
import { mail, flushMail } from "./mail.js";
try {
  await transaction(pool, async (c) => {
    const { rows } = await c.query(
      "SELECT * FROM users WHERE status='active' AND license_expiry<now()+interval '31 days'",
    );
    for (const u of rows) {
      const days = Math.ceil(
          (new Date(u.license_expiry) - Date.now()) / 86400000,
        ),
        bucket = days <= 0 ? 0 : days <= 7 ? 7 : days <= 30 ? 30 : null;
      if (bucket === null) continue;
      const expiry = new Date(u.license_expiry).toISOString();
      const { rowCount } = await c.query(
        "INSERT INTO reminder_log(user_id,expiry,days) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING user_id",
        [u.id, expiry, bucket],
      );
      if (rowCount)
        await mail(
          c,
          u.email,
          bucket === 0
            ? "Your UniPOS license has expired"
            : "Renew your UniPOS license",
          `<p>Your license ${bucket === 0 ? "expired" : "expires"} on ${expiry.slice(0, 10)}.</p><p><a href="${process.env.APP_URL}/">Sign in to renew</a></p>`,
        );
    }
  });
  await flushMail(pool);
  console.log("Renewal reminders processed");
} finally {
  await pool.end();
}
