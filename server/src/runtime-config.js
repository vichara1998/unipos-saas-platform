import { getAppUrl } from "./site-url.js";

const smtpSettings = ["SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD", "MAIL_FROM"];

export function validateRuntimeConfig() {
  if (
    process.env.NODE_ENV === "production" &&
    process.env.USE_NETLIFY_DATABASE !== "true" &&
    !process.env.DATABASE_URL
  )
    throw new Error(
      "Set DATABASE_URL or enable Netlify Database with USE_NETLIFY_DATABASE=true",
    );

  for (const key of ["JWT_SECRET", "ADMIN_JWT_SECRET"])
    if (
      !process.env[key] ||
      process.env[key].length < 48 ||
      process.env[key].startsWith("replace-")
    )
      throw new Error(`Set a random ${key} of at least 48 characters`);
  if (process.env.JWT_SECRET === process.env.ADMIN_JWT_SECRET)
    throw new Error("Business and admin JWT secrets must differ");

  const missingMailSettings = smtpSettings.filter((key) => !process.env[key]);
  if (
    process.env.NODE_ENV === "production" &&
    (!getAppUrl().startsWith("https://") || missingMailSettings.length > 0)
  )
    throw new Error(
      `Production requires HTTPS and complete SMTP configuration${
        missingMailSettings.length
          ? `. Missing SMTP settings: ${missingMailSettings.join(", ")}`
          : ""
      }`,
    );
  if (missingMailSettings.length)
    console.warn(
      `Email delivery disabled: configure ${missingMailSettings.join(", ")}. Emails will remain queued in mail_outbox.`,
    );

  return { missingMailSettings };
}
