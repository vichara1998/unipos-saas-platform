import { test } from "node:test";
import assert from "node:assert/strict";
import { flushMail, mail } from "../src/mail.js";

test("mail worker reports incomplete SMTP credentials", async () => {
  const keys = ["SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD", "MAIL_FROM"];
  const previous = Object.fromEntries(
    keys.map((key) => [key, process.env[key]]),
  );
  process.env.SMTP_HOST = "smtp-relay.brevo.com";
  delete process.env.SMTP_USER;
  delete process.env.SMTP_PASSWORD;
  delete process.env.MAIL_FROM;

  try {
    await assert.rejects(
      flushMail({}),
      /Incomplete SMTP configuration: SMTP_USER, SMTP_PASSWORD, MAIL_FROM/,
    );
  } finally {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});

test("only registration emails can be queued", async () => {
  await assert.rejects(
    mail({}, "person@example.com", "Receipt", "<p>Receipt</p>", "other"),
    /Only registration emails can be queued/,
  );
});

test("mail worker selects registration emails only", async () => {
  const keys = [
    "SMTP_HOST",
    "SMTP_PORT",
    "SMTP_USER",
    "SMTP_PASSWORD",
    "MAIL_FROM",
  ];
  const previous = Object.fromEntries(
    keys.map((key) => [key, process.env[key]]),
  );
  process.env.SMTP_HOST = "smtp-relay.brevo.com";
  process.env.SMTP_PORT = "2525";
  process.env.SMTP_USER = "test-login";
  process.env.SMTP_PASSWORD = "test-key";
  process.env.MAIL_FROM = "UniPOS <no-reply@example.com>";
  let selectQuery = "";
  const db = {
    async connect() {
      return {
        async query(query) {
          if (query.startsWith("SELECT")) {
            selectQuery = query;
            return { rows: [] };
          }
          return { rows: [] };
        },
        release() {},
      };
    },
  };

  try {
    await flushMail(db);
    assert.match(selectQuery, /message_type='registration'/);
  } finally {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});
