import { randomUUID } from "node:crypto";
import nodemailer from "nodemailer";
const smtpSettings = ["SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD", "MAIL_FROM"];
function createTransport() {
  const missing = smtpSettings.filter((key) => !process.env[key]);
  if (missing.length)
    throw new Error(`Incomplete SMTP configuration: ${missing.join(", ")}`);
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: Number(process.env.SMTP_PORT || 587) === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD },
  });
}
export const escapeHtml = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

const notificationTypes = new Set([
  "receipt",
  "notification",
  "license_reminder",
]);

export async function mail(db, to, subject, body, messageType) {
  if (messageType !== "registration" && !notificationTypes.has(messageType))
    throw new Error("Unsupported email message type");
  // Older installations constrain message_type to registration/other. Keep
  // that schema compatible while marking the explicitly approved notification
  // classes in the stored HTML so the worker never drains arbitrary "other"
  // rows.
  const storedType = messageType === "registration" ? "registration" : "other";
  const typeMarker =
    storedType === "other" ? `<!--unipos-mail-type:${messageType}-->` : "";
  await db.query(
    "INSERT INTO mail_outbox(id,recipient,subject,html,message_type) VALUES($1,$2,$3,$4,$5)",
    [
      randomUUID(),
      to,
      subject,
      `${typeMarker}<div style="font-family:Arial;color:#20352c;max-width:560px;margin:auto"><h1 style="color:#176c54">UniPOS</h1>${body}<hr><p>Mindaura International · Your business, in order</p></div>`,
      storedType,
    ],
  );
}
export async function flushMail(db) {
  if (!process.env.SMTP_HOST) return;
  const transport = createTransport();
  const c = await db.connect();
  try {
    await c.query("BEGIN");
    const { rows } = await c.query(
      "SELECT * FROM mail_outbox WHERE (message_type='registration' OR (message_type='other' AND (html LIKE '<!--unipos-mail-type:receipt-->%' OR html LIKE '<!--unipos-mail-type:notification-->%' OR html LIKE '<!--unipos-mail-type:license_reminder-->%'))) AND sent_at IS NULL AND attempts<10 ORDER BY created_at LIMIT 25 FOR UPDATE SKIP LOCKED",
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
      } catch (error) {
        await c.query(
          "UPDATE mail_outbox SET attempts=attempts+1 WHERE id=$1",
          [m.id],
        );
        console.error("SMTP delivery failed", {
          messageId: m.id,
          attempt: m.attempts + 1,
          code: error.code,
          responseCode: error.responseCode,
          message: error.message,
        });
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
