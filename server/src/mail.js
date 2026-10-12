import { randomUUID } from "node:crypto";
import nodemailer from "nodemailer";
export const escapeHtml = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
export async function mail(db, to, subject, body) {
  await db.query(
    "INSERT INTO mail_outbox(id,recipient,subject,html) VALUES($1,$2,$3,$4)",
    [
      randomUUID(),
      to,
      subject,
      `<div style="font-family:Arial;color:#20352c;max-width:560px;margin:auto"><h1 style="color:#176c54">UniPOS</h1>${body}<hr><p>Mindaura International · Your business, in order</p></div>`,
    ],
  );
}
export async function flushMail(db) {
  if (!process.env.SMTP_HOST) return;
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_PORT === "465",
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD },
  });
  const c = await db.connect();
  try {
    await c.query("BEGIN");
    const { rows } = await c.query(
      "SELECT * FROM mail_outbox WHERE sent_at IS NULL AND attempts<10 ORDER BY created_at LIMIT 25 FOR UPDATE SKIP LOCKED",
    );
    for (const m of rows) {
      try {
        await transport.sendMail({
          from: process.env.MAIL_FROM,
          to: m.recipient,
          subject: m.subject,
          html: m.html,
        });
        await c.query(
          "UPDATE mail_outbox SET sent_at=now(),attempts=attempts+1 WHERE id=$1",
          [m.id],
        );
      } catch {
        await c.query(
          "UPDATE mail_outbox SET attempts=attempts+1 WHERE id=$1",
          [m.id],
        );
      }
    }
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}
