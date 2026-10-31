import express from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { transaction } from "../db.js";
import { fail, uuid } from "../domain.js";

const licenseModule = z.enum([
  "base",
  "restaurant",
  "salon",
  "multi_location",
  "extra_users",
]);
const licenseTermMs = 365 * 86400000;

function paymentIntentId(session) {
  return typeof session.payment_intent === "string"
    ? session.payment_intent
    : session.payment_intent?.id;
}

function lineItemPriceId(item) {
  return typeof item.price === "string" ? item.price : item.price?.id;
}

async function canonicalCheckoutSession(stripe, sessionId) {
  const session = await stripe.checkout.sessions.retrieve(sessionId, {
    expand: ["line_items"],
  });
  if (!session || session.id !== sessionId)
    fail(409, "Stripe checkout session could not be verified");
  let lineItems = session.line_items?.data;
  if (!lineItems && stripe.checkout.sessions.listLineItems) {
    const result = await stripe.checkout.sessions.listLineItems(sessionId, {
      limit: 10,
    });
    lineItems = result.data;
  }
  if (!Array.isArray(lineItems))
    fail(503, "Stripe line items could not be verified");
  return { ...session, line_items: { data: lineItems } };
}

function verifyPaidCheckout(session, { userId, kind, module, currency }) {
  if (
    session.mode !== "payment" ||
    session.status !== "complete" ||
    session.payment_status !== "paid" ||
    session.metadata?.kind !== kind ||
    session.metadata?.user_id !== userId ||
    (module && session.metadata?.module !== module) ||
    session.currency?.toUpperCase() !== currency ||
    !Number.isSafeInteger(session.amount_total) ||
    session.amount_total <= 0
  )
    fail(
      409,
      "Stripe checkout payment does not match the expected transaction",
    );
}

function verifySinglePriceItem(session, expectedPriceId) {
  const items = session.line_items.data;
  if (
    items.length !== 1 ||
    lineItemPriceId(items[0]) !== expectedPriceId ||
    items[0].quantity !== 1 ||
    items[0].amount_total !== session.amount_total
  )
    fail(409, "Stripe checkout price does not match the configured price");
}

