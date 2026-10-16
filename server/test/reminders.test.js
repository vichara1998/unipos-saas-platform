import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { embeddedPool } from "../src/embedded.js";
import { queueDueLicenseReminders } from "../src/reminders.js";

test("due license reminders are bucketed and idempotently queued per expiry", async () => {
  const pg = new PGlite();
  const db = embeddedPool(pg);
  try {
    await pg.exec(`
      CREATE TABLE users (
        id uuid PRIMARY KEY,
        email text NOT NULL,
        business_name text NOT NULL,
        status text NOT NULL,
        license_expiry timestamptz
      );
      CREATE TABLE reminder_log (
        user_id uuid REFERENCES users(id),
        expiry text NOT NULL,
        days integer NOT NULL,
        PRIMARY KEY(user_id, expiry, days)
      );
      CREATE TABLE mail_outbox (
        id uuid PRIMARY KEY,
        recipient text NOT NULL,
        subject text NOT NULL,
        html text NOT NULL,
        message_type text NOT NULL DEFAULT 'other'
          CHECK(message_type IN ('registration', 'other')),
        sent_at timestamptz,
        attempts integer NOT NULL DEFAULT 0,
        created_at timestamptz NOT NULL DEFAULT now()
      );
    `);

    const cases = [
      ["thirty", 30, "active"],
      ["seven", 7, "active"],
      ["today", 0, "approved"],
      ["expired", -1, "active"],
      ["not-due", 31, "active"],
      ["revoked", 5, "revoked"],
    ];
    for (const [name, days, status] of cases) {
      await db.query(
        `INSERT INTO users(id, email, business_name, status, license_expiry)
         VALUES($1, $2, $3, $4,
                (((now() AT TIME ZONE 'UTC')::date + $5::int)::timestamp
                   AT TIME ZONE 'UTC'))`,
        [
          randomUUID(),
          `${name}@example.com`,
          name,
          status,
          days,
        ],
      );
    }

    assert.equal(await queueDueLicenseReminders(db), 4);
    assert.equal(await queueDueLicenseReminders(db), 0);

    const { rows: log } = await db.query(
      "SELECT days FROM reminder_log ORDER BY days DESC",
    );
    assert.deepEqual(
      log.map((row) => row.days),
      [30, 7, 0, 0],
    );
    const { rows: outbox } = await db.query(
      "SELECT recipient, message_type, html FROM mail_outbox ORDER BY recipient",
    );
    assert.equal(outbox.length, 4);
    assert.ok(outbox.every((message) => message.message_type === "other"));
    assert.ok(
      outbox.every((message) =>
        message.html.startsWith("<!--unipos-mail-type:license_reminder-->"),
      ),
    );
    assert.ok(!outbox.some((message) => message.recipient.startsWith("not-due")));
    assert.ok(!outbox.some((message) => message.recipient.startsWith("revoked")));
  } finally {
    await pg.close();
  }
});
