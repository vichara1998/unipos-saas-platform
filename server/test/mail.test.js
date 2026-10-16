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

test("only explicit supported email types can be queued", async () => {
  await assert.rejects(
    mail({}, "person@example.com", "Receipt", "<p>Receipt</p>", "other"),
    /Unsupported email message type/,
  );
});

test("non-registration mail uses the compatible outbox type and explicit marker", async () => {
  for (const type of ["receipt", "notification"]) {
    let inserted;
    await mail(
      {
        async query(query, params) {
          inserted = { query, params };
          return { rows: [] };
        },
      },
      "person@example.com",
      "Receipt",
      "<p>Receipt</p>",
      type,
    );
    assert.match(inserted.query, /message_type/);
    assert.equal(inserted.params[4], "other");
    assert.match(inserted.params[3], new RegExp(`^<!--unipos-mail-type:${type}-->`));
  }
});

test("mail worker selects registration and only explicitly marked notifications", async () => {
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
    assert.match(selectQuery, /unipos-mail-type:receipt/);
    assert.match(selectQuery, /unipos-mail-type:notification/);
    assert.match(selectQuery, /unipos-mail-type:license_reminder/);
  } finally {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});