export function registerStripeWebhook(
  app,
  { db, stripe, asyncRoute, releaseOrder },
) {
  app.post(
    "/api/stripe/webhook",
    express.raw({ type: "application/json", limit: "1mb" }),
    asyncRoute(async (req, res) => {
      if (!stripe || !process.env.STRIPE_WEBHOOK_SECRET)
        fail(503, "Stripe is not configured");
      let event;
      try {
        event = stripe.webhooks.constructEvent(
          req.body,
          req.headers["stripe-signature"],
          process.env.STRIPE_WEBHOOK_SECRET,
        );
      } catch {
        fail(400, "Invalid webhook signature");
      }

      const sessionEventTypes = [
        "checkout.session.completed",
        "checkout.session.async_payment_succeeded",
        "checkout.session.expired",
        "checkout.session.async_payment_failed",
      ];
      const isSessionEvent = sessionEventTypes.includes(event.type);
      const eventSession = isSessionEvent ? event.data.object : null;
      const completed =
        eventSession &&
        [
          "checkout.session.completed",
          "checkout.session.async_payment_succeeded",
        ].includes(event.type) &&
        eventSession.payment_status === "paid";
      const session = completed
        ? await canonicalCheckoutSession(stripe, eventSession.id)
        : eventSession;

      await transaction(db, async (c) => {
        const inserted = await c.query(
          "INSERT INTO webhook_events(id) VALUES($1) ON CONFLICT DO NOTHING RETURNING id",
          [event.id],
        );
        if (!inserted.rowCount) return;
        if (!session) return;

        if (completed && session.metadata?.kind === "license") {
          const userId = uuid.parse(session.metadata.user_id);
          const module = licenseModule.parse(session.metadata.module);
          const { rows: checkoutRows } = await c.query(
            "SELECT * FROM billing_checkout_sessions WHERE session_id=$1 FOR UPDATE",
            [session.id],
          );
          const checkout = checkoutRows[0];
          const { rows: users } = await c.query(
            "SELECT * FROM users WHERE id=$1 FOR UPDATE",
            [userId],
          );
          const user = users[0];
          if (!user) fail(404, "Business for Stripe checkout was not found");
          const expectedPriceId =
            checkout?.price_id ||
            process.env[`STRIPE_${module.toUpperCase()}_${user.currency}`];
          if (!expectedPriceId)
            fail(
              409,
              "Stripe checkout is not associated with a configured price",
            );
          if (
            (checkout &&
              (checkout.user_id !== userId ||
                checkout.module !== module ||
                checkout.currency !== user.currency ||
                session.client_reference_id !== userId)) ||
            (!checkout &&
              session.client_reference_id &&
              session.client_reference_id !== userId) ||
            session.currency?.toUpperCase() !== user.currency
          )
            fail(409, "Stripe checkout identity or currency mismatch");
          verifyPaidCheckout(session, {
            userId,
            kind: "license",
            module,
            currency: user.currency,
          });
          verifySinglePriceItem(session, expectedPriceId);
          const paymentId = paymentIntentId(session);
          if (!paymentId) fail(409, "Stripe payment intent is missing");
          const prior = await c.query(
            "SELECT user_id,module FROM license_payments WHERE stripe_payment_id=$1",
            [paymentId],
          );
          if (prior.rows[0]) {
            if (
              prior.rows[0].user_id !== userId ||
              prior.rows[0].module !== module
            )
              fail(
                409,
                "Stripe payment was already applied to another license",
              );
            await c.query(
              "UPDATE billing_checkout_sessions SET status='paid',payment_intent=$1 WHERE session_id=$2",
              [paymentId, session.id],
            );
            return;
          }
          const license =
            module === "base"
              ? { expires_at: user.license_expiry }
              : (
                  await c.query(
                    "SELECT expires_at FROM module_licenses WHERE user_id=$1 AND module=$2 FOR UPDATE",
                    [userId, module],
                  )
                ).rows[0];
          const currentExpiry = new Date(license?.expires_at || 0).getTime();
          const expiry = new Date(
            Math.max(
              Date.now(),
              Number.isFinite(currentExpiry) ? currentExpiry : 0,
            ) + licenseTermMs,
          );
          await c.query(
            "INSERT INTO license_payments(id,user_id,stripe_payment_id,amount,module,expires_at) VALUES($1,$2,$3,$4,$5,$6)",
            [
              randomUUID(),
              userId,
              paymentId,
              session.amount_total,
              module,
              expiry,
            ],
          );
          if (module === "base")
            await c.query(
              "UPDATE users SET license_expiry=$1,status=CASE WHEN status IN ('approved','active') THEN 'active' ELSE status END WHERE id=$2",
              [expiry, userId],
            );
          else {
            await c.query(
              "INSERT INTO module_licenses(user_id,module,expires_at) VALUES($1,$2,$3) ON CONFLICT(user_id,module) DO UPDATE SET expires_at=excluded.expires_at",
              [userId, module, expiry],
            );
            await c.query(
              "UPDATE users SET module_keys=ARRAY(SELECT DISTINCT unnest(module_keys || ARRAY[$1]::text[])) WHERE id=$2",
              [module, userId],
            );
          }

          if (checkout)
            await c.query(
              "UPDATE billing_checkout_sessions SET status='paid',payment_intent=$1 WHERE session_id=$2",
              [paymentId, session.id],
            );
          return;
        }

        if (completed && session.metadata?.kind === "sale") {
          const orderId = uuid.parse(session.metadata.order_id);
          const userId = uuid.parse(session.metadata.user_id);
          const { rows } = await c.query(
            "SELECT * FROM orders WHERE id=$1 AND user_id=$2 FOR UPDATE",
            [orderId, userId],
          );
          const order = rows[0];
          if (!order) fail(404, "Order for Stripe checkout was not found");
          verifyPaidCheckout(session, {
            userId,
            kind: "sale",
            currency: (
              await c.query("SELECT currency FROM users WHERE id=$1", [userId])
            ).rows[0]?.currency,
          });
          if (
            order.checkout_session_id !== session.id ||
            session.amount_total !== order.total
          )
            fail(409, "Stripe checkout does not match the saved order");
          const paymentId = paymentIntentId(session);
          if (!paymentId) fail(409, "Stripe payment intent is missing");
          if (order.status === "paid") {
            if (order.stripe_payment_id === paymentId) return;
            fail(409, "Order was already paid by a different Stripe payment");
          }
          if (order.status !== "pending")
            fail(409, "Order is no longer pending payment");
          const prior = await c.query(
            "SELECT id FROM orders WHERE stripe_payment_id=$1 AND id<>$2",
            [paymentId, orderId],
          );
          if (prior.rowCount)
            fail(409, "Stripe payment was already applied to another order");
          await c.query(
            "UPDATE orders SET status='paid',stripe_payment_id=$1 WHERE id=$2 AND user_id=$3 AND status='pending'",
            [paymentId, orderId, userId],
          );
          return;
        }

        if (
          [
            "checkout.session.expired",
            "checkout.session.async_payment_failed",
          ].includes(event.type) &&
          session.metadata?.kind === "sale"
        ) {
          const orderId = uuid.parse(session.metadata.order_id);
          const userId = uuid.parse(session.metadata.user_id);
          const { rows } = await c.query(
            "SELECT checkout_session_id FROM orders WHERE id=$1 AND user_id=$2 FOR UPDATE",
            [orderId, userId],
          );
          if (!rows[0]) fail(404, "Order for Stripe checkout was not found");
          if (rows[0].checkout_session_id !== session.id)
            fail(409, "Stripe checkout session does not match the saved order");
          await releaseOrder(c, orderId, userId);
        }
        if (
          [
            "checkout.session.expired",
            "checkout.session.async_payment_failed",
          ].includes(event.type) &&
          session.metadata?.kind === "license"
        )
          await c.query(
            "UPDATE billing_checkout_sessions SET status='expired' WHERE session_id=$1 AND status='open'",
            [session.id],
          );
      });
      res.json({ received: true });
    }),
  );
}

