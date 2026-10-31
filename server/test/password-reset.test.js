import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID, randomBytes } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import bcrypt from "bcryptjs";
import request from "supertest";
import { createApp } from "../src/app.js";
import { embeddedPool } from "../src/embedded.js";

test("Password reset emails one-time links, expires tokens and revokes sessions", async () => {
  process.env.JWT_SECRET = randomBytes(48).toString("hex");
  process.env.ADMIN_JWT_SECRET = randomBytes(48).toString("hex");
  process.env.APP_URL = "http://localhost:5173";
  process.env.NODE_ENV = "test";
  const pg = new PGlite();
  try {
    await pg.exec(
      await readFile(new URL("../schema.sql", import.meta.url), "utf8"),
    );
    const db = embeddedPool(pg);
    const app = createApp(db);
    const userId = randomUUID();
    const email = "reset@example.com";
    const oldPassword = "Old-password-2026";
    const newPassword = "New-password-2026";
    await db.query(
      "INSERT INTO users(id,email,password_hash,business_name,currency,status,license_expiry) VALUES($1,$2,$3,'Reset store','LKR','active',now())",
      [userId, email, await bcrypt.hash(oldPassword, 4)],
    );
    const post = (path, body, agent = request(app)) =>
      agent.post(path).set("Origin", process.env.APP_URL).send(body);
    const session = request.agent(app);
    assert.equal(
      (await post("/api/auth/login", { email, password: oldPassword }, session))
        .status,
      200,
    );
    const known = await post("/api/auth/forgot-password", { email });
    const unknown = await post("/api/auth/forgot-password", {
      email: "missing@example.com",
    });
    assert.equal(known.status, 200);
    assert.deepEqual(unknown.body, known.body);
    const mail = await db.query(
      "SELECT html FROM mail_outbox WHERE recipient=$1 ORDER BY created_at DESC",
      [email],
    );
    assert.equal(mail.rows.length, 1);
    const token = mail.rows[0].html.match(/action=reset#([a-f0-9]{64})/)[1];
    const stored = (
      await db.query("SELECT hash,expires_at FROM tokens WHERE user_id=$1", [
        userId,
      ])
    ).rows[0];
    assert.notEqual(stored.hash, token);
    assert.ok(new Date(stored.expires_at).getTime() - Date.now() <= 3600000);
    const reset = {
      token,
      purpose: "reset",
      password: newPassword,
      confirm_password: newPassword,
    };
    assert.equal(
      (
        await post("/api/auth/password", {
          ...reset,
          confirm_password: "Different-password",
        })
      ).status,
      400,
    );
    assert.equal(
      (await post("/api/auth/password", { ...reset, purpose: "activate" }))
        .status,
      400,
    );
    assert.equal((await post("/api/auth/password", reset)).status, 200);
    assert.equal((await session.get("/api/account")).status, 401);
    assert.equal((await post("/api/auth/password", reset)).status, 400);
    assert.equal(
      (await post("/api/auth/login", { email, password: oldPassword })).status,
      401,
    );
    assert.equal(
      (await post("/api/auth/login", { email, password: newPassword })).status,
      200,
    );
    await post("/api/auth/forgot-password", { email });
    const next = (
      await db.query(
        "SELECT html FROM mail_outbox WHERE recipient=$1 ORDER BY created_at DESC",
        [email],
      )
    ).rows[0].html.match(/action=reset#([a-f0-9]{64})/)[1];
    await db.query(
      "UPDATE tokens SET expires_at=now()-interval '1 minute' WHERE user_id=$1",
      [userId],
    );
    assert.equal(
      (await post("/api/auth/password", { ...reset, token: next })).status,
      400,
    );
  } finally {
    await pg.close();
  }
});
