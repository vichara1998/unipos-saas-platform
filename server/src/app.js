import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import cookieParser from "cookie-parser";
import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import Stripe from "stripe";
import { z } from "zod";
import { transaction } from "./db.js";
import {
  authenticate,
  issue,
  oneTimeToken,
  consumeToken,
  config,
} from "./auth.js";
import {
  email,
  password,
  uuid,
  productSchema,
  promoSchema,
  orderSchema,
  totals,
  fail,
  publicUser,
  licensed,
} from "./domain.js";
import { mail, escapeHtml } from "./mail.js";
import {
  businessFeatures,
  industryOptions,
  requireFeature,
} from "./features.js";
import {
  registerStripeBillingRoutes,
  registerStripeWebhook,
} from "./routes/stripe.js";
import { getAppUrl } from "./site-url.js";
const asyncRoute = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);
async function ensureProductCategory(c, userId, name) {
  const { rows } = await c.query(
    "INSERT INTO product_categories(user_id,name) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING name",
    [userId, name],
  );
  if (rows[0]) return rows[0].name;
  const existing = await c.query(
    "SELECT name FROM product_categories WHERE user_id=$1 AND lower(name)=lower($2) FOR KEY SHARE",
    [userId, name],
  );
  if (!existing.rows[0]) fail(409, "Could not create the product category");
  return existing.rows[0].name;
}
export function createApp(db, options = {}) {
  const app = express(),
    url = getAppUrl();
  const stripe =
    options.stripe ||
    (process.env.STRIPE_SECRET_KEY
      ? new Stripe(process.env.STRIPE_SECRET_KEY)
      : null);
  const auth = authenticate(db, "business"),
    account = authenticate(db, "business", false),
    admin = authenticate(db, "admin", false),
    retail = [auth, requireFeature(db, "retail")],
    hotel = [auth, requireFeature(db, "hotel")],
    restaurant = [auth, requireFeature(db, "restaurant")];
  app.set("trust proxy", process.env.NODE_ENV === "production" ? 1 : false);
  app.disable("x-powered-by");
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", "https:", "data:"],
          connectSrc: ["'self'"],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
    }),
  );
  app.use((req, res, next) => {
    if (process.env.NODE_ENV === "production" && !req.secure)
      return res.status(400).json({ error: "HTTPS is required" });
    next();
  });
  registerStripeWebhook(app, { db, stripe, asyncRoute, releaseOrder });
  app.use(express.json({ limit: "256kb" }), cookieParser());
  app.use("/api", (req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (
      !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
      req.headers.origin !== new URL(url).origin
    ) {
      const expectedOrigin = new URL(url).origin;
      const receivedOrigin = req.headers.origin || "(missing)";
      if (process.env.NODE_ENV !== "production") {
        console.warn("UniPOS origin rejected", {
          expectedOrigin,
          receivedOrigin,
        });
        return res.status(403).json({
          error: `Request origin is not allowed. Expected: ${expectedOrigin}; received: ${receivedOrigin}`,
        });
      }
      return res.status(403).json({ error: "Request origin is not allowed" });
    }
    next();
  });
  app.use(
    "/api",
    rateLimit({
      windowMs: 60000,
      limit: 300,
      standardHeaders: "draft-8",
      legacyHeaders: false,
    }),
  );
  const loginLimit = rateLimit({
    windowMs: 15 * 60000,
    limit: 20,
    standardHeaders: "draft-8",
    legacyHeaders: false,
  });
  const registrationLimit = rateLimit({
    windowMs: 3600000,
    limit: 10,
    standardHeaders: "draft-8",
    legacyHeaders: false,
  });
  app.get("/api/health", (req, res) =>
    res.json(
      process.env.NODE_ENV === "production"
        ? { ok: true }
        : { ok: true, expectedOrigin: new URL(url).origin },
    ),
  );
  app.get(
    "/api/industry-options",
    asyncRoute(async (req, res) => res.json(await industryOptions(db))),
  );
  app.post(
    "/api/auth/register",
    registrationLimit,
    asyncRoute(async (req, res) => {
      if (
        process.env.NODE_ENV === "production" &&
        process.env.LEGAL_READY !== "true"
      )
        fail(503, "Registration awaits client-approved legal documents");
      const body = z
        .object({
          email,
          business_name: z.string().trim().min(2).max(120),
          currency: z.enum(["LKR", "USD"]),
          category_keys: z
            .array(z.string().regex(/^[a-z][a-z0-9_]{1,39}$/))
            .min(1)
            .max(12)
            .refine((values) => new Set(values).size === values.length)
            .optional()
            .default(["retail"]),
          requested_module_keys: z
            .array(z.string().regex(/^[a-z][a-z0-9_]{1,79}$/))
            .max(12)
            .refine((values) => new Set(values).size === values.length)
            .optional()
            .default([]),
          terms: z.literal(true),
        })
        .parse(req.body);
      await transaction(db, async (c) => {
        const { rows: validCategories } = await c.query(
          "SELECT category_key FROM business_categories WHERE category_key=ANY($1::text[]) AND enabled=true",
          [body.category_keys],
        );
        if (validCategories.length !== body.category_keys.length)
          fail(400, "One or more business categories are unavailable");
        const { rows: requestedFeatures } = await c.query(
          `SELECT d.module_key,d.name,MIN(r.category_key) AS category_key
           FROM module_definitions d
           JOIN module_category_recommendations r ON r.module_key=d.module_key
           WHERE d.module_key=ANY($1::text[]) AND d.access_type='paid'
             AND r.category_key=ANY($2::text[])
           GROUP BY d.module_key,d.name`,
          [body.requested_module_keys, body.category_keys],
        );
        if (requestedFeatures.length !== body.requested_module_keys.length)
          fail(400, "Select feature requests recommended for your categories");
        const { rows } = await c.query(
          "INSERT INTO users(id,email,business_name,currency) VALUES($1,$2,$3,$4) ON CONFLICT(email) DO NOTHING RETURNING *",
          [randomUUID(), body.email, body.business_name, body.currency],
        );
        if (rows[0]) {
          for (const category of body.category_keys)
            await c.query(
              "INSERT INTO business_category_assignments(user_id,category_key) VALUES($1,$2)",
              [rows[0].id, category],
            );
          for (const feature of requestedFeatures)
            await c.query(
              `INSERT INTO feature_requests(id,user_id,category_key,module_key,title)
               VALUES($1,$2,$3,$4,$5)
               ON CONFLICT(user_id,module_key) WHERE module_key IS NOT NULL AND status IN ('pending','reviewing') DO NOTHING`,
              [
                randomUUID(),
                rows[0].id,
                feature.category_key,
                feature.module_key,
                feature.name,
              ],
            );
          await mail(
            c,
            process.env.ADMIN_EMAIL,
            "New UniPOS approval request",
            `<p>${escapeHtml(body.business_name)} (${escapeHtml(body.email)}) requested access.</p><p>Categories: ${body.category_keys.map(escapeHtml).join(", ")}</p><p>Feature requests: ${requestedFeatures.map((feature) => escapeHtml(feature.name)).join(", ") || "None"}</p><p><a href="${url}/superadmin">Sign in to approve or reject</a></p>`,
            "registration",
          );
        }
      });
      res.status(202).json({
        message:
          "If this email is new, your approval request has been submitted.",
      });
    }),
  );
  app.post(
    "/api/auth/login",
    loginLimit,
    asyncRoute(async (req, res) => {
      const body = z
        .object({ email, password: z.string().max(72) })
        .parse(req.body);
      const { rows } = await db.query("SELECT * FROM users WHERE email=$1", [
        body.email,
      ]);
      const u = rows[0];
      const valid = await bcrypt.compare(
        body.password,
        u?.password_hash ||
          "$2b$12$9SMBbLfIv.wDeer28YxZxOFv1VpHJ.YrA9rdnNNDDm/NWUVUtO/.i",
      );
      if (!u || !valid) fail(401, "Invalid email or password");
      if (!["approved", "active"].includes(u.status))
        fail(403, "Admin approval is required");
      await issue(db, res, u, "business");
      res.json(publicUser(u));
    }),
  );
  app.post(
    "/api/admin/login",
    loginLimit,
    asyncRoute(async (req, res) => {
      const b = z
        .object({ email, password: z.string().max(72) })
        .parse(req.body);
      const { rows } = await db.query(
        "SELECT * FROM admin_users WHERE email=$1",
        [b.email],
      );
      const u = rows[0];
      const valid = await bcrypt.compare(
        b.password,
        u?.password_hash ||
          "$2b$12$9SMBbLfIv.wDeer28YxZxOFv1VpHJ.YrA9rdnNNDDm/NWUVUtO/.i",
      );
      if (!u || !valid) fail(401, "Invalid admin credentials");
      await issue(db, res, u, "admin");
      await db.query("UPDATE admin_users SET last_login=now() WHERE id=$1", [
        u.id,
      ]);
      res.json({ email: u.email, kind: "admin" });
    }),
  );
  app.post(
    "/api/auth/logout",
    account,
    asyncRoute(async (req, res) => {
      await db.query("DELETE FROM sessions WHERE id=$1", [req.sessionId]);
      res.clearCookie(config.business.cookie, { path: "/api" });
      res.json({ ok: true });
    }),
  );
  app.post(
    "/api/admin/logout",
    admin,
    asyncRoute(async (req, res) => {
      await db.query("DELETE FROM sessions WHERE id=$1", [req.sessionId]);
      res.clearCookie(config.admin.cookie, { path: "/api" });
      res.json({ ok: true });
    }),
  );
  app.post(
    "/api/auth/forgot-password",
    loginLimit,
    asyncRoute(async (req, res) => {
      const body = z.object({ email }).parse(req.body);
      await transaction(db, async (c) => {
        const { rows } = await c.query(
          "SELECT * FROM users WHERE email=$1 AND status IN ('approved','active') AND password_hash IS NOT NULL FOR UPDATE",
          [body.email],
        );
        if (!rows[0]) return;
        const token = await oneTimeToken(c, rows[0], "reset", 1);
        await mail(
          c,
          rows[0].email,
          "Reset your UniPOS password",
          `<p>A password reset was requested for your account.</p><p><a href="${escapeHtml(url)}/?action=reset#${token}">Reset your password</a></p><p>This link expires in one hour and can only be used once. If you did not request this, you can ignore this email.</p>`,
          "notification",
        );
      });
      res.json({
        message:
          "If an eligible account exists for that email, a password reset link will be sent. Check your inbox and spam folder.",
      });
    }),
  );
  app.post(
    "/api/auth/password",
    loginLimit,
    asyncRoute(async (req, res) => {
      const b = z
        .object({
          token: z.string().regex(/^[a-f0-9]{64}$/),
          purpose: z.enum(["activate", "reset"]),
          password,
          confirm_password: password,
        })
        .refine((body) => body.password === body.confirm_password, {
          message: "Passwords do not match",
          path: ["confirm_password"],
        })
        .parse(req.body);
      const ph = await bcrypt.hash(b.password, 12);
      await transaction(db, async (c) => {
        const id = await consumeToken(c, b.token, b.purpose);
        const updated = await c.query(
          "UPDATE users SET password_hash=$1 WHERE id=$2 AND status IN ('approved','active') RETURNING id",
          [ph, id],
        );
        if (!updated.rowCount) fail(403, "Account is not approved");
        await c.query("DELETE FROM tokens WHERE user_id=$1", [id]);
        await c.query("DELETE FROM sessions WHERE subject_id=$1", [id]);
      });
      res.json({ message: "Password saved. You can now sign in." });
    }),
  );
  app.get(
    "/api/account",
    account,
    asyncRoute(async (req, res) => {
      const { rows: payments } = await db.query(
        "SELECT amount,module,paid_at,expires_at FROM license_payments WHERE user_id=$1 ORDER BY paid_at DESC",
        [req.user.id],
      );
      const { rows: modules } = await db.query(
        "SELECT module,expires_at FROM module_licenses WHERE user_id=$1 AND expires_at>now()",
        [req.user.id],
      );
      res.json({ ...publicUser(req.user), payments, modules });
    }),
  );
  app.get(
    "/api/features",
    account,
    asyncRoute(async (req, res) =>
      res.json(await businessFeatures(db, req.user)),
    ),
  );
  app.get(
    "/api/feature-requests",
    account,
    asyncRoute(async (req, res) =>
      res.json((await businessFeatures(db, req.user)).requests),
    ),
  );
  app.post(
    "/api/feature-requests",
    account,
    registrationLimit,
    asyncRoute(async (req, res) => {
      const body = z
        .object({
          category_key: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/),
          module_key: z
            .string()
            .regex(/^[a-z][a-z0-9_]{1,79}$/)
            .optional(),
          title: z.string().trim().min(3).max(120).optional(),
          description: z.string().trim().max(1000).default(""),
        })
        .refine((value) => value.module_key || value.title, {
          message: "A module or feature title is required",
        })
        .parse(req.body);
      const request = await transaction(db, async (c) => {
        const { rows: categories } = await c.query(
          "SELECT category_key FROM business_category_assignments WHERE user_id=$1 AND category_key=$2",
          [req.user.id, body.category_key],
        );
        if (!categories[0]) fail(400, "Select one of your business categories");
        let title = body.title;
        if (body.module_key) {
          const { rows: features } = await c.query(
            `SELECT d.name FROM module_definitions d
             JOIN module_category_recommendations r ON r.module_key=d.module_key
             WHERE d.module_key=$1 AND d.access_type='paid' AND r.category_key=$2`,
            [body.module_key, body.category_key],
          );
          if (!features[0])
            fail(400, "That module is not recommended for this category");
          title ||= features[0].name;
        }
        const inserted = await c.query(
          `INSERT INTO feature_requests(id,user_id,category_key,module_key,title,description)
           VALUES($1,$2,$3,$4,$5,$6)
           ON CONFLICT(user_id,module_key) WHERE module_key IS NOT NULL AND status IN ('pending','reviewing') DO NOTHING
           RETURNING id,status,created_at`,
          [
            randomUUID(),
            req.user.id,
            body.category_key,
            body.module_key || null,
            title,
            body.description,
          ],
        );
        const saved =
          inserted.rows[0] ||
          (
            await c.query(
              `SELECT id,status,created_at FROM feature_requests
             WHERE user_id=$1 AND module_key IS NOT DISTINCT FROM $2
               AND status IN ('pending','reviewing') ORDER BY created_at DESC LIMIT 1`,
              [req.user.id, body.module_key || null],
            )
          ).rows[0];
        return saved;
      });
      res.status(201).json(request);
    }),
  );
  app.put(
    "/api/account/categories",
    account,
    asyncRoute(async (req, res) => {
      const { categories } = z
        .object({
          categories: z
            .array(z.string().regex(/^[a-z][a-z0-9_]{1,39}$/))
            .min(1)
            .max(12)
            .refine((values) => new Set(values).size === values.length),
        })
        .parse(req.body);
      await transaction(db, async (c) => {
        const { rows } = await c.query(
          "SELECT category_key FROM business_categories WHERE category_key=ANY($1::text[]) AND enabled=true",
          [categories],
        );
        if (rows.length !== categories.length)
          fail(400, "One or more business categories are unavailable");
        await c.query(
          "DELETE FROM business_category_assignments WHERE user_id=$1",
          [req.user.id],
        );
        for (const category of categories)
          await c.query(
            "INSERT INTO business_category_assignments(user_id,category_key) VALUES($1,$2)",
            [req.user.id, category],
          );
      });
      res.json(await businessFeatures(db, req.user));
    }),
  );
  app.put(
    "/api/features/:moduleKey",
    account,
    asyncRoute(async () =>
      fail(403, "Module access is managed by the platform administrator"),
    ),
  );
  app.get(
    "/api/hotel/rooms",
    hotel,
    asyncRoute(async (req, res) => {
      const { rows } = await db.query(
        "SELECT * FROM hotel_rooms WHERE user_id=$1 ORDER BY room_number",
        [req.user.id],
      );
      res.json(rows);
    }),
  );
  app.post(
    "/api/hotel/rooms",
    hotel,
    asyncRoute(async (req, res) => {
      const room = z
        .object({
          room_number: z.string().trim().min(1).max(20),
          room_type: z.string().trim().min(2).max(50),
          capacity: z.number().int().min(1).max(50),
          nightly_rate: z.number().int().min(0).max(1000000000),
          status: z.enum(["ready", "maintenance"]).default("ready"),
        })
        .parse(req.body);
      const { rows } = await db.query(
        `INSERT INTO hotel_rooms(id,user_id,room_number,room_type,capacity,nightly_rate,status)
         VALUES($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT(user_id,room_number) DO NOTHING RETURNING *`,
        [
          randomUUID(),
          req.user.id,
          room.room_number,
          room.room_type,
          room.capacity,
          room.nightly_rate,
          room.status,
        ],
      );
      if (!rows[0]) fail(409, "A room with that number already exists");
      res.status(201).json(rows[0]);
    }),
  );
  app.put(
    "/api/hotel/rooms/:id",
    hotel,
    asyncRoute(async (req, res) => {
      const roomId = uuid.parse(req.params.id);
      const room = z
        .object({
          room_number: z.string().trim().min(1).max(20),
          room_type: z.string().trim().min(2).max(50),
          capacity: z.number().int().min(1).max(50),
          nightly_rate: z.number().int().min(0).max(1000000000),
          status: z.enum(["ready", "maintenance"]),
        })
        .parse(req.body);
      const updated = await transaction(db, async (c) => {
        const { rows } = await c.query(
          "SELECT id FROM hotel_rooms WHERE id=$1 AND user_id=$2 FOR UPDATE",
          [roomId, req.user.id],
        );
        if (!rows[0]) fail(404, "Room not found");
        const duplicate = await c.query(
          "SELECT 1 FROM hotel_rooms WHERE user_id=$1 AND room_number=$2 AND id<>$3",
          [req.user.id, room.room_number, roomId],
        );
        if (duplicate.rowCount)
          fail(409, "A room with that number already exists");
        if (room.status === "maintenance") {
          const active = await c.query(
            `SELECT 1 FROM hotel_reservations
             WHERE room_id=$1 AND user_id=$2 AND status IN ('booked','checked_in')
               AND check_out>=CURRENT_DATE LIMIT 1`,
            [roomId, req.user.id],
          );
          if (active.rowCount)
            fail(
              409,
              "A room with an upcoming or active stay cannot enter maintenance",
            );
        }
        return (
          await c.query(
            `UPDATE hotel_rooms
             SET room_number=$1,room_type=$2,capacity=$3,nightly_rate=$4,status=$5,updated_at=now()
             WHERE id=$6 AND user_id=$7 RETURNING *`,
            [
              room.room_number,
              room.room_type,
              room.capacity,
              room.nightly_rate,
              room.status,
              roomId,
              req.user.id,
            ],
          )
        ).rows[0];
      });
      res.json(updated);
    }),
  );
  app.get(
    "/api/hotel/reservations",
    hotel,
    asyncRoute(async (req, res) => {
      const { rows } = await db.query(
        `SELECT r.*,room.room_number,room.room_type
         FROM hotel_reservations r
         JOIN hotel_rooms room ON room.id=r.room_id AND room.user_id=r.user_id
         WHERE r.user_id=$1 ORDER BY r.check_in DESC,r.created_at DESC LIMIT 500`,
        [req.user.id],
      );
      res.json(rows);
    }),
  );
  app.post(
    "/api/hotel/reservations",
    hotel,
    asyncRoute(async (req, res) => {
      const body = z
        .object({
          room_id: uuid,
          guest_name: z.string().trim().min(2).max(120),
          guest_email: email.optional().nullable().default(null),
          guest_phone: z.string().trim().min(5).max(40),
          check_in: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          check_out: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          deposit_amount: z.number().int().min(0).max(2000000000).default(0),
        })
        .parse(req.body);
      const start = Date.parse(`${body.check_in}T00:00:00Z`),
        end = Date.parse(`${body.check_out}T00:00:00Z`),
        nights = (end - start) / 86400000;
      if (
        !Number.isFinite(start) ||
        !Number.isFinite(end) ||
        new Date(start).toISOString().slice(0, 10) !== body.check_in ||
        new Date(end).toISOString().slice(0, 10) !== body.check_out ||
        !Number.isInteger(nights) ||
        nights < 1 ||
        nights > 365
      )
        fail(400, "Check-out must be 1 to 365 nights after check-in");
      const reservation = await transaction(db, async (c) => {
        const { rows: rooms } = await c.query(
          "SELECT * FROM hotel_rooms WHERE id=$1 AND user_id=$2 FOR UPDATE",
          [body.room_id, req.user.id],
        );
        const room = rooms[0];
        if (!room) fail(404, "Room not found");
        if (room.status !== "ready") fail(409, "Room is under maintenance");
        const conflicts = await c.query(
          `SELECT 1 FROM hotel_reservations
           WHERE room_id=$1 AND user_id=$2 AND status IN ('booked','checked_in')
             AND check_in<$4::date AND check_out>$3::date LIMIT 1`,
          [body.room_id, req.user.id, body.check_in, body.check_out],
        );
        if (conflicts.rowCount)
          fail(409, "Room already has a reservation for those dates");
        const total = room.nightly_rate * nights;
        if (!Number.isSafeInteger(total) || total > 2000000000)
          fail(400, "Reservation total exceeds the supported limit");
        if (body.deposit_amount > total)
          fail(400, "Deposit cannot exceed the reservation total");
        return (
          await c.query(
            `INSERT INTO hotel_reservations(
               id,user_id,room_id,guest_name,guest_email,guest_phone,
               check_in,check_out,total_amount,deposit_amount
             ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
            [
              randomUUID(),
              req.user.id,
              body.room_id,
              body.guest_name,
              body.guest_email,
              body.guest_phone,
              body.check_in,
              body.check_out,
              total,
              body.deposit_amount,
            ],
          )
        ).rows[0];
      });
      res.status(201).json(reservation);
    }),
  );
  app.put(
    "/api/hotel/reservations/:id/status",
    hotel,
    asyncRoute(async (req, res) => {
      const reservationId = uuid.parse(req.params.id);
      const { status } = z
        .object({ status: z.enum(["checked_in", "checked_out", "cancelled"]) })
        .parse(req.body);
      const updated = await transaction(db, async (c) => {
        const { rows } = await c.query(
          "SELECT * FROM hotel_reservations WHERE id=$1 AND user_id=$2 FOR UPDATE",
          [reservationId, req.user.id],
        );
        const reservation = rows[0];
        if (!reservation) fail(404, "Reservation not found");
        const allowed =
          reservation.status === "booked"
            ? ["checked_in", "cancelled"]
            : reservation.status === "checked_in"
              ? ["checked_out"]
              : [];
        if (!allowed.includes(status))
          fail(409, "That reservation status change is not allowed");
        return (
          await c.query(
            "UPDATE hotel_reservations SET status=$1,updated_at=now() WHERE id=$2 AND user_id=$3 RETURNING *",
            [status, reservationId, req.user.id],
          )
        ).rows[0];
      });
      res.json(updated);
    }),
  );
  app.get(
    "/api/restaurant/tables",
    restaurant,
    asyncRoute(async (req, res) => {
      const { rows } = await db.query(
        "SELECT * FROM restaurant_tables WHERE user_id=$1 ORDER BY label",
        [req.user.id],
      );
      res.json(rows);
    }),
  );
  app.post(
    "/api/restaurant/tables",
    restaurant,
    asyncRoute(async (req, res) => {
      const table = z
        .object({
          label: z.string().trim().min(1).max(30),
          seats: z.number().int().min(1).max(100),
        })
        .parse(req.body);
      const { rows } = await db.query(
        `INSERT INTO restaurant_tables(id,user_id,label,seats)
         VALUES($1,$2,$3,$4) ON CONFLICT(user_id,label) DO NOTHING RETURNING *`,
        [randomUUID(), req.user.id, table.label, table.seats],
      );
      if (!rows[0]) fail(409, "A table with that label already exists");
      res.status(201).json(rows[0]);
    }),
  );
  app.put(
    "/api/restaurant/tables/:id",
    restaurant,
    asyncRoute(async (req, res) => {
      const tableId = uuid.parse(req.params.id);
      const body = z
        .object({
          label: z.string().trim().min(1).max(30),
          seats: z.number().int().min(1).max(100),
          status: z.enum(["available", "reserved", "maintenance"]),
        })
        .parse(req.body);
      const updated = await transaction(db, async (c) => {
        const { rows } = await c.query(
          "SELECT status FROM restaurant_tables WHERE id=$1 AND user_id=$2 FOR UPDATE",
          [tableId, req.user.id],
        );
        if (!rows[0]) fail(404, "Table not found");
        if (rows[0].status === "occupied")
          fail(409, "A table with an active kitchen ticket cannot be changed");
        const duplicate = await c.query(
          "SELECT 1 FROM restaurant_tables WHERE user_id=$1 AND label=$2 AND id<>$3",
          [req.user.id, body.label, tableId],
        );
        if (duplicate.rowCount)
          fail(409, "A table with that label already exists");
        return (
          await c.query(
            `UPDATE restaurant_tables SET label=$1,seats=$2,status=$3,updated_at=now()
             WHERE id=$4 AND user_id=$5 RETURNING *`,
            [body.label, body.seats, body.status, tableId, req.user.id],
          )
        ).rows[0];
      });
      res.json(updated);
    }),
  );
  app.get(
    "/api/restaurant/kitchen-tickets",
    restaurant,
    asyncRoute(async (req, res) => {
      const { rows } = await db.query(
        `SELECT k.*,t.label AS table_label,o.items_json,o.total,o.timestamp
         FROM restaurant_kitchen_tickets k
         JOIN restaurant_tables t ON t.id=k.table_id AND t.user_id=k.user_id
         JOIN orders o ON o.id=k.order_id AND o.user_id=k.user_id
         WHERE k.user_id=$1 ORDER BY k.created_at DESC LIMIT 200`,
        [req.user.id],
      );
      res.json(rows);
    }),
  );
  app.put(
    "/api/restaurant/kitchen-tickets/:id/status",
    restaurant,
    asyncRoute(async (req, res) => {
      const ticketId = uuid.parse(req.params.id);
      const { status } = z
        .object({
          status: z.enum(["preparing", "ready", "served", "cancelled"]),
        })
        .parse(req.body);
      const ticket = await transaction(db, async (c) => {
        const { rows } = await c.query(
          "SELECT * FROM restaurant_kitchen_tickets WHERE id=$1 AND user_id=$2 FOR UPDATE",
          [ticketId, req.user.id],
        );
        const current = rows[0];
        if (!current) fail(404, "Kitchen ticket not found");
        const allowed = {
          queued: ["preparing", "cancelled"],
          preparing: ["ready", "cancelled"],
          ready: ["served"],
          served: [],
          cancelled: [],
        };
        if (!allowed[current.status].includes(status))
          fail(409, "That kitchen ticket transition is not allowed");
        const updated = (
          await c.query(
            "UPDATE restaurant_kitchen_tickets SET status=$1,updated_at=now() WHERE id=$2 AND user_id=$3 RETURNING *",
            [status, ticketId, req.user.id],
          )
        ).rows[0];
        if (["served", "cancelled"].includes(status)) {
          const active = await c.query(
            "SELECT 1 FROM restaurant_kitchen_tickets WHERE table_id=$1 AND user_id=$2 AND status NOT IN ('served','cancelled') LIMIT 1",
            [current.table_id, req.user.id],
          );
          if (!active.rowCount)
            await c.query(
              "UPDATE restaurant_tables SET status='available',updated_at=now() WHERE id=$1 AND user_id=$2",
              [current.table_id, req.user.id],
            );
        }
        return updated;
      });
      res.json(ticket);
    }),
  );
  app.get(
    "/api/product-categories",
    retail,
    asyncRoute(async (req, res) => {
      const { rows } = await db.query(
        "SELECT name FROM product_categories WHERE user_id=$1 ORDER BY lower(name),name",
        [req.user.id],
      );
      res.json(rows.map((row) => row.name));
    }),
  );
  app.post(
    "/api/product-categories",
    retail,
    asyncRoute(async (req, res) => {
      const { name } = z
        .object({ name: z.string().trim().min(1).max(80) })
        .parse(req.body);
      try {
        const category = await transaction(db, async (c) => {
          const duplicate = await c.query(
            "SELECT name FROM product_categories WHERE user_id=$1 AND lower(name)=lower($2)",
            [req.user.id, name],
          );
          if (duplicate.rowCount) fail(409, "That category already exists");
          const { rows } = await c.query(
            "INSERT INTO product_categories(user_id,name) VALUES($1,$2) RETURNING name",
            [req.user.id, name],
          );
          return rows[0].name;
        });
        res.status(201).json({ name: category });
      } catch (error) {
        if (error.code === "23505") fail(409, "That category already exists");
        throw error;
      }
    }),
  );
  app.delete(
    "/api/product-categories/:name",
    retail,
    asyncRoute(async (req, res) => {
      const name = z.string().trim().min(1).max(80).parse(req.params.name);
      try {
        await transaction(db, async (c) => {
          const products = await c.query(
            "SELECT 1 FROM products WHERE user_id=$1 AND category=$2 LIMIT 1",
            [req.user.id, name],
          );
          if (products.rowCount)
            fail(
              409,
              "Move all products out of this category before removing it",
            );
          const removed = await c.query(
            "DELETE FROM product_categories WHERE user_id=$1 AND name=$2 RETURNING name",
            [req.user.id, name],
          );
          if (!removed.rowCount) fail(404, "Category not found");
        });
        res.json({ ok: true });
      } catch (error) {
        if (error.code === "23503")
          fail(
            409,
            "Move all products out of this category before removing it",
          );
        throw error;
      }
    }),
  );
  app.get(
    "/api/products",
    retail,
    asyncRoute(async (req, res) => {
      const { rows } = await db.query(
        "SELECT * FROM products WHERE user_id=$1 ORDER BY name",
        [req.user.id],
      );
      res.json(rows);
    }),
  );
  app.post(
    "/api/products",
    retail,
    asyncRoute(async (req, res) => {
      const p = productSchema.parse(req.body);
      const product = await transaction(db, async (c) => {
        const category = await c.query(
          "SELECT name FROM product_categories WHERE user_id=$1 AND name=$2 FOR KEY SHARE",
          [req.user.id, p.category],
        );
        if (!category.rowCount)
          fail(400, "Select a category from your category list");
        const { rows } = await c.query(
          "INSERT INTO products(id,user_id,name,category,price,stock,enabled,image) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *",
          [
            randomUUID(),
            req.user.id,
            p.name,
            p.category,
            p.price,
            p.stock,
            p.enabled,
            p.image,
          ],
        );
        return rows[0];
      });
      res.status(201).json(product);
    }),
  );
  app.put(
    "/api/products/:id",
    retail,
    asyncRoute(async (req, res) => {
      const id = uuid.parse(req.params.id),
        p = productSchema.parse(req.body);
      const product = await transaction(db, async (c) => {
        const ownedProduct = await c.query(
          "SELECT 1 FROM products WHERE id=$1 AND user_id=$2",
          [id, req.user.id],
        );
        if (!ownedProduct.rowCount) fail(404, "Product not found");
        const category = await c.query(
          "SELECT name FROM product_categories WHERE user_id=$1 AND name=$2 FOR KEY SHARE",
          [req.user.id, p.category],
        );
        if (!category.rowCount)
          fail(400, "Select a category from your category list");
        const { rows } = await c.query(
          "UPDATE products SET name=$1,category=$2,price=$3,stock=$4,enabled=$5,image=$6,updated_at=now() WHERE id=$7 AND user_id=$8 RETURNING *",
          [
            p.name,
            p.category,
            p.price,
            p.stock,
            p.enabled,
            p.image,
            id,
            req.user.id,
          ],
        );
        if (!rows[0]) fail(404, "Product not found");
        return rows[0];
      });
      res.json(product);
    }),
  );
  app.get(
    "/api/promotions",
    retail,
    asyncRoute(async (req, res) =>
      res.json(
        (
          await db.query(
            "SELECT * FROM promotions WHERE user_id=$1 ORDER BY created_at DESC",
            [req.user.id],
          )
        ).rows,
      ),
    ),
  );
  app.post(
    "/api/promotions",
    retail,
    asyncRoute(async (req, res) => {
      const p = promoSchema.parse(req.body);
      res
        .status(201)
        .json(
          (
            await db.query(
              "INSERT INTO promotions(id,user_id,name,type,value,active) VALUES($1,$2,$3,$4,$5,$6) RETURNING *",
              [randomUUID(), req.user.id, p.name, p.type, p.value, p.active],
            )
          ).rows[0],
        );
    }),
  );
  app.put(
    "/api/promotions/:id",
    retail,
    asyncRoute(async (req, res) => {
      const p = promoSchema.parse(req.body);
      const { rows } = await db.query(
        "UPDATE promotions SET name=$1,type=$2,value=$3,active=$4 WHERE id=$5 AND user_id=$6 RETURNING *",
        [
          p.name,
          p.type,
          p.value,
          p.active,
          uuid.parse(req.params.id),
          req.user.id,
        ],
      );
      if (!rows[0]) fail(404, "Promotion not found");
      res.json(rows[0]);
    }),
  );
  app.delete(
    "/api/promotions/:id",
    retail,
    asyncRoute(async (req, res) => {
      const { rows } = await db.query(
        "DELETE FROM promotions WHERE id=$1 AND user_id=$2 RETURNING id",
        [uuid.parse(req.params.id), req.user.id],
      );
      if (!rows[0]) fail(404, "Promotion not found");
      res.json({ ok: true });
    }),
  );
  app.get(
    "/api/orders",
    retail,
    asyncRoute(async (req, res) =>
      res.json(
        (
          await db.query(
            "SELECT * FROM orders WHERE user_id=$1 ORDER BY timestamp DESC LIMIT 200",
            [req.user.id],
          )
        ).rows,
      ),
    ),
  );
  app.post(
    "/api/orders/:id/receipt",
    retail,
    rateLimit({ windowMs: 60000, limit: 10 }),
    asyncRoute(async (req, res) => {
      const id = uuid.parse(req.params.id);
      const recipient = email.parse(req.body.email);
      const { rows } = await db.query(
        "SELECT o.*,u.business_name,u.currency FROM orders o JOIN users u ON u.id=o.user_id WHERE o.id=$1 AND o.user_id=$2",
        [id, req.user.id],
      );
      const order = rows[0];
      if (!order) fail(404, "Order not found");
      if (order.status !== "paid") fail(409, "Only paid orders can be emailed");
      const currency = new Intl.NumberFormat("en", {
        style: "currency",
        currency: order.currency,
      });
      const amount = (value) => currency.format(value / 100);
      const items = order.items_json
        .map(
          (item) =>
            `<tr><td>${escapeHtml(item.name)} &times; ${item.quantity}</td><td>${amount(item.price * item.quantity)}</td></tr>`,
        )
        .join("");
      await mail(
        db,
        recipient,
        "Your UniPOS receipt",
        `<h2>${escapeHtml(order.business_name)}</h2><p>Order #${escapeHtml(order.id.slice(0, 8))} &middot; ${escapeHtml(new Date(order.timestamp).toLocaleString())}</p><table>${items}</table><p>Subtotal: ${amount(order.subtotal)}</p><p>Discount: ${amount(order.discount_amount)}</p><p><strong>Total: ${amount(order.total)}</strong></p><p>Payment: ${escapeHtml(order.payment_method)}</p>`,
        "receipt",
      );
      res.status(202).json({ queued: true });
    }),
  );
  app.post(
    "/api/orders",
    auth,
    asyncRoute(async (req, res) => {
      const b = orderSchema.parse(req.body);
      const { modules } = await businessFeatures(db, req.user);
      const requiredModule = b.table_id ? "restaurant" : "retail";
      if (
        !modules.some(
          (module) => module.module_key === requiredModule && module.enabled,
        )
      )
        fail(
          403,
          `The ${requiredModule} feature is not enabled for this business`,
        );
      if (b.table_id && b.payment_method !== "cash")
        fail(409, "Dine-in table checkout currently supports cash only");
      if (b.payment_method === "card")
        fail(409, "Card payments are not available yet. Please use cash.");
      const order = await transaction(db, async (c) => {
        // Serialize orders per tenant: safe idempotency and predictable stock changes.
        const current = (
          await c.query("SELECT * FROM users WHERE id=$1 FOR UPDATE", [
            req.user.id,
          ])
        ).rows[0];
        if (!current || !licensed(current))
          fail(402, "License is no longer active");
        const existing = await c.query(
          "SELECT * FROM orders WHERE user_id=$1 AND client_id=$2",
          [req.user.id, b.client_id],
        );
        if (existing.rows[0]) return existing.rows[0];
        let table = null;
        if (b.table_id) {
          const { rows: tables } = await c.query(
            "SELECT * FROM restaurant_tables WHERE id=$1 AND user_id=$2 FOR UPDATE",
            [b.table_id, req.user.id],
          );
          table = tables[0];
          if (!table) fail(404, "Restaurant table not found");
          if (table.status !== "available")
            fail(409, "Restaurant table is not available");
        }
        const { rows } = await c.query(
          "SELECT * FROM products WHERE user_id=$1 AND id=ANY($2::uuid[]) AND enabled=true ORDER BY id FOR UPDATE",
          [req.user.id, b.items.map((i) => i.id)],
        );
        if (rows.length !== b.items.length)
          fail(400, "One or more products are unavailable");
        const items = b.items.map((i) => {
          const p = rows.find((p) => p.id === i.id);
          if (p.stock !== null && p.stock < i.quantity)
            fail(409, `Insufficient stock for ${p.name}`);
          return {
            id: p.id,
            name: p.name,
            price: p.price,
            quantity: i.quantity,
          };
        });
        let promo = null;
        if (b.promo_id) {
          promo = (
            await c.query(
              "SELECT * FROM promotions WHERE id=$1 AND user_id=$2 AND active=true",
              [b.promo_id, req.user.id],
            )
          ).rows[0];
          if (!promo) fail(400, "Promotion is unavailable");
        }
        const t = totals(items, promo);
        if (
          b.payment_method === "cash" &&
          (b.cash_received === null || b.cash_received < t.total)
        )
          fail(400, "Cash received must cover the total");
        if (b.payment_method === "card" && t.total === 0)
          fail(400, "Use cash for a zero-total order");
        for (const i of items)
          await c.query(
            "UPDATE products SET stock=stock-$1,updated_at=now() WHERE id=$2 AND user_id=$3 AND stock IS NOT NULL",
            [i.quantity, i.id, req.user.id],
          );
        const { rows: saved } = await c.query(
          "INSERT INTO orders(id,user_id,client_id,items_json,subtotal,discount_amount,total,payment_method,cash_received,promo_id,status,table_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *",
          [
            randomUUID(),
            req.user.id,
            b.client_id,
            JSON.stringify(items),
            t.subtotal,
            t.discount_amount,
            t.total,
            b.payment_method,
            b.cash_received,
            b.promo_id,
            b.payment_method === "cash" ? "paid" : "pending",
            b.table_id,
          ],
        );
        if (table) {
          await c.query(
            "UPDATE restaurant_tables SET status='occupied',updated_at=now() WHERE id=$1 AND user_id=$2",
            [table.id, req.user.id],
          );
          await c.query(
            `INSERT INTO restaurant_kitchen_tickets(id,user_id,order_id,table_id)
             VALUES($1,$2,$3,$4)`,
            [randomUUID(), req.user.id, saved[0].id, table.id],
          );
        }
        return saved[0];
      });
      if (order.payment_method === "card" && order.status === "pending") {
        let session;
        try {
          session = await stripe.checkout.sessions.create(
            {
              mode: "payment",
              payment_method_types: ["card"],
              line_items: [
                {
                  price_data: {
                    currency: req.user.currency.toLowerCase(),
                    unit_amount: order.total,
                    product_data: {
                      name: `UniPOS order ${order.id.slice(0, 8)}`,
                    },
                  },
                  quantity: 1,
                },
              ],
              metadata: {
                kind: "sale",
                order_id: order.id,
                user_id: req.user.id,
              },
              client_reference_id: req.user.id,
              success_url: `${url}/?payment=success`,
              cancel_url: `${url}/?payment=cancelled`,
            },
            { idempotencyKey: `sale-${order.id}` },
          );
        } catch {
          fail(
            503,
            "Payment checkout unavailable. Order remains pending; retry with the same order ID.",
          );
        }
        if (
          session.metadata?.kind !== "sale" ||
          session.metadata?.order_id !== order.id ||
          session.metadata?.user_id !== req.user.id ||
          session.client_reference_id !== req.user.id ||
          session.mode !== "payment" ||
          session.currency?.toUpperCase() !== req.user.currency ||
          session.amount_total !== order.total ||
          !session.id ||
          !session.url
        )
          fail(
            503,
            "Stripe returned a Checkout session that does not match this order",
          );
        const { rows: linked } = await db.query(
          "UPDATE orders SET checkout_session_id=$1 WHERE id=$2 AND user_id=$3 AND status='pending' AND (checkout_session_id IS NULL OR checkout_session_id=$1) RETURNING id",
          [session.id, order.id, req.user.id],
        );
        if (!linked[0])
          fail(409, "Order changed while preparing its Checkout session");
        res.status(201).json({ ...order, checkout_url: session.url });
      } else res.status(201).json(order);
    }),
  );
  app.post(
    "/api/orders/:id/cancel",
    retail,
    asyncRoute(async (req, res) => {
      const id = uuid.parse(req.params.id);
      await transaction(db, async (c) => {
        const { rows } = await c.query(
          "SELECT * FROM orders WHERE id=$1 AND user_id=$2 FOR UPDATE",
          [id, req.user.id],
        );
        const order = rows[0];
        if (!order) fail(404, "Order not found");
        if (order.status !== "pending")
          fail(409, "Only pending payments can be cancelled");
        if (!stripe)
          fail(
            503,
            "Card payment cancellation is unavailable. Please contact your administrator.",
          );
        if (!order.checkout_session_id)
          fail(409, "Payment state must be reconciled by an administrator");
        const session = await stripe.checkout.sessions.retrieve(
          order.checkout_session_id,
        );
        if (
          session.id !== order.checkout_session_id ||
          session.metadata?.kind !== "sale" ||
          session.metadata?.order_id !== id ||
          session.metadata?.user_id !== req.user.id ||
          session.mode !== "payment" ||
          session.amount_total !== order.total ||
          session.currency?.toUpperCase() !== req.user.currency
        )
          fail(409, "Payment identity mismatch");
        if (session.status === "complete" || session.payment_status === "paid")
          fail(409, "Payment has completed; wait for confirmation");
        if (session.status === "open") {
          const expired = await stripe.checkout.sessions.expire(session.id);
          if (expired.status !== "expired")
            fail(409, "Stripe checkout could not be safely cancelled");
        }
        await releaseOrder(c, id, req.user.id);
      });
      res.json({ ok: true });
    }),
  );
  registerStripeBillingRoutes(app, { db, stripe, url, account, asyncRoute });
  app.get("/api/admin/me", admin, (req, res) =>
    res.json({ email: req.user.email, kind: "admin" }),
  );
  app.get(
    "/api/admin/feature-requests",
    admin,
    asyncRoute(async (req, res) => {
      const { rows } = await db.query(
        `SELECT fr.id,fr.user_id,fr.module_key,fr.category_key,fr.title,
                fr.description,fr.status,fr.admin_note,fr.created_at,fr.updated_at,
                u.business_name,u.email,d.name AS module_name,c.name AS category_name
         FROM feature_requests fr
         JOIN users u ON u.id=fr.user_id
         JOIN business_categories c ON c.category_key=fr.category_key
         LEFT JOIN module_definitions d ON d.module_key=fr.module_key
         ORDER BY CASE fr.status WHEN 'pending' THEN 0 WHEN 'reviewing' THEN 1 ELSE 2 END,
                  fr.created_at DESC LIMIT 1000`,
      );
      res.json(rows);
    }),
  );
  app.put(
    "/api/admin/feature-requests/:id",
    admin,
    asyncRoute(async (req, res) => {
      const id = uuid.parse(req.params.id);
      const body = z
        .object({
          status: z.enum(["pending", "reviewing", "approved", "rejected"]),
          admin_note: z.string().trim().max(1000).default(""),
        })
        .parse(req.body);
      await transaction(db, async (c) => {
        const { rows: currentRows } = await c.query(
          "SELECT * FROM feature_requests WHERE id=$1 FOR UPDATE",
          [id],
        );
        const current = currentRows[0];
        if (!current) fail(404, "Feature request not found");
        if (current.status === "approved" && body.status !== "approved")
          fail(409, "Approved requests cannot be reopened");
        if (body.status === "approved" && current.module_key) {
          const { rows: modules } = await c.query(
            "SELECT module_key,published FROM module_definitions WHERE module_key=$1",
            [current.module_key],
          );
          if (!modules[0]?.published)
            fail(409, "This module is not implemented and published yet");
          const { rows: dependencies } = await c.query(
            "SELECT requires_module_key FROM module_dependencies WHERE module_key=$1",
            [current.module_key],
          );
          for (const dependency of dependencies) {
            const assigned = await c.query(
              "SELECT 1 FROM business_modules WHERE user_id=$1 AND module_key=$2 AND enabled=true",
              [current.user_id, dependency.requires_module_key],
            );
            if (!assigned.rowCount)
              fail(409, `Grant ${dependency.requires_module_key} first`);
          }
          await c.query(
            `INSERT INTO business_modules(user_id,module_key,enabled,source,activated_at,deactivated_at)
             VALUES($1,$2,true,'admin',now(),NULL)
             ON CONFLICT(user_id,module_key) DO UPDATE
             SET enabled=true,source='admin',activated_at=now(),deactivated_at=NULL`,
            [current.user_id, current.module_key],
          );
        }
        const { rows } = await c.query(
          `UPDATE feature_requests
           SET status=$1,admin_note=NULLIF($2,''),updated_at=now(),
               reviewed_by=$3,reviewed_at=now()
           WHERE id=$4 RETURNING user_id`,
          [body.status, body.admin_note, req.user.id, id],
        );
        await c.query(
          "INSERT INTO audit_log(id,actor_id,action,target_id) VALUES($1,$2,$3,$4)",
          [
            randomUUID(),
            req.user.id,
            `feature_request_${body.status}`,
            rows[0].user_id,
          ],
        );
      });
      res.json({ ok: true });
    }),
  );
  app.delete(
    "/api/admin/feature-requests/:id",
    admin,
    asyncRoute(async (req, res) => {
      const id = uuid.parse(req.params.id);
      await transaction(db, async (c) => {
        const { rows } = await c.query(
          "DELETE FROM feature_requests WHERE id=$1 RETURNING id",
          [id],
        );
        if (!rows[0]) fail(404, "Feature request not found");
        await c.query(
          "INSERT INTO audit_log(id,actor_id,action,target_id) VALUES($1,$2,'delete_feature_request',$3)",
          [randomUUID(), req.user.id, id],
        );
      });
      res.json({ ok: true });
    }),
  );
  app.get(
    "/api/admin/businesses",
    admin,
    asyncRoute(async (req, res) => {
      const { rows } = await db.query(
        `SELECT u.id,u.email,u.business_name,u.currency,u.status,u.module_keys,u.license_expiry,u.created_at,
                (u.password_hash IS NOT NULL) AS has_password,
                COALESCE(ARRAY(SELECT a.category_key FROM business_category_assignments a WHERE a.user_id=u.id ORDER BY a.category_key),ARRAY[]::text[]) AS category_keys,
                COALESCE(ARRAY(SELECT bm.module_key FROM business_modules bm WHERE bm.user_id=u.id AND bm.enabled=true ORDER BY bm.module_key),u.module_keys) AS enabled_module_keys
         FROM users u ORDER BY u.created_at DESC LIMIT 1000`,
      );
      res.json(
        rows.map((u) => ({
          ...publicUser(u),
          created_at: u.created_at,
          has_password: u.has_password,
          category_keys: u.category_keys,
          enabled_module_keys: u.enabled_module_keys,
          display_status:
            u.status === "revoked"
              ? "suspended"
              : u.status === "active" &&
                  new Date(u.license_expiry) <= new Date()
                ? "expired"
                : u.status,
        })),
      );
    }),
  );
  app.get(
    "/api/admin/businesses/:id/payments",
    admin,
    asyncRoute(async (req, res) =>
      res.json(
        (
          await db.query(
            "SELECT * FROM license_payments WHERE user_id=$1 ORDER BY paid_at DESC",
            [uuid.parse(req.params.id)],
          )
        ).rows,
      ),
    ),
  );
  app.get(
    "/api/admin/businesses/:id/workspace",
    admin,
    asyncRoute(async (req, res) => {
      const id = uuid.parse(req.params.id);
      const { rows: businesses } = await db.query(
        `SELECT u.id,u.email,u.business_name,u.currency,u.status,u.module_keys,u.license_expiry,u.created_at,
                COALESCE(ARRAY(SELECT a.category_key FROM business_category_assignments a WHERE a.user_id=u.id ORDER BY a.category_key),ARRAY[]::text[]) AS category_keys,
                COALESCE(ARRAY(SELECT bm.module_key FROM business_modules bm WHERE bm.user_id=u.id AND bm.enabled=true ORDER BY bm.module_key),u.module_keys) AS enabled_module_keys
         FROM users u WHERE u.id=$1`,
        [id],
      );
      if (!businesses[0]) fail(404, "Business not found");
      const [products, promotions, orders, payments] = await Promise.all([
        db.query("SELECT * FROM products WHERE user_id=$1 ORDER BY name", [id]),
        db.query(
          "SELECT * FROM promotions WHERE user_id=$1 ORDER BY created_at DESC",
          [id],
        ),
        db.query(
          "SELECT * FROM orders WHERE user_id=$1 ORDER BY timestamp DESC LIMIT 200",
          [id],
        ),
        db.query(
          "SELECT * FROM license_payments WHERE user_id=$1 ORDER BY paid_at DESC",
          [id],
        ),
      ]);
      const history = await db.query(
        "SELECT EXISTS(SELECT 1 FROM orders WHERE user_id=$1) OR EXISTS(SELECT 1 FROM license_payments WHERE user_id=$1) OR EXISTS(SELECT 1 FROM billing_checkout_sessions WHERE user_id=$1 AND status='open') AS has_financial_history",
        [id],
      );
      res.json({
        business: {
          ...publicUser(businesses[0]),
          created_at: businesses[0].created_at,
          category_keys: businesses[0].category_keys,
          enabled_module_keys: businesses[0].enabled_module_keys,
        },
        has_financial_history: history.rows[0].has_financial_history,
        products: products.rows,
        promotions: promotions.rows,
        orders: orders.rows,
        payments: payments.rows,
      });
    }),
  );
  app.put(
    "/api/admin/businesses/:id",
    admin,
    asyncRoute(async (req, res) => {
      const id = uuid.parse(req.params.id);
      const b = z
        .object({
          email,
          business_name: z.string().trim().min(2).max(120),
          currency: z.enum(["LKR", "USD"]),
        })
        .parse(req.body);
      await transaction(db, async (c) => {
        const { rows } = await c.query(
          "SELECT * FROM users WHERE id=$1 FOR UPDATE",
          [id],
        );
        if (!rows[0]) fail(404, "Business not found");
        if (b.email !== rows[0].email) {
          const duplicate = await c.query(
            "SELECT 1 FROM users WHERE email=$1 AND id<>$2",
            [b.email, id],
          );
          if (duplicate.rowCount) fail(409, "Email is already in use");
        }
        if (b.currency !== rows[0].currency) {
          const history = await c.query(
            "SELECT EXISTS(SELECT 1 FROM orders WHERE user_id=$1) OR EXISTS(SELECT 1 FROM license_payments WHERE user_id=$1) OR EXISTS(SELECT 1 FROM billing_checkout_sessions WHERE user_id=$1 AND status='open') AS has_history",
            [id],
          );
          if (history.rows[0].has_history)
            fail(
              409,
              "Currency cannot change after sales, payment history, or while a checkout is open",
            );
        }
        await c.query(
          "UPDATE users SET email=$1,business_name=$2,currency=$3 WHERE id=$4",
          [b.email, b.business_name, b.currency, id],
        );
        if (b.email !== rows[0].email) {
          await c.query("DELETE FROM tokens WHERE user_id=$1", [id]);
          if (rows[0].status === "approved" && !rows[0].password_hash) {
            const token = await oneTimeToken(
              c,
              { ...rows[0], email: b.email },
              "activate",
            );
            await mail(
              c,
              b.email,
              "Set your UniPOS password",
              `<p>Your business account is approved. <a href="${url}/?action=activate#${token}">Set your password</a>.</p><p>This link expires in 24 hours. Contact the UniPOS administrator if you need a new setup link.</p>`,
              "registration",
            );
          }
        }
        await c.query(
          "INSERT INTO audit_log(id,actor_id,action,target_id) VALUES($1,$2,'edit_profile',$3)",
          [randomUUID(), req.user.id, id],
        );
      });
      const { rows } = await db.query(
        "SELECT id,email,business_name,currency,status,module_keys,license_expiry,created_at FROM users WHERE id=$1",
        [id],
      );
      res.json({ ...publicUser(rows[0]), created_at: rows[0].created_at });
    }),
  );
  app.post(
    "/api/admin/businesses/:id/products",
    admin,
    asyncRoute(async (req, res) => {
      const businessId = uuid.parse(req.params.id);
      const p = productSchema.parse(req.body);
      const product = await transaction(db, async (c) => {
        await ensureBusiness(c, businessId);
        p.category = await ensureProductCategory(c, businessId, p.category);
        const { rows } = await c.query(
          "INSERT INTO products(id,user_id,name,category,price,stock,enabled,image) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *",
          [
            randomUUID(),
            businessId,
            p.name,
            p.category,
            p.price,
            p.stock,
            p.enabled,
            p.image,
          ],
        );
        await auditAdmin(c, req.user.id, "create_product", businessId);
        return rows[0];
      });
      res.status(201).json(product);
    }),
  );
  app.put(
    "/api/admin/businesses/:id/products/:productId",
    admin,
    asyncRoute(async (req, res) => {
      const businessId = uuid.parse(req.params.id);
      const productId = uuid.parse(req.params.productId);
      const p = productSchema.parse(req.body);
      const product = await transaction(db, async (c) => {
        p.category = await ensureProductCategory(c, businessId, p.category);
        const { rows } = await c.query(
          "UPDATE products SET name=$1,category=$2,price=$3,stock=$4,enabled=$5,image=$6,updated_at=now() WHERE id=$7 AND user_id=$8 RETURNING *",
          [
            p.name,
            p.category,
            p.price,
            p.stock,
            p.enabled,
            p.image,
            productId,
            businessId,
          ],
        );
        if (!rows[0]) fail(404, "Product not found");
        await auditAdmin(c, req.user.id, "edit_product", businessId);
        return rows[0];
      });
      res.json(product);
    }),
  );
  app.post(
    "/api/admin/businesses/:id/promotions",
    admin,
    asyncRoute(async (req, res) => {
      const businessId = uuid.parse(req.params.id);
      const p = promoSchema.parse(req.body);
      const promotion = await transaction(db, async (c) => {
        await ensureBusiness(c, businessId);
        const { rows } = await c.query(
          "INSERT INTO promotions(id,user_id,name,type,value,active) VALUES($1,$2,$3,$4,$5,$6) RETURNING *",
          [randomUUID(), businessId, p.name, p.type, p.value, p.active],
        );
        await auditAdmin(c, req.user.id, "create_promotion", businessId);
        return rows[0];
      });
      res.status(201).json(promotion);
    }),
  );
  app.put(
    "/api/admin/businesses/:id/promotions/:promotionId",
    admin,
    asyncRoute(async (req, res) => {
      const businessId = uuid.parse(req.params.id);
      const promotionId = uuid.parse(req.params.promotionId);
      const p = promoSchema.parse(req.body);
      const promotion = await transaction(db, async (c) => {
        const { rows } = await c.query(
          "UPDATE promotions SET name=$1,type=$2,value=$3,active=$4 WHERE id=$5 AND user_id=$6 RETURNING *",
          [p.name, p.type, p.value, p.active, promotionId, businessId],
        );
        if (!rows[0]) fail(404, "Promotion not found");
        await auditAdmin(c, req.user.id, "edit_promotion", businessId);
        return rows[0];
      });
      res.json(promotion);
    }),
  );
  app.post(
    "/api/admin/businesses/:id/orders/:orderId/fail",
    admin,
    asyncRoute(async (req, res) => {
      const businessId = uuid.parse(req.params.id);
      const orderId = uuid.parse(req.params.orderId);
      const { rows } = await db.query(
        "SELECT * FROM orders WHERE id=$1 AND user_id=$2",
        [orderId, businessId],
      );
      const order = rows[0];
      if (!order) fail(404, "Order not found");
      if (order.status !== "pending" || order.payment_method !== "card")
        fail(409, "Only pending card payments can be reconciled");
      if (!stripe)
        fail(
          503,
          "Card payment reconciliation is unavailable. Please contact your administrator.",
        );
      if (!order.checkout_session_id)
        fail(409, "Order has no Stripe checkout session to reconcile");
      const session = await stripe.checkout.sessions.retrieve(
        order.checkout_session_id,
      );
      if (
        session.id !== order.checkout_session_id ||
        session.metadata?.kind !== "sale" ||
        session.metadata?.order_id !== order.id ||
        session.metadata?.user_id !== businessId ||
        session.mode !== "payment" ||
        session.amount_total !== order.total
      )
        fail(409, "Payment identity mismatch");
      const business = (
        await db.query("SELECT currency FROM users WHERE id=$1", [businessId])
      ).rows[0];
      if (!business) fail(404, "Business not found");
      if (session.currency?.toUpperCase() !== business.currency)
        fail(409, "Payment currency mismatch");
      if (session.status === "complete" || session.payment_status === "paid")
        fail(409, "Payment completed; the order cannot be marked failed");
      if (session.status === "open") {
        const expired = await stripe.checkout.sessions.expire(session.id);
        if (expired.status !== "expired")
          fail(409, "Stripe checkout could not be safely cancelled");
      }
      await transaction(db, async (c) => {
        const { rows: locked } = await c.query(
          "SELECT status,checkout_session_id FROM orders WHERE id=$1 AND user_id=$2 FOR UPDATE",
          [orderId, businessId],
        );
        if (
          !locked[0] ||
          locked[0].status !== "pending" ||
          locked[0].checkout_session_id !== session.id
        )
          fail(409, "Order status changed; refresh and try again");
        await releaseOrder(c, orderId, businessId);
        await c.query(
          "INSERT INTO audit_log(id,actor_id,action,target_id) VALUES($1,$2,'fail_order',$3)",
          [randomUUID(), req.user.id, businessId],
        );
      });
      res.json({ ok: true });
    }),
  );
  app.post(
    "/api/admin/businesses/:id/action",
    admin,
    asyncRoute(async (req, res) => {
      const id = uuid.parse(req.params.id),
        b = z
          .object({
            action: z.enum([
              "approve",
              "reject",
              "extend",
              "set_license_expiry",
              "adjust_license",
              "revoke",
              "suspend",
              "reactivate",
            ]),
            reason: z.string().max(500).default(""),
            days: z.number().int().min(1).max(730).default(365),
            expiry_date: z
              .string()
              .regex(/^\d{4}-\d{2}-\d{2}$/)
              .optional(),
            timezone_offset: z.number().int().min(-840).max(840).optional(),
            adjustment_days: z.number().int().min(-730).max(730).optional(),
          })
          .refine(
            (body) =>
              body.action !== "set_license_expiry" ||
              (body.expiry_date !== undefined &&
                body.timezone_offset !== undefined),
            {
              message: "Select a license expiry date",
              path: ["expiry_date"],
            },
          )
          .refine(
            (body) =>
              body.action !== "adjust_license" ||
              (body.adjustment_days !== undefined &&
                body.adjustment_days !== 0),
            {
              message: "Choose a non-zero number of days to add or remove",
              path: ["adjustment_days"],
            },
          )
          .parse(req.body);
      await transaction(db, async (c) => {
        const { rows } = await c.query(
          "SELECT * FROM users WHERE id=$1 FOR UPDATE",
          [id],
        );
        const u = rows[0];
        if (!u) fail(404, "Business not found");
        if (["approve", "reject"].includes(b.action) && u.status !== "pending")
          fail(409, "Only pending accounts can be approved or rejected");
        if (b.action === "approve") {
          await c.query(
            "UPDATE users SET status=CASE WHEN license_expiry>now() THEN 'active' ELSE 'approved' END WHERE id=$1",
            [id],
          );
          if (u.password_hash) {
            await mail(
              c,
              u.email,
              "Your UniPOS business is approved",
              `<p>Your business has been approved. Sign in using your existing password.</p>`,
              "registration",
            );
          } else {
            const token = await oneTimeToken(c, u, "activate");
            await mail(
              c,
              u.email,
              "Welcome to UniPOS",
              `<p>Your business has been approved.</p><p><a href="${url}/?action=activate#${token}">Activate your account and set your password</a></p><p>This link expires in 24 hours. If it expires, contact the UniPOS administrator to request a new setup link.</p>`,
              "registration",
            );
          }
        }
        if (b.action === "reject") {
          if (!b.reason.trim()) fail(400, "Please provide a rejection reason");
          await c.query("UPDATE users SET status='rejected' WHERE id=$1", [id]);
          await mail(
            c,
            u.email,
            "Your UniPOS application",
            `<p>We are unable to approve your application at this time.</p><p>${escapeHtml(b.reason)}</p>`,
            "registration",
          );
        }
        if (b.action === "extend") {
          if (!["approved", "active"].includes(u.status))
            fail(409, "An approved account is required");
          const expiry = new Date(
            Math.max(Date.now(), new Date(u.license_expiry || 0).getTime()) +
              b.days * 86400000,
          );
          await c.query(
            "UPDATE users SET license_expiry=$1,status='active' WHERE id=$2",
            [expiry, id],
          );
        }
        if (b.action === "set_license_expiry") {
          if (!["approved", "active", "revoked"].includes(u.status))
            fail(409, "An approved account is required");
          const parsedDate = new Date(`${b.expiry_date}T00:00:00.000Z`);
          if (
            !Number.isFinite(parsedDate.getTime()) ||
            parsedDate.toISOString().slice(0, 10) !== b.expiry_date
          )
            fail(400, "License expiry date is invalid");
          const localToday = new Date(Date.now() - b.timezone_offset * 60000)
            .toISOString()
            .slice(0, 10);
          if (b.expiry_date <= localToday)
            fail(400, "License expiry must be after today");
          const [year, month, day] = b.expiry_date.split("-").map(Number);
          const expiry = new Date(
            Date.UTC(year, month - 1, day + 1) + b.timezone_offset * 60000 - 1,
          );
          const currentExpiry = new Date(
            u.license_expiry || Date.now(),
          ).getTime();
          const localBaseDate = new Date(
            Math.max(Date.now(), currentExpiry) - b.timezone_offset * 60000,
          )
            .toISOString()
            .slice(0, 10);
          const [baseYear, baseMonth, baseDay] = localBaseDate
            .split("-")
            .map(Number);
          const latestAllowedDate = new Date(
            Date.UTC(baseYear, baseMonth - 1, baseDay + 730),
          )
            .toISOString()
            .slice(0, 10);
          if (b.expiry_date > latestAllowedDate)
            fail(400, "License expiry cannot be set more than 730 days ahead");
          await c.query(
            `UPDATE users
             SET license_expiry=$1,
                 status=CASE
                   WHEN status='revoked' THEN status
                   ELSE 'active'
                 END
             WHERE id=$2`,
            [expiry, id],
          );
        }
        if (b.action === "adjust_license") {
          if (!["approved", "active", "revoked"].includes(u.status))
            fail(409, "An approved account is required");
          const currentExpiry = new Date(
            u.license_expiry || Date.now(),
          ).getTime();
          const expiry = new Date(currentExpiry + b.adjustment_days * 86400000);
          if (!Number.isFinite(expiry.getTime()))
            fail(400, "License expiry adjustment is invalid");
          if (expiry.getTime() <= Date.now())
            fail(400, "License expiry cannot be reduced to today or earlier");
          await c.query(
            `UPDATE users
             SET license_expiry=$1,
                 status=CASE
                   WHEN status='revoked' THEN status
                   WHEN $1>now() THEN 'active'
                   ELSE 'approved'
                 END
             WHERE id=$2`,
            [expiry, id],
          );
        }
        if (["revoke", "suspend"].includes(b.action)) {
          if (!["active", "approved"].includes(u.status))
            fail(409, "Only approved businesses can be suspended");
          await c.query("UPDATE users SET status='revoked' WHERE id=$1", [id]);
          await c.query("DELETE FROM sessions WHERE subject_id=$1", [id]);
        }
        if (b.action === "reactivate") {
          if (u.status !== "revoked")
            fail(409, "Only suspended businesses can be reactivated");
          await c.query(
            "UPDATE users SET status=CASE WHEN license_expiry>now() THEN 'active' ELSE 'approved' END WHERE id=$1",
            [id],
          );
        }
        await c.query(
          "INSERT INTO audit_log(id,actor_id,action,target_id) VALUES($1,$2,$3,$4)",
          [randomUUID(), req.user.id, b.action, id],
        );
      });
      res.json({ ok: true });
    }),
  );
  app.post(
    "/api/admin/businesses/:id/password-link",
    admin,
    asyncRoute(async (req, res) => {
      const id = uuid.parse(req.params.id);
      await transaction(db, async (c) => {
        const { rows } = await c.query(
          "SELECT * FROM users WHERE id=$1 FOR UPDATE",
          [id],
        );
        const user = rows[0];
        if (!user) fail(404, "Business not found");
        if (!["approved", "active"].includes(user.status))
          fail(409, "Only approved businesses can receive a password link");
        if (user.password_hash)
          fail(
            409,
            "This business already has a password; no reset email is available",
          );
        const token = await oneTimeToken(c, user, "activate");
        await mail(
          c,
          user.email,
          "Set your UniPOS password",
          `<p>Your business account is approved.</p><p><a href="${url}/?action=activate#${token}">Set your password</a></p><p>This link expires in 24 hours.</p>`,
          "registration",
        );
        await auditAdmin(c, req.user.id, "send_password_link", id);
      });
      res.json({ message: "Password setup link queued for email delivery." });
    }),
  );
  app.delete(
    "/api/admin/businesses/:id",
    admin,
    asyncRoute(async (req, res) => {
      const id = uuid.parse(req.params.id);
      const body = z
        .object({ confirm_business_name: z.string().trim().min(2).max(120) })
        .parse(req.body);
      await transaction(db, async (c) => {
        const { rows } = await c.query(
          "SELECT id,email,business_name FROM users WHERE id=$1 FOR UPDATE",
          [id],
        );
        const business = rows[0];
        if (!business) fail(404, "Business not found");
        if (body.confirm_business_name !== business.business_name)
          fail(400, "Enter the exact business name to confirm deletion");
        const pendingPayments = await c.query(
          "SELECT 1 FROM orders WHERE user_id=$1 AND status='pending' AND payment_method='card' LIMIT 1",
          [id],
        );
        if (pendingPayments.rowCount)
          fail(
            409,
            "Resolve pending card payments before permanently deleting this business",
          );

        await c.query(
          "INSERT INTO audit_log(id,actor_id,action,target_id) VALUES($1,$2,'delete_business',$3)",
          [randomUUID(), req.user.id, id],
        );
        await c.query(
          "DELETE FROM sessions WHERE subject_id=$1 AND kind='business'",
          [id],
        );
        await c.query("DELETE FROM tokens WHERE user_id=$1", [id]);
        await c.query(
          "DELETE FROM mail_outbox WHERE recipient=$1 AND sent_at IS NULL",
          [business.email],
        );
        await c.query("DELETE FROM reminder_log WHERE user_id=$1", [id]);
        await c.query("DELETE FROM hotel_reservations WHERE user_id=$1", [id]);
        await c.query(
          "DELETE FROM restaurant_kitchen_tickets WHERE user_id=$1",
          [id],
        );
        await c.query("UPDATE orders SET table_id=NULL WHERE user_id=$1", [id]);
        await c.query("DELETE FROM restaurant_tables WHERE user_id=$1", [id]);
        await c.query("DELETE FROM hotel_rooms WHERE user_id=$1", [id]);
        await c.query("DELETE FROM orders WHERE user_id=$1", [id]);
        await c.query("DELETE FROM products WHERE user_id=$1", [id]);
        await c.query("DELETE FROM promotions WHERE user_id=$1", [id]);
        await c.query("DELETE FROM license_payments WHERE user_id=$1", [id]);
        await c.query("DELETE FROM module_licenses WHERE user_id=$1", [id]);
        await c.query("DELETE FROM users WHERE id=$1", [id]);
      });
      res.json({ ok: true });
    }),
  );
  app.get(
    "/api/admin/revenue",
    admin,
    asyncRoute(async (req, res) => {
      const { rows } = await db.query(
        "SELECT currency,count(*)::int AS active_licenses FROM users WHERE status='active' AND license_expiry>now() GROUP BY currency",
      );
      const paid = await db.query(
        "SELECT u.currency,COALESCE(sum(p.amount),0)::bigint AS lifetime_revenue,COALESCE(sum(p.amount) FILTER(WHERE p.paid_at>now()-interval '365 days'),0)::bigint AS annual_revenue FROM license_payments p JOIN users u ON u.id=p.user_id GROUP BY u.currency",
      );
      const renewals = await db.query(
        "SELECT count(*)::int AS upcoming FROM users WHERE status='active' AND license_expiry BETWEEN now() AND now()+interval '30 days'",
      );
      res.json({
        licenses: rows,
        revenue: paid.rows,
        upcoming: renewals.rows[0].upcoming,
      });
    }),
  );
  app.get(
    "/api/admin/export",
    admin,
    asyncRoute(async (req, res) => {
      const { rows } = await db.query(
        "SELECT email,business_name,currency,status,license_expiry FROM users ORDER BY created_at DESC",
      );
      const csvCell = (v) =>
        '"' +
        String(v ?? "")
          .replace(/^[=+@-]/, "' $&")
          .replaceAll('"', '""') +
        '"';
      res
        .type("text/csv")
        .attachment("unipos-businesses.csv")
        .send(
          "email,business_name,currency,status,license_expiry\r\n" +
            rows
              .map((r) => Object.values(r).map(csvCell).join(","))
              .join("\r\n"),
        );
    }),
  );
  app.use("/api", (req, res) =>
    res.status(404).json({ error: "Endpoint not found" }),
  );
  app.use((e, req, res, next) => {
    if (e instanceof z.ZodError)
      return res
        .status(400)
        .json({ error: e.issues.map((i) => i.message).join("; ") });
    if (e.type === "entity.parse.failed")
      return res.status(400).json({ error: "Invalid JSON" });
    if (e.code === "23505")
      return res.status(409).json({ error: "Record already exists" });
    if (!e.status) console.error("Request failed:", e.code || e.name);
    res
      .status(e.status || 500)
      .json({ error: e.status ? e.message : "Unexpected server error" });
  });
  return app;
}
async function releaseOrder(c, id, userId) {
  const { rows } = await c.query(
    "UPDATE orders SET status='failed' WHERE id=$1 AND user_id=$2 AND status='pending' RETURNING items_json",
    [id, userId],
  );
  if (rows[0])
    for (const i of rows[0].items_json)
      await c.query(
        "UPDATE products SET stock=stock+$1 WHERE id=$2 AND user_id=$3 AND stock IS NOT NULL",
        [i.quantity, i.id, userId],
      );
}
async function ensureBusiness(db, id) {
  const { rows } = await db.query("SELECT id FROM users WHERE id=$1", [id]);
  if (!rows[0]) fail(404, "Business not found");
}
async function auditAdmin(db, actorId, action, businessId) {
  await db.query(
    "INSERT INTO audit_log(id,actor_id,action,target_id) VALUES($1,$2,$3,$4)",
    [randomUUID(), actorId, action, businessId],
  );
}