export function registerStripeBillingRoutes(
  app,
  { db, stripe, url, account, asyncRoute },
) {
  app.post(
    "/api/billing/checkout",
    account,
    asyncRoute(async (req, res) => {
      if (!stripe) fail(503, "Annual license activation and renewal are not available in the app yet. Please contact your administrator for assistance.");
      const module = licenseModule.parse(req.body.module);
      if (module !== "base" && process.env.ENABLE_MODULE_BILLING !== "true")
        fail(
          409,
          "Module billing is disabled until specialized workflows are delivered",
        );
      const priceId =
        process.env[`STRIPE_${module.toUpperCase()}_${req.user.currency}`];
      if (!priceId) fail(503, "Price has not been configured");

      const checkoutUrl = await transaction(db, async (c) => {
        const { rows: users } = await c.query(
          "SELECT id,email,currency FROM users WHERE id=$1 FOR UPDATE",
          [req.user.id],
        );
        const user = users[0];
        if (!user) fail(404, "Business account not found");
        if (user.currency !== req.user.currency)
          fail(409, "Business currency changed; refresh and try again");

        const { rows: openSessions } = await c.query(
          "SELECT * FROM billing_checkout_sessions WHERE user_id=$1 AND module=$2 AND status='open' FOR UPDATE",
          [user.id, module],
        );
        const current = openSessions[0];
        if (current) {
          const existing = await stripe.checkout.sessions.retrieve(
            current.session_id,
          );
          if (
            existing.metadata?.user_id !== user.id ||
            existing.metadata?.module !== module ||
            existing.metadata?.kind !== "license" ||
            existing.client_reference_id !== user.id
          )
            fail(409, "Existing Stripe checkout session identity mismatch");
          if (existing.status === "open" && existing.url) return existing.url;
          if (existing.status === "complete")
            fail(
              409,
              "A payment for this license is being confirmed; wait before starting another checkout",
            );
          await c.query(
            "UPDATE billing_checkout_sessions SET status='expired' WHERE session_id=$1 AND status='open'",
            [current.session_id],
          );
        }

        const session = await stripe.checkout.sessions.create({
          mode: "payment",
          customer_email: user.email,
          client_reference_id: user.id,
          line_items: [{ price: priceId, quantity: 1 }],
          metadata: { kind: "license", user_id: user.id, module },
          success_url: `${url}/?billing=success`,
          cancel_url: `${url}/?billing=cancelled`,
        });
        if (!session.id || !session.url)
          fail(503, "Stripe did not return a valid Checkout session");
        const sessionUrl = new URL(session.url);
        if (
          sessionUrl.protocol !== "https:" ||
          sessionUrl.hostname !== "checkout.stripe.com"
        )
          fail(503, "Stripe returned an invalid Checkout URL");
        await c.query(
          "INSERT INTO billing_checkout_sessions(session_id,user_id,module,currency,price_id) VALUES($1,$2,$3,$4,$5)",
          [session.id, user.id, module, user.currency, priceId],
        );
        return session.url;
      });
      res.json({ url: checkoutUrl });
    }),
  );
}
