import { createApp } from "./app.js";
import { pool } from "./db.js";
import express from "express";
import { fileURLToPath } from "node:url";
import { flushMail } from "./mail.js";
for (const key of ["JWT_SECRET", "ADMIN_JWT_SECRET"])
  if (
    !process.env[key] ||
    process.env[key].length < 48 ||
    process.env[key].startsWith("replace-")
  )
    throw new Error(`Set a random ${key} of at least 48 characters`);
if (process.env.JWT_SECRET === process.env.ADMIN_JWT_SECRET)
  throw new Error("Business and admin JWT secrets must differ");
const missingMailSettings = [
  "SMTP_HOST",
  "SMTP_USER",
  "SMTP_PASSWORD",
  "MAIL_FROM",
].filter((key) => !process.env[key]);
if (
  process.env.NODE_ENV === "production" &&
  (!process.env.APP_URL?.startsWith("https://") ||
    missingMailSettings.length > 0 ||
    !process.env.STRIPE_SECRET_KEY ||
    !process.env.STRIPE_WEBHOOK_SECRET)
)
  throw new Error(
    `Production requires HTTPS, complete SMTP, and Stripe configuration${
      missingMailSettings.length
        ? `. Missing SMTP settings: ${missingMailSettings.join(", ")}`
        : ""
    }`,
  );
if (missingMailSettings.length)
  console.warn(
    `Email delivery disabled: configure ${missingMailSettings.join(", ")}. Emails will remain queued in mail_outbox.`,
  );
const app = createApp(pool);
const dist = fileURLToPath(new URL("../../client/dist/", import.meta.url));
app.use(express.static(dist));
app.get("/{*path}", (req, res) => res.sendFile(dist + "index.html"));
const server = app.listen(Number(process.env.PORT || 3001), () =>
  console.log("UniPOS API ready"),
);
const timer = missingMailSettings.length
  ? null
  : setInterval(
      () =>
        flushMail(pool).catch((error) =>
          console.error("Mail delivery worker failed", error.message),
        ),
      15000,
    );
timer?.unref();
process.on("SIGTERM", () => {
  if (timer) clearInterval(timer);
  server.close(() => pool.end());
});
