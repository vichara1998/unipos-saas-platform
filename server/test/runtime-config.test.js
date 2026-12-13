import { test } from "node:test";
import assert from "node:assert/strict";
import { validateRuntimeConfig } from "../src/runtime-config.js";

test("production runtime requires HTTPS, distinct JWT secrets, and SMTP settings", () => {
  const keys = [
    "NODE_ENV",
    "USE_NETLIFY_DATABASE",
    "DATABASE_URL",
    "APP_URL",
    "JWT_SECRET",
    "ADMIN_JWT_SECRET",
    "SMTP_HOST",
    "SMTP_USER",
    "SMTP_PASSWORD",
    "MAIL_FROM",
  ];
  const previous = Object.fromEntries(
    keys.map((key) => [key, process.env[key]]),
  );
  try {
    process.env.NODE_ENV = "production";
    delete process.env.USE_NETLIFY_DATABASE;
    delete process.env.DATABASE_URL;
    process.env.APP_URL = "https://unipos.netlify.app";
    process.env.JWT_SECRET = "a".repeat(48);
    process.env.ADMIN_JWT_SECRET = "b".repeat(48);
    delete process.env.SMTP_HOST;
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASSWORD;
    delete process.env.MAIL_FROM;

    assert.throws(validateRuntimeConfig, /DATABASE_URL/);

    process.env.USE_NETLIFY_DATABASE = "true";
    assert.throws(validateRuntimeConfig, /complete SMTP configuration/);

    process.env.SMTP_HOST = "smtp.example.com";
    process.env.SMTP_USER = "user";
    process.env.SMTP_PASSWORD = "password";
    process.env.MAIL_FROM = "UniPOS <noreply@example.com>";
    assert.deepEqual(validateRuntimeConfig(), { missingMailSettings: [] });
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
