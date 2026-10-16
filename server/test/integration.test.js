import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import request from "supertest";
import { readFile } from "node:fs/promises";
import { randomUUID, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import Stripe from "stripe";
import { createApp } from "../src/app.js";
import { embeddedPool } from "../src/embedded.js";
let pg, db, app, owner, other, administrator;
const id1 = randomUUID(),
  id2 = randomUUID(),
  adminId = randomUUID(),
  password = "Secure-passphrase-2026",
  origin = "http://localhost:5173";
function mutation(agent, path, body, method = "post") {
  return agent[method](path).set("Origin", origin).send(body);
}
async function ensureProductCategory(agent, name) {
  const categories = await agent.get("/api/product-categories");
  if (!categories.body.includes(name))
    assert.equal(
      (await mutation(agent, "/api/product-categories", { name })).status,
      201,
    );
}

before(async () => {
  process.env.JWT_SECRET = randomBytes(48).toString("hex");
  process.env.ADMIN_JWT_SECRET = randomBytes(48).toString("hex");
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_testing";
  process.env.APP_URL = origin;
  process.env.ADMIN_EMAIL = "admin@test.example";
  process.env.NODE_ENV = "test";
  pg = new PGlite();
  db = embeddedPool(pg);
  await pg.exec(
    await readFile(new URL("../schema.sql", import.meta.url), "utf8"),
  );
  const ph = await bcrypt.hash(password, 12);
  for (const [id, email] of [
    [id1, "owner@one.example"],
    [id2, "owner@two.example"],
  ])
    await db.query(
      "INSERT INTO users(id,email,password_hash,business_name,currency,status,license_expiry) VALUES($1,$2,$3,'Test store','LKR','active',$4)",
      [id, email, ph, new Date(Date.now() + 365 * 86400000)],
    );
  await db.query(
    "INSERT INTO admin_users(id,email,password_hash) VALUES($1,$2,$3)",
    [adminId, "admin@test.example", ph],
  );
  app = createApp(db, { stripe: new Stripe("sk_test_not_real") });
  owner = request.agent(app);
  other = request.agent(app);
  administrator = request.agent(app);
  assert.equal(
    (
      await mutation(owner, "/api/auth/login", {
        email: "owner@one.example",
        password,
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await mutation(other, "/api/auth/login", {
        email: "owner@two.example",
        password,
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await mutation(administrator, "/api/admin/login", {
        email: "admin@test.example",
        password,
      })
    ).status,
    200,
  );
});
after(async () => {
  await pg.close();
});
test("Modular schema seeds registry and backfills existing accounts idempotently", async () => {
  const usersBefore = await db.query("SELECT count(*) FROM users");
  const schema = await readFile(
    new URL("../schema.sql", import.meta.url),
    "utf8",
  );
  await pg.exec(schema);
  assert.equal(
    (await db.query("SELECT count(*) FROM users")).rows[0].count,
    usersBefore.rows[0].count,
  );
  assert.equal(
    (
      await db.query(
        "SELECT category_key FROM business_category_assignments WHERE user_id=$1",
        [id1],
      )
    ).rows[0].category_key,
    "retail",
  );
  assert.equal(
    (
      await db.query(
        "SELECT enabled FROM business_modules WHERE user_id=$1 AND module_key='retail'",
        [id1],
      )
    ).rows[0].enabled,
    true,
  );
  assert.equal(
    (
      await db.query(
        "SELECT published FROM module_definitions WHERE module_key='restaurant'",
      )
    ).rows[0].published,
    true,
  );
  assert.equal(
    (
      await db.query("SELECT count(*) FROM business_modules WHERE user_id=$1", [
        id1,
      ])
    ).rows[0].count,
    1,
  );
});
test("Public industry options include hotel and restaurant recommendations", async () => {
  const options = await request(app).get("/api/industry-options");
  assert.equal(options.status, 200);
  assert.deepEqual(
    options.body.categories.map((category) => category.category_key).sort(),
    [
      "apparel",
      "fitness",
      "grocery",
      "hotel",
      "other",
      "pharmacy",
      "repair",
      "restaurant",
      "retail",
      "salon",
      "travel",
      "wholesale",
    ].sort(),
  );
  for (const [moduleKey, categoryKey] of [
    ["grocery_tools", "grocery"],
    ["hotel", "hotel"],
    ["travel", "travel"],
    ["pharmacy", "pharmacy"],
    ["repair", "repair"],
    ["fitness", "fitness"],
    ["salon", "salon"],
    ["restaurant", "restaurant"],
  ]) {
    assert.ok(
      options.body.recommendations.some(
        (module) =>
          module.module_key === moduleKey &&
          module.recommended_for.includes(categoryKey),
      ),
      `${moduleKey} should be recommended for ${categoryKey}`,
    );
  }
  assert.ok(
    options.body.categories.some(
      (category) => category.category_key === "hotel",
    ),
  );
  assert.ok(
    options.body.recommendations.some(
      (module) =>
        module.module_key === "hotel" &&
        module.recommended_for.includes("hotel") &&
        module.published === true,
    ),
  );
  assert.ok(
    options.body.recommendations.some(
      (module) =>
        module.module_key === "restaurant" &&
        module.recommended_for.includes("restaurant") &&
        module.published === true,
    ),
  );
  assert.equal(
    options.body.recommendations.some(
      (module) =>
        module.module_key === "multi_location" &&
        module.recommended_for.some((category) =>
          ["hotel", "travel"].includes(category),
        ),
    ),
    false,
  );
});
test("Registration defaults legacy clients to retail and validates selected requests", async () => {
  assert.equal(
    (
      await mutation(request(app), "/api/auth/register", {
        email: "mismatch@shop.example",
        business_name: "Mismatched request",
        currency: "LKR",
        category_keys: ["hotel"],
        requested_module_keys: ["grocery_tools"],
        terms: true,
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await db.query("SELECT id FROM users WHERE email=$1", [
        "mismatch@shop.example",
      ])
    ).rowCount,
    0,
  );
  assert.equal(
    (
      await mutation(request(app), "/api/auth/register", {
        email: "legacy@shop.example",
        business_name: "Legacy signup",
        currency: "LKR",
        terms: true,
      })
    ).status,
    202,
  );
  const legacyUser = (
    await db.query("SELECT id FROM users WHERE email=$1", [
      "legacy@shop.example",
    ])
  ).rows[0];
  assert.equal(
    (
      await db.query(
        "SELECT category_key FROM business_category_assignments WHERE user_id=$1",
        [legacyUser.id],
      )
    ).rows[0].category_key,
    "retail",
  );
  await db.query("DELETE FROM users WHERE id=$1", [legacyUser.id]);
});
test("Registration submits category-specific feature requests", async () => {
  const registration = await mutation(request(app), "/api/auth/register", {
    email: "pharmacy@shop.example",
    business_name: "Community Pharmacy",
    currency: "LKR",
    category_keys: ["pharmacy"],
    requested_module_keys: ["pharmacy"],
    terms: true,
  });
  assert.equal(registration.status, 202);
  const user = (
    await db.query("SELECT id FROM users WHERE email=$1", [
      "pharmacy@shop.example",
    ])
  ).rows[0];
  assert.equal(
    (
      await db.query(
        "SELECT category_key FROM business_category_assignments WHERE user_id=$1",
        [user.id],
      )
    ).rows[0].category_key,
    "pharmacy",
  );
  assert.deepEqual(
    (
      await db.query(
        "SELECT module_key,status FROM feature_requests WHERE user_id=$1",
        [user.id],
      )
    ).rows.map((feature) => [feature.module_key, feature.status]),
    [["pharmacy", "pending"]],
  );
  await db.query("DELETE FROM users WHERE id=$1", [user.id]);
});
test("Anonymous users cannot access POS or admin; business token cannot enter admin", async () => {
  assert.equal((await request(app).get("/api/products")).status, 401);
  assert.equal((await request(app).get("/api/admin/businesses")).status, 401);
  assert.equal((await owner.get("/api/admin/businesses")).status, 401);
  assert.equal((await administrator.get("/api/products")).status, 401);
});
test("Feature registry preserves legacy retail access and denies disabled modules", async () => {
  const registry = await owner.get("/api/features");
  assert.equal(registry.status, 200);
  assert.ok(
    registry.body.availableCategories.some(
      (category) => category.category_key === "hotel",
    ),
  );
  assert.ok(
    registry.body.availableCategories.some(
      (category) => category.category_key === "restaurant",
    ),
  );
  assert.deepEqual(
    registry.body.categories.map((category) => category.category_key),
    ["retail"],
  );
  assert.equal(
    registry.body.modules.find((module) => module.module_key === "retail")
      .enabled,
    true,
  );
  assert.equal((await owner.get("/api/products")).status, 200);
  await db.query(
    "UPDATE business_modules SET enabled=false WHERE user_id=$1 AND module_key='retail'",
    [id1],
  );
  try {
    assert.equal((await owner.get("/api/products")).status, 403);
    assert.equal(
      (await owner.get("/api/features")).body.modules.find(
        (m) => m.module_key === "retail",
      ).enabled,
      false,
    );
  } finally {
    await db.query(
      "UPDATE business_modules SET enabled=true WHERE user_id=$1 AND module_key='retail'",
      [id1],
    );
  }
});
test("Owners manage only their categories and retain at least one assignment", async () => {
  try {
    const updated = await mutation(
      owner,
      "/api/account/categories",
      { categories: ["grocery", "restaurant"] },
      "put",
    );
    assert.equal(updated.status, 200);
    assert.deepEqual(
      updated.body.categories.map((category) => category.category_key),
      ["grocery", "restaurant"],
    );
    assert.equal(
      (await other.get("/api/features")).body.categories[0].category_key,
      "retail",
    );
    assert.equal(
      (
        await mutation(
          owner,
          "/api/account/categories",
          { categories: [] },
          "put",
        )
      ).status,
      400,
    );
  } finally {
    await mutation(
      owner,
      "/api/account/categories",
      { categories: ["retail"] },
      "put",
    );
  }
});
test("Owners request category features instead of activating modules", async () => {
  assert.equal(
    (
      await mutation(
        owner,
        "/api/features/restaurant",
        { enabled: true },
        "put",
      )
    ).status,
    403,
  );
  assert.equal(
    (await mutation(owner, "/api/features/retail", { enabled: false }, "put"))
      .status,
    403,
  );
  await mutation(
    owner,
    "/api/account/categories",
    { categories: ["grocery"] },
    "put",
  );
  try {
    const created = await mutation(owner, "/api/feature-requests", {
      category_key: "grocery",
      module_key: "grocery_tools",
      description: "Need expiry tracking and weighing scales.",
    });
    assert.equal(created.status, 201);
    const requests = await owner.get("/api/feature-requests");
    assert.equal(requests.status, 200);
    assert.equal(requests.body[0].module_key, "grocery_tools");
    assert.equal(requests.body[0].status, "pending");
    assert.equal((await other.get("/api/feature-requests")).body.length, 0);
    assert.equal((await owner.get("/api/admin/feature-requests")).status, 401);
    const adminQueue = await administrator.get("/api/admin/feature-requests");
    assert.equal(adminQueue.status, 200);
    const queued = adminQueue.body.find(
      (entry) => entry.id === created.body.id,
    );
    assert.equal(queued.email, "owner@one.example");
    assert.equal(
      (
        await mutation(
          administrator,
          `/api/admin/feature-requests/${created.body.id}`,
          { status: "reviewing", admin_note: "Reviewing operational scope." },
          "put",
        )
      ).status,
      200,
    );
    assert.equal(
      (await owner.get("/api/feature-requests")).body[0].status,
      "reviewing",
    );
    const duplicate = await mutation(owner, "/api/feature-requests", {
      category_key: "grocery",
      module_key: "grocery_tools",
    });
    assert.equal(duplicate.body.id, created.body.id);
    assert.equal((await owner.get("/api/feature-requests")).body.length, 1);
    assert.equal(
      (
        await mutation(
          owner,
          `/api/admin/feature-requests/${created.body.id}`,
          {},
          "delete",
        )
      ).status,
      401,
    );
    assert.equal(
      (
        await mutation(
          administrator,
          `/api/admin/feature-requests/${created.body.id}`,
          {},
          "delete",
        )
      ).status,
      200,
    );
    assert.equal((await owner.get("/api/feature-requests")).body.length, 0);
    assert.equal(
      (
        await db.query(
          "SELECT action FROM audit_log WHERE target_id=$1 AND action='delete_feature_request'",
          [created.body.id],
        )
      ).rowCount,
      1,
    );
  } finally {
    await mutation(
      owner,
      "/api/account/categories",
      { categories: ["retail"] },
      "put",
    );
  }
});
test("Approved hotel request grants hotel management with isolated reservations", async () => {
  await mutation(
    owner,
    "/api/account/categories",
    { categories: ["hotel", "restaurant", "salon"] },
    "put",
  );
  let hotelRequestId;
  let restaurantRequestId;
  let roomId;
  try {
    const restaurantRequest = await mutation(owner, "/api/feature-requests", {
      category_key: "salon",
      module_key: "salon",
    });
    restaurantRequestId = restaurantRequest.body.id;
    assert.equal(
      (
        await mutation(
          administrator,
          `/api/admin/feature-requests/${restaurantRequestId}`,
          { status: "approved" },
          "put",
        )
      ).status,
      409,
    );
    await db.query("DELETE FROM feature_requests WHERE id=$1", [
      restaurantRequestId,
    ]);

    const request = await mutation(owner, "/api/feature-requests", {
      category_key: "hotel",
      module_key: "hotel",
      description: "Need room and guest management.",
    });
    hotelRequestId = request.body.id;
    assert.equal((await owner.get("/api/hotel/rooms")).status, 403);
    assert.equal(
      (
        await mutation(
          administrator,
          `/api/admin/feature-requests/${hotelRequestId}`,
          { status: "approved", admin_note: "Hotel module access granted." },
          "put",
        )
      ).status,
      200,
    );
    const features = await owner.get("/api/features");
    assert.equal(
      features.body.modules.find((module) => module.module_key === "hotel")
        .enabled,
      true,
    );
    assert.equal((await other.get("/api/hotel/rooms")).status, 403);

    const room = await mutation(owner, "/api/hotel/rooms", {
      room_number: "H-101",
      room_type: "Double",
      capacity: 2,
      nightly_rate: 10000,
    });
    assert.equal(room.status, 201);
    roomId = room.body.id;
    assert.equal((await owner.get("/api/hotel/rooms")).body.length, 1);
    assert.equal(
      (
        await mutation(
          owner,
          `/api/hotel/rooms/${roomId}`,
          {
            room_number: "H-101",
            room_type: "Deluxe",
            capacity: 2,
            nightly_rate: 12000,
            status: "ready",
          },
          "put",
        )
      ).body.room_type,
      "Deluxe",
    );
    assert.equal(
      (
        await mutation(
          other,
          `/api/hotel/rooms/${roomId}`,
          {
            room_number: "H-101",
            room_type: "Wrong tenant",
            capacity: 2,
            nightly_rate: 12000,
            status: "ready",
          },
          "put",
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await mutation(owner, "/api/hotel/rooms", {
          room_number: "H-101",
          room_type: "Double",
          capacity: 2,
          nightly_rate: 10000,
        })
      ).status,
      409,
    );
    const stay = await mutation(owner, "/api/hotel/reservations", {
      room_id: roomId,
      guest_name: "Taylor Guest",
      guest_phone: "+94112223344",
      check_in: "2027-04-10",
      check_out: "2027-04-12",
      deposit_amount: 5000,
    });
    assert.equal(stay.status, 201);
    assert.equal(stay.body.total_amount, 24000);
    assert.equal(
      (
        await mutation(
          owner,
          `/api/hotel/rooms/${roomId}`,
          {
            room_number: "H-101",
            room_type: "Deluxe",
            capacity: 2,
            nightly_rate: 12000,
            status: "maintenance",
          },
          "put",
        )
      ).status,
      409,
    );
    assert.equal(
      (
        await mutation(owner, "/api/hotel/reservations", {
          room_id: roomId,
          guest_name: "Second Guest",
          guest_phone: "+94112223345",
          check_in: "2027-04-11",
          check_out: "2027-04-13",
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await mutation(
          owner,
          `/api/hotel/reservations/${stay.body.id}/status`,
          { status: "checked_in" },
          "put",
        )
      ).status,
      200,
    );
    assert.equal(
      (
        await mutation(
          owner,
          `/api/hotel/reservations/${stay.body.id}/status`,
          { status: "checked_out" },
          "put",
        )
      ).status,
      200,
    );
    assert.equal((await other.get("/api/hotel/reservations")).status, 403);
  } finally {
    await db.query("DELETE FROM hotel_reservations WHERE user_id=$1", [id1]);
    await db.query("DELETE FROM hotel_rooms WHERE user_id=$1", [id1]);
    await db.query(
      "DELETE FROM business_modules WHERE user_id=$1 AND module_key='hotel'",
      [id1],
    );
    await db.query("DELETE FROM feature_requests WHERE user_id=$1", [id1]);
    await mutation(
      owner,
      "/api/account/categories",
      { categories: ["retail"] },
      "put",
    );
  }
});
test("Approved restaurant module creates shared POS kitchen tickets per table", async () => {
  await db.query(
    "UPDATE module_definitions SET published=true WHERE module_key='restaurant'",
  );
  await mutation(
    owner,
    "/api/account/categories",
    { categories: ["restaurant"] },
    "put",
  );
  let tableId;
  let productId;
  let orderId;
  try {
    const featureRequest = await mutation(owner, "/api/feature-requests", {
      category_key: "restaurant",
      module_key: "restaurant",
    });
    assert.equal(featureRequest.status, 201);
    assert.equal(
      (
        await mutation(
          administrator,
          `/api/admin/feature-requests/${featureRequest.body.id}`,
          { status: "approved" },
          "put",
        )
      ).status,
      200,
    );
    assert.equal(
      (
        await owner
          .post("/api/restaurant/tables")
          .set("Origin", origin)
          .send({ label: "Table 1", seats: 4 })
      ).status,
      201,
    );
    const table = (await owner.get("/api/restaurant/tables")).body[0];
    tableId = table.id;
    assert.equal((await other.get("/api/restaurant/tables")).status, 403);
    await ensureProductCategory(owner, "Menu");
    const product = await mutation(owner, "/api/products", {
      name: "Kitchen test meal",
      category: "Menu",
      price: 2500,
      stock: 10,
    });
    productId = product.body.id;
    const sale = await mutation(owner, "/api/orders", {
      client_id: randomUUID(),
      table_id: tableId,
      items: [{ id: productId, quantity: 2 }],
      payment_method: "cash",
      cash_received: 5000,
    });
    assert.equal(sale.status, 201);
    orderId = sale.body.id;
    assert.equal(sale.body.table_id, tableId);
    assert.equal(
      (
        await db.query("SELECT status FROM restaurant_tables WHERE id=$1", [
          tableId,
        ])
      ).rows[0].status,
      "occupied",
    );
    const ticket = (await owner.get("/api/restaurant/kitchen-tickets")).body[0];
    assert.equal(ticket.order_id, orderId);
    assert.equal(ticket.status, "queued");
    assert.equal(
      (
        await mutation(other, "/api/orders", {
          client_id: randomUUID(),
          table_id: tableId,
          items: [{ id: productId, quantity: 1 }],
          payment_method: "cash",
          cash_received: 2500,
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await mutation(
          owner,
          `/api/restaurant/kitchen-tickets/${ticket.id}/status`,
          { status: "ready" },
          "put",
        )
      ).status,
      409,
    );
    for (const status of ["preparing", "ready", "served"])
      assert.equal(
        (
          await mutation(
            owner,
            `/api/restaurant/kitchen-tickets/${ticket.id}/status`,
            { status },
            "put",
          )
        ).status,
        200,
      );
    assert.equal(
      (
        await db.query("SELECT status FROM restaurant_tables WHERE id=$1", [
          tableId,
        ])
      ).rows[0].status,
      "available",
    );
  } finally {
    if (tableId)
      await db.query(
        "DELETE FROM restaurant_kitchen_tickets WHERE table_id=$1",
        [tableId],
      );
    if (orderId) await db.query("DELETE FROM orders WHERE id=$1", [orderId]);
    if (productId)
      await db.query("DELETE FROM products WHERE id=$1", [productId]);
    if (tableId)
      await db.query("DELETE FROM restaurant_tables WHERE id=$1", [tableId]);
    await db.query(
      "DELETE FROM feature_requests WHERE user_id=$1 AND module_key='restaurant'",
      [id1],
    );
    await db.query(
      "DELETE FROM business_modules WHERE user_id=$1 AND module_key='restaurant'",
      [id1],
    );
    await db.query(
      "UPDATE module_definitions SET published=false WHERE module_key='restaurant'",
    );
    await mutation(
      owner,
      "/api/account/categories",
      { categories: ["retail"] },
      "put",
    );
  }
});
test("Super Admin views business categories and enabled module assignments", async () => {
  const list = await administrator.get("/api/admin/businesses");
  assert.equal(list.status, 200);
  const business = list.body.find((entry) => entry.id === id1);
  assert.deepEqual(business.category_keys, ["retail"]);
  assert.deepEqual(business.enabled_module_keys, ["retail"]);
  const workspace = await administrator.get(
    `/api/admin/businesses/${id1}/workspace`,
  );
  assert.deepEqual(workspace.body.business.category_keys, ["retail"]);
  assert.deepEqual(workspace.body.business.enabled_module_keys, ["retail"]);
});
test("Super admin manages businesses and can permanently delete their records", async () => {
  const businessId = randomUUID();
  await db.query(
    "INSERT INTO users(id,email,password_hash,business_name,currency,status,license_expiry) VALUES($1,$2,$3,$4,'LKR','active',$5)",
    [
      businessId,
      "manage@shop.example",
      await bcrypt.hash(password, 12),
      "Managed shop",
      new Date(Date.now() + 365 * 86400000),
    ],
  );
  const path = `/api/admin/businesses/${businessId}`;
  const initial = await administrator.get(path + "/workspace");
  assert.equal(initial.status, 200);
  assert.equal(initial.body.business.email, "manage@shop.example");
  assert.deepEqual(initial.body.products, []);
  assert.equal(
    (
      await mutation(
        administrator,
        path,
        {
          email: "managed@shop.example",
          business_name: "Managed shop updated",
          currency: "USD",
        },
        "put",
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await mutation(
        administrator,
        path,
        {
          email: "owner@two.example",
          business_name: "Managed shop",
          currency: "USD",
        },
        "put",
      )
    ).status,
    409,
  );
  const product = await mutation(administrator, path + "/products", {
    name: "Admin-added tea",
    category: "Pantry",
    price: 12345,
    stock: 8,
    enabled: true,
    image: null,
  });
  assert.equal(product.status, 201);
  const promo = await mutation(administrator, path + "/promotions", {
    name: "Admin discount",
    type: "percent",
    value: 15,
    active: true,
  });
  assert.equal(promo.status, 201);
  assert.equal(
    (
      await mutation(
        administrator,
        `/api/admin/businesses/${id2}/products/${product.body.id}`,
        { ...product.body, name: "Wrong tenant" },
        "put",
      )
    ).status,
    404,
  );
  assert.equal(
    (
      await mutation(administrator, path + "/action", {
        action: "suspend",
      })
    ).status,
    200,
  );
  assert.equal(
    (await db.query("SELECT status FROM users WHERE id=$1", [businessId]))
      .rows[0].status,
    "revoked",
  );
  assert.equal(
    (
      await mutation(administrator, path + "/action", {
        action: "reactivate",
      })
    ).status,
    200,
  );
  const workspace = await administrator.get(path + "/workspace");
  assert.equal(workspace.body.business.email, "managed@shop.example");
  assert.equal(workspace.body.products.length, 1);
  assert.equal(workspace.body.promotions.length, 1);
  const orderId = randomUUID(),
    roomId = randomUUID(),
    tableId = randomUUID();
  await db.query(
    "INSERT INTO orders(id,user_id,client_id,items_json,subtotal,discount_amount,total,payment_method,status) VALUES($1,$2,$3,'[]',0,0,0,'cash','paid')",
    [orderId, businessId, randomUUID()],
  );
  await db.query(
    "INSERT INTO hotel_rooms(id,user_id,room_number,room_type,capacity,nightly_rate) VALUES($1,$2,'A-1','Standard',1,1000)",
    [roomId, businessId],
  );
  await db.query(
    "INSERT INTO hotel_reservations(id,user_id,room_id,guest_name,guest_phone,check_in,check_out,total_amount) VALUES($1,$2,$3,'Test guest','555-0100','2030-01-01','2030-01-02',1000)",
    [randomUUID(), businessId, roomId],
  );
  await db.query(
    "INSERT INTO restaurant_tables(id,user_id,label,seats) VALUES($1,$2,'Table 1',2)",
    [tableId, businessId],
  );
  await db.query("UPDATE orders SET table_id=$1 WHERE id=$2", [
    tableId,
    orderId,
  ]);
  await db.query(
    "INSERT INTO restaurant_kitchen_tickets(id,user_id,order_id,table_id) VALUES($1,$2,$3,$4)",
    [randomUUID(), businessId, orderId, tableId],
  );
  await db.query(
    "INSERT INTO sessions(id,subject_id,kind,expires_at) VALUES($1,$2,'business',$3)",
    [randomUUID(), businessId, new Date(Date.now() + 86400000)],
  );
  await db.query(
    "INSERT INTO mail_outbox(id,recipient,subject,html) VALUES($1,$2,'Queued test','<p>test</p>')",
    [randomUUID(), "managed@shop.example"],
  );
  const currencyChange = await mutation(
    administrator,
    path,
    {
      email: "managed@shop.example",
      business_name: "Managed shop updated",
      currency: "LKR",
    },
    "put",
  );
  assert.equal(currencyChange.status, 409);
  assert.equal(
    (await administrator.get(path + "/workspace")).body.has_financial_history,
    true,
  );
  await db.query(
    "INSERT INTO license_payments(id,user_id,stripe_payment_id,amount,module,expires_at) VALUES($1,$2,$3,1000,'base',$4)",
    [randomUUID(), businessId, "payment_for_delete_test", new Date()],
  );
  assert.equal(
    (
      await mutation(
        administrator,
        path,
        { confirm_business_name: "Wrong business name" },
        "delete",
      )
    ).status,
    400,
  );
  await db.query(
    "INSERT INTO orders(id,user_id,client_id,items_json,subtotal,discount_amount,total,payment_method,status) VALUES($1,$2,$3,'[]',0,0,0,'card','pending')",
    [randomUUID(), businessId, randomUUID()],
  );
  assert.equal(
    (
      await mutation(
        administrator,
        path,
        { confirm_business_name: "Managed shop updated" },
        "delete",
      )
    ).status,
    409,
  );
  await db.query("DELETE FROM orders WHERE user_id=$1 AND status='pending'", [
    businessId,
  ]);
  assert.equal(
    (
      await mutation(
        administrator,
        path,
        { confirm_business_name: "Managed shop updated" },
        "delete",
      )
    ).status,
    200,
  );
  assert.equal(
    (await db.query("SELECT id FROM users WHERE id=$1", [businessId])).rowCount,
    0,
  );
  for (const table of [
    "products",
    "promotions",
    "orders",
    "license_payments",
    "hotel_rooms",
    "hotel_reservations",
    "restaurant_tables",
    "restaurant_kitchen_tickets",
    "sessions",
  ])
    assert.equal(
      (
        await db.query(
          `SELECT id FROM ${table} WHERE ${
            table === "sessions" ? "subject_id" : "user_id"
          }=$1`,
          [businessId],
        )
      ).rowCount,
      0,
    );
  assert.equal(
    (
      await db.query(
        "SELECT id FROM mail_outbox WHERE recipient='managed@shop.example' AND sent_at IS NULL",
      )
    ).rowCount,
    0,
  );
  assert.equal(
    (
      await db.query(
        "SELECT action FROM audit_log WHERE target_id=$1 AND action='delete_business'",
        [businessId],
      )
    ).rowCount,
    1,
  );
});
test("Origin check rejects cross-site state changes", async () => {
  assert.equal(
    (
      await owner
        .post("/api/products")
        .set("Origin", "https://evil.example")
        .send({})
    ).status,
    403,
  );
});
test("Product ownership and parameterized SQL resist tenant escape and injection", async () => {
  await ensureProductCategory(owner, "Pantry");
  const p = await mutation(owner, "/api/products", {
    name: "Tea'); DROP TABLE users; --",
    category: "Pantry",
    price: 10000,
    stock: 10,
    enabled: true,
  });
  assert.equal(p.status, 201);
  assert.equal((await other.get("/api/products")).body.length, 0);
  assert.equal(
    (
      await mutation(
        other,
        "/api/products/" + p.body.id,
        { name: "Stolen", category: "Other", price: 1, stock: 10 },
        "put",
      )
    ).status,
    404,
  );
  assert.equal((await owner.get("/api/products")).body[0].name, p.body.name);
  assert.equal((await db.query("SELECT count(*) FROM users")).rows[0].count, 2);
});
test("Product categories can be managed and cannot be removed while assigned", async () => {
  assert.deepEqual((await other.get("/api/product-categories")).body, []);
  const created = await mutation(owner, "/api/product-categories", {
    name: "Seasonal",
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.name, "Seasonal");
  assert.equal(
    (
      await mutation(owner, "/api/product-categories", {
        name: "seasonal",
      })
    ).status,
    409,
  );
  assert.ok(
    (await owner.get("/api/product-categories")).body.includes("Seasonal"),
  );
  const product = await mutation(owner, "/api/products", {
    name: "Seasonal tea",
    category: "Seasonal",
    price: 100,
    stock: 2,
  });
  assert.equal(product.status, 201);
  assert.equal(
    (await mutation(owner, "/api/product-categories/Seasonal", {}, "delete"))
      .status,
    409,
  );
  const moved = await mutation(owner, "/api/product-categories", {
    name: "Clearance",
  });
  assert.equal(moved.status, 201);
  assert.equal(
    (
      await mutation(
        owner,
        `/api/products/${product.body.id}`,
        { ...product.body, category: moved.body.name },
        "put",
      )
    ).status,
    200,
  );
  assert.equal(
    (await mutation(owner, "/api/product-categories/Seasonal", {}, "delete"))
      .status,
    200,
  );
  assert.equal(
    (await mutation(other, "/api/product-categories/Clearance", {}, "delete"))
      .status,
    404,
  );
  await db.query("DELETE FROM products WHERE id=$1", [product.body.id]);
  await mutation(owner, "/api/product-categories/Clearance", {}, "delete");
});
test("Server ignores forged totals, applies promotions and prevents duplicate stock deduction", async () => {
  await ensureProductCategory(owner, "Pantry");
  const p = (
    await mutation(owner, "/api/products", {
      name: "Coffee",
      category: "Pantry",
      price: 1000,
      stock: 3,
    })
  ).body;
  const promo = (
    await mutation(owner, "/api/promotions", {
      name: "10 off",
      type: "percent",
      value: 10,
    })
  ).body;
  const client_id = randomUUID(),
    body = {
      client_id,
      items: [{ id: p.id, quantity: 2, price: 1 }],
      promo_id: promo.id,
      payment_method: "cash",
      cash_received: 2000,
      total: 1,
    };
  const r = await mutation(owner, "/api/orders", body);
  assert.equal(r.status, 201);
  assert.equal(r.body.total, 1800);
  const duplicate = await mutation(owner, "/api/orders", body);
  assert.equal(duplicate.body.id, r.body.id);
  assert.equal(
    (await db.query("SELECT stock FROM products WHERE id=$1", [p.id])).rows[0]
      .stock,
    1,
  );
  assert.equal(
    (await mutation(owner, "/api/orders", { ...body, client_id: randomUUID() }))
      .status,
    409,
  );
  assert.equal((await other.get("/api/orders")).body.length, 0);
  assert.equal(
    (await mutation(other, "/api/orders", { ...body, client_id: randomUUID() }))
      .status,
    400,
  );
  assert.equal(
    (
      await mutation(other, "/api/orders/" + r.body.id + "/receipt", {
        email: "customer@example.com",
      })
    ).status,
    404,
  );
  assert.equal(
    (await mutation(other, `/api/promotions/${promo.id}`, {}, "delete")).status,
    404,
  );
  assert.equal(
    (await mutation(owner, `/api/promotions/${promo.id}`, {}, "delete")).status,
    200,
  );
  assert.equal(
    (await owner.get("/api/promotions")).body.some(
      (promotion) => promotion.id === promo.id,
    ),
    false,
  );
});
test("Orders reject insufficient cash and duplicate items without modifying stock", async () => {
  await ensureProductCategory(owner, "Bakery");
  const p = (
    await mutation(owner, "/api/products", {
      name: "Cake",
      category: "Bakery",
      price: 500,
      stock: 8,
    })
  ).body;
  const b = {
    client_id: randomUUID(),
    items: [{ id: p.id, quantity: 1 }],
    payment_method: "cash",
    cash_received: 499,
  };
  assert.equal((await mutation(owner, "/api/orders", b)).status, 400);
  assert.equal(
    (
      await mutation(owner, "/api/orders", {
        ...b,
        cash_received: 1000,
        items: [...b.items, ...b.items],
      })
    ).status,
    400,
  );
  assert.equal(
    (await db.query("SELECT stock FROM products WHERE id=$1", [p.id])).rows[0]
      .stock,
    8,
  );
});
test("Expiry blocks existing sessions across devices but permits license renewal", async () => {
  await db.query("UPDATE users SET license_expiry=$1 WHERE id=$2", [
    new Date(Date.now() - 1000),
    id2,
  ]);
  assert.equal((await other.get("/api/products")).status, 402);
  assert.equal((await other.get("/api/orders")).status, 402);
  const expiredAccount = await other.get("/api/account");
  assert.equal(expiredAccount.status, 200);
  assert.equal(expiredAccount.body.licensed, false);
  assert.equal(expiredAccount.body.license_remaining_ms, 0);
  assert.ok(Number.isFinite(Date.parse(expiredAccount.body.server_time)));
  await db.query("UPDATE users SET license_expiry=$1 WHERE id=$2", [
    new Date(Date.now() + 86400000),
    id2,
  ]);
});
test("Approval email password link supports confirmed single-use password setup", async () => {
  const r = await mutation(request(app), "/api/auth/register", {
    email: "new@shop.example",
    business_name: "New store",
    currency: "USD",
    category_keys: ["hotel", "restaurant"],
    requested_module_keys: ["hotel", "restaurant"],
    terms: true,
  });
  assert.equal(r.status, 202);
  const u = (
    await db.query("SELECT * FROM users WHERE email=$1", ["new@shop.example"])
  ).rows[0];
  const categories = await db.query(
    "SELECT category_key FROM business_category_assignments WHERE user_id=$1 ORDER BY category_key",
    [u.id],
  );
  assert.deepEqual(
    categories.rows.map((category) => category.category_key),
    ["hotel", "restaurant"],
  );
  const selectedRequests = await db.query(
    "SELECT module_key,status FROM feature_requests WHERE user_id=$1 ORDER BY module_key",
    [u.id],
  );
  assert.deepEqual(
    selectedRequests.rows.map((feature) => [
      feature.module_key,
      feature.status,
    ]),
    [
      ["hotel", "pending"],
      ["restaurant", "pending"],
    ],
  );
  const adminQueue = await administrator.get("/api/admin/feature-requests");
  assert.equal(
    adminQueue.body.filter((feature) => feature.user_id === u.id).length,
    2,
  );
  assert.equal(
    (await db.query("SELECT password_hash FROM users WHERE id=$1", [u.id]))
      .rows[0].password_hash,
    null,
  );
  assert.equal(
    (
      await mutation(
        administrator,
        "/api/admin/businesses/" + u.id + "/action",
        { action: "approve" },
      )
    ).status,
    200,
  );
  const m = (
    await db.query("SELECT * FROM mail_outbox WHERE recipient=$1", [u.email])
  ).rows[0];
  const token = m.html.match(/#([a-f0-9]{64})/)[1];
  const stored = (
    await db.query("SELECT hash FROM tokens WHERE user_id=$1", [u.id])
  ).rows[0].hash;
  assert.notEqual(token, stored);
  const b = {
    token,
    purpose: "activate",
    password,
    confirm_password: password,
  };
  assert.equal(
    (
      await mutation(request(app), "/api/auth/password", {
        ...b,
        confirm_password: "Different-passphrase-2026",
      })
    ).status,
    400,
  );
  assert.equal(
    (await mutation(request(app), "/api/auth/password", b)).status,
    200,
  );
  assert.equal(
    (await mutation(request(app), "/api/auth/password", b)).status,
    400,
  );
  const hash = (
    await db.query("SELECT password_hash FROM users WHERE id=$1", [u.id])
  ).rows[0].password_hash;
  assert.equal(hash.slice(4, 6), "12");
  const agent = request.agent(app),
    login = await mutation(agent, "/api/auth/login", {
      email: u.email,
      password,
    });
  assert.equal(login.status, 200);
  assert.equal((await agent.get("/api/products")).status, 402);
  const cookie = login.headers["set-cookie"][0];
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  const claims = jwt.decode(
    decodeURIComponent(cookie.split(";")[0].split("=")[1]),
  );
  assert.equal(claims.exp - claims.iat, 365 * 86400);
});
test("Password setup after email activation works for category-selected registration", async () => {
  const email = "simple-registration@shop.example";
  assert.equal(
    (
      await mutation(request(app), "/api/auth/register", {
        email,
        business_name: "Simple store",
        currency: "LKR",
        terms: true,
      })
    ).status,
    202,
  );
  const user = (await db.query("SELECT * FROM users WHERE email=$1", [email]))
    .rows[0];
  assert.equal(
    (
      await db.query(
        "SELECT category_key FROM business_category_assignments WHERE user_id=$1",
        [user.id],
      )
    ).rows[0].category_key,
    "retail",
  );
  assert.equal(
    (
      await mutation(request(app), "/api/auth/login", {
        email,
        password,
      })
    ).status,
    401,
  );
  assert.equal(
    (
      await mutation(administrator, `/api/admin/businesses/${user.id}/action`, {
        action: "approve",
      })
    ).status,
    200,
  );
  const approvalEmail = (
    await db.query(
      "SELECT subject,html FROM mail_outbox WHERE recipient=$1 ORDER BY created_at DESC LIMIT 1",
      [email],
    )
  ).rows[0];
  assert.equal(approvalEmail.subject, "Welcome to UniPOS");
  const token = approvalEmail.html.match(/#([a-f0-9]{64})/)[1];
  assert.equal(
    (
      await mutation(request(app), "/api/auth/password", {
        token,
        purpose: "activate",
        password,
        confirm_password: password,
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await mutation(request(app), "/api/auth/login", {
        email,
        password,
      })
    ).status,
    200,
  );
});
test("Administrators can add or remove bounded days from a business license", async () => {
  const original = (
    await db.query("SELECT status,license_expiry FROM users WHERE id=$1", [id1])
  ).rows[0];
  const startingExpiry = new Date(Date.now() + 100 * 86400000);
  await db.query(
    "UPDATE users SET status='active',license_expiry=$1 WHERE id=$2",
    [startingExpiry, id1],
  );
  try {
    for (const adjustment_days of [10, -4]) {
      const response = await mutation(
        administrator,
        `/api/admin/businesses/${id1}/action`,
        { action: "adjust_license", adjustment_days },
      );
      assert.equal(response.status, 200);
    }
    const updated = (
      await db.query("SELECT status,license_expiry FROM users WHERE id=$1", [
        id1,
      ])
    ).rows[0];
    assert.equal(updated.status, "active");
    assert.ok(
      Math.abs(
        new Date(updated.license_expiry).getTime() -
          startingExpiry.getTime() -
          6 * 86400000,
      ) < 2000,
    );
    const nearExpiry = new Date(Date.now() + 2 * 86400000);
    await db.query("UPDATE users SET license_expiry=$1 WHERE id=$2", [
      nearExpiry,
      id1,
    ]);
    assert.equal(
      (
        await mutation(administrator, `/api/admin/businesses/${id1}/action`, {
          action: "adjust_license",
          adjustment_days: -3,
        })
      ).status,
      400,
    );
    assert.equal(
      new Date(
        (await db.query("SELECT license_expiry FROM users WHERE id=$1", [id1]))
          .rows[0].license_expiry,
      ).getTime(),
      nearExpiry.getTime(),
    );
    assert.equal(
      (
        await mutation(administrator, `/api/admin/businesses/${id1}/action`, {
          action: "adjust_license",
          adjustment_days: -1,
        })
      ).status,
      200,
    );
    assert.ok(
      new Date(
        (await db.query("SELECT license_expiry FROM users WHERE id=$1", [id1]))
          .rows[0].license_expiry,
      ).getTime() > Date.now(),
    );
    assert.equal(
      (
        await mutation(administrator, `/api/admin/businesses/${id1}/action`, {
          action: "adjust_license",
          adjustment_days: 0,
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await mutation(administrator, `/api/admin/businesses/${id1}/action`, {
          action: "adjust_license",
          adjustment_days: -731,
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await mutation(owner, `/api/admin/businesses/${id1}/action`, {
          action: "adjust_license",
          adjustment_days: 1,
        })
      ).status,
      401,
    );
    assert.ok(
      (
        await db.query(
          "SELECT 1 FROM audit_log WHERE actor_id=$1 AND target_id=$2 AND action='adjust_license'",
          [adminId, id1],
        )
      ).rowCount,
    );
  } finally {
    await db.query("UPDATE users SET status=$1,license_expiry=$2 WHERE id=$3", [
      original.status,
      original.license_expiry,
      id1,
    ]);
  }
});

test("Administrators can set license expiry by calendar date within the allowed range", async () => {
  const offset = new Date().getTimezoneOffset();
  const dateValue = (value) =>
    [
      value.getFullYear(),
      String(value.getMonth() + 1).padStart(2, "0"),
      String(value.getDate()).padStart(2, "0"),
    ].join("-");
  const today = new Date();
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const expiry_date = dateValue(tomorrow);
  const expectedExpiry = new Date(
    Date.UTC(
      tomorrow.getFullYear(),
      tomorrow.getMonth(),
      tomorrow.getDate() + 1,
    ) +
      offset * 60000 -
      1,
  );
  const currentExpiry = (
    await db.query("SELECT license_expiry FROM users WHERE id=$1", [id1])
  ).rows[0].license_expiry;
  try {
    const saved = await mutation(
      administrator,
      `/api/admin/businesses/${id1}/action`,
      {
        action: "set_license_expiry",
        expiry_date,
        timezone_offset: offset,
      },
    );
    assert.equal(saved.status, 200);
    const updatedExpiry = (
      await db.query("SELECT license_expiry FROM users WHERE id=$1", [id1])
    ).rows[0].license_expiry;
    assert.ok(
      Math.abs(new Date(updatedExpiry).getTime() - expectedExpiry.getTime()) <
        1000,
    );
    assert.equal(
      (
        await mutation(administrator, `/api/admin/businesses/${id1}/action`, {
          action: "set_license_expiry",
          expiry_date: dateValue(today),
          timezone_offset: offset,
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await mutation(administrator, `/api/admin/businesses/${id1}/action`, {
          action: "set_license_expiry",
          expiry_date: "2026-02-30",
          timezone_offset: offset,
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await mutation(administrator, `/api/admin/businesses/${id1}/action`, {
          action: "set_license_expiry",
          expiry_date: "2099-12-31",
          timezone_offset: offset,
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await mutation(administrator, `/api/admin/businesses/${id1}/action`, {
          action: "set_license_expiry",
        })
      ).status,
      400,
    );
  } finally {
    await db.query("UPDATE users SET license_expiry=$1 WHERE id=$2", [
      currentExpiry,
      id1,
    ]);
  }
});

test("License webhooks verify checkout, preserve early-renewal time, and deduplicate payments", async () => {
  assert.equal(
    (await request(app).post("/api/stripe/webhook").send("{}")).status,
    400,
  );
  const pending = (
    await db.query("SELECT * FROM users WHERE email='new@shop.example'")
  ).rows[0];
  await db.query("UPDATE users SET status='rejected' WHERE id=$1", [
    pending.id,
  ]);
  process.env.STRIPE_BASE_LKR = "price_base_lkr_test";
  process.env.STRIPE_BASE_USD = "price_base_usd_test";
  const real = new Stripe("sk_test_not_real");
  const sessions = new Map();
  const fake = {
    webhooks: real.webhooks,
    checkout: {
      sessions: {
        retrieve: async (id) => sessions.get(id),
      },
    },
  };
  const webhookApp = createApp(db, { stripe: fake });
  const earlyExpiry = (
    await db.query("SELECT license_expiry FROM users WHERE id=$1", [id1])
  ).rows[0].license_expiry;
  const earlyPayment = {
    id: "cs_test_early",
    mode: "payment",
    status: "complete",
    payment_status: "paid",
    amount_total: 19900,
    currency: "lkr",
    client_reference_id: id1,
    payment_intent: "pi_test_early",
    metadata: { kind: "license", module: "base", user_id: id1 },
    line_items: {
      data: [
        {
          price: { id: "price_base_lkr_test" },
          quantity: 1,
          amount_total: 19900,
        },
      ],
    },
  };
  const rejectedPayment = {
    ...earlyPayment,
    id: "cs_test_rejected",
    client_reference_id: pending.id,
    payment_intent: "pi_test_rejected",
    currency: "usd",
    metadata: { kind: "license", module: "base", user_id: pending.id },
    line_items: {
      data: [
        {
          price: { id: "price_base_usd_test" },
          quantity: 1,
          amount_total: 19900,
        },
      ],
    },
  };
  sessions.set(earlyPayment.id, earlyPayment);
  sessions.set(rejectedPayment.id, rejectedPayment);
  await db.query(
    "INSERT INTO billing_checkout_sessions(session_id,user_id,module,currency,price_id) VALUES($1,$2,'base','LKR',$3),($4,$5,'base','USD',$6)",
    [
      earlyPayment.id,
      id1,
      "price_base_lkr_test",
      rejectedPayment.id,
      pending.id,
      "price_base_usd_test",
    ],
  );
  async function send(e) {
    const payload = JSON.stringify(e);
    const sig = real.webhooks.generateTestHeaderString({
      payload,
      secret: process.env.STRIPE_WEBHOOK_SECRET,
    });
    return request(webhookApp)
      .post("/api/stripe/webhook")
      .set("Content-Type", "application/json")
      .set("stripe-signature", sig)
      .send(payload);
  }
  function event(session, id) {
    return {
      id,
      type: "checkout.session.completed",
      data: { object: session },
    };
  }
  assert.equal((await send(event(earlyPayment, "evt_test_early"))).status, 200);
  assert.equal(
    (await send(event(earlyPayment, "evt_test_early_duplicate"))).status,
    200,
  );
  const renewed = (await db.query("SELECT * FROM users WHERE id=$1", [id1]))
    .rows[0];
  assert.ok(
    Math.abs(
      new Date(renewed.license_expiry) - new Date(earlyExpiry) - 365 * 86400000,
    ) < 3000,
  );
  assert.equal(
    (
      await db.query(
        "SELECT * FROM license_payments WHERE stripe_payment_id=$1",
        ["pi_test_early"],
      )
    ).rows.length,
    1,
  );
  const mismatchedPayment = {
    ...earlyPayment,
    id: "cs_test_mismatch",
    payment_intent: "pi_test_mismatch",
    line_items: {
      data: [
        {
          price: { id: "price_wrong" },
          quantity: 1,
          amount_total: 19900,
        },
      ],
    },
  };
  sessions.set(mismatchedPayment.id, mismatchedPayment);
  await db.query(
    "INSERT INTO billing_checkout_sessions(session_id,user_id,module,currency,price_id) VALUES($1,$2,'base','LKR',$3)",
    [mismatchedPayment.id, id1, "price_base_lkr_test"],
  );
  const badEvent = event(mismatchedPayment, "evt_test_price_mismatch");
  assert.equal((await send(badEvent)).status, 409);
  mismatchedPayment.line_items.data[0].price.id = "price_base_lkr_test";
  sessions.set(mismatchedPayment.id, mismatchedPayment);
  assert.equal((await send(badEvent)).status, 200);
  assert.equal(
    (
      await db.query(
        "SELECT count(*)::int AS count FROM license_payments WHERE stripe_payment_id=$1",
        ["pi_test_mismatch"],
      )
    ).rows[0].count,
    1,
  );
  assert.equal(
    (await send(event(rejectedPayment, "evt_test_rejected"))).status,
    200,
  );
  const u = (await db.query("SELECT * FROM users WHERE id=$1", [pending.id]))
    .rows[0];
  assert.equal(u.status, "rejected");
  assert.ok(
    Math.abs(new Date(u.license_expiry) - Date.now() - 365 * 86400000) < 3000,
  );
  assert.equal(
    (
      await db.query("SELECT * FROM license_payments WHERE user_id=$1", [
        pending.id,
      ])
    ).rows.length,
    1,
  );
});
test("Revocation terminates active tenant sessions and records administrator action", async () => {
  assert.equal(
    (
      await mutation(
        administrator,
        "/api/admin/businesses/" + id2 + "/action",
        { action: "revoke" },
      )
    ).status,
    200,
  );
  assert.equal((await other.get("/api/products")).status, 401);
  assert.equal(
    (
      await db.query(
        "SELECT * FROM audit_log WHERE target_id=$1 AND action='revoke'",
        [id2],
      )
    ).rows.length,
    1,
  );
});
test("Percent discounts and integer money are validated", async () => {
  assert.equal(
    (
      await mutation(owner, "/api/promotions", {
        name: "Invalid",
        type: "percent",
        value: 101,
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await mutation(owner, "/api/products", {
        name: "Invalid",
        category: "Other",
        price: 10.5,
        stock: null,
      })
    ).status,
    400,
  );
});
test("Logout revokes a captured session cookie", async () => {
  const agent = request.agent(app);
  const login = await mutation(agent, "/api/auth/login", {
    email: "owner@one.example",
    password,
  });
  const cookie = login.headers["set-cookie"][0].split(";")[0];
  assert.equal((await mutation(agent, "/api/auth/logout", {})).status, 200);
  assert.equal(
    (await request(app).get("/api/products").set("Cookie", cookie)).status,
    401,
  );
});
test("Email service only handles registration and approval messages", async () => {
  const agent = request.agent(app);
  assert.equal(
    (
      await mutation(agent, "/api/auth/login", {
        email: "owner@one.example",
        password,
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await mutation(request(app), "/api/auth/forgot", {
        email: "owner@one.example",
      })
    ).status,
    404,
  );
  assert.equal(
    (await mutation(administrator, "/api/admin/email/test", {})).status,
    404,
  );
  const b = {
    token: "a".repeat(64),
    purpose: "reset",
    password: "Different-passphrase-2026",
  };
  assert.equal(
    (await mutation(request(app), "/api/auth/password", b)).status,
    400,
  );
  assert.equal(
    (
      await db.query(
        "SELECT count(*)::int AS count FROM mail_outbox WHERE message_type <> 'registration'",
      )
    ).rows[0].count,
    0,
  );
});
test("Card order remains pending until signed payment; expiry releases stock exactly once", async () => {
  const real = new Stripe("sk_test_not_real");
  let n = 0;
  const sessions = new Map();
  const fake = {
    webhooks: real.webhooks,
    checkout: {
      sessions: {
        create: async (body) => {
          const id = "cs_card_" + ++n;
          const item = body.line_items[0];
          const amountTotal = item.price_data?.unit_amount ?? 19900;
          const currency = item.price_data?.currency ?? "lkr";
          const priceId = item.price ?? "price_base_lkr_test";
          const session = {
            id,
            url: "https://checkout.stripe.com/test",
            status: "open",
            payment_status: "unpaid",
            mode: body.mode,
            amount_total: amountTotal,
            currency,
            metadata: body.metadata,
            client_reference_id: body.client_reference_id,
            payment_intent: "pi_" + n,
            line_items: {
              data: [
                {
                  price: { id: priceId },
                  quantity: item.quantity,
                  amount_total: amountTotal,
                },
              ],
            },
          };
          sessions.set(id, session);
          return session;
        },
        retrieve: async (id) => sessions.get(id),
        expire: async (id) => {
          sessions.get(id).status = "expired";
          return sessions.get(id);
        },
      },
    },
  };
  const cardApp = createApp(db, { stripe: fake }),
    agent = request.agent(cardApp),
    cardAdmin = request.agent(cardApp);
  assert.equal(
    (
      await mutation(agent, "/api/auth/login", {
        email: "owner@one.example",
        password,
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await mutation(cardAdmin, "/api/admin/login", {
        email: "admin@test.example",
        password,
      })
    ).status,
    200,
  );
  await ensureProductCategory(agent, "Other");
  const p = (
    await mutation(agent, "/api/products", {
      name: "Card item",
      category: "Other",
      price: 1000,
      stock: 5,
    })
  ).body;
  const o = (
    await mutation(agent, "/api/orders", {
      client_id: randomUUID(),
      items: [{ id: p.id, quantity: 2 }],
      payment_method: "card",
    })
  ).body;
  assert.equal(o.status, "pending");
  assert.ok(o.checkout_url);
  assert.equal(
    (
      await mutation(agent, "/api/orders/" + o.id + "/receipt", {
        email: "customer@example.com",
      })
    ).status,
    409,
  );
  async function webhook(type, session, id) {
    if (type === "checkout.session.completed")
      sessions.set(session.id, {
        ...sessions.get(session.id),
        ...session,
        status: "complete",
      });
    const payload = JSON.stringify({ id, type, data: { object: session } });
    return request(cardApp)
      .post("/api/stripe/webhook")
      .set("Content-Type", "application/json")
      .set(
        "stripe-signature",
        real.webhooks.generateTestHeaderString({
          payload,
          secret: process.env.STRIPE_WEBHOOK_SECRET,
        }),
      )
      .send(payload);
  }
  const s = sessions.get("cs_card_1");
  assert.equal(
    (
      await webhook(
        "checkout.session.completed",
        { ...s, payment_status: "paid" },
        "evt_card_paid",
      )
    ).status,
    200,
  );
  assert.equal(
    (await db.query("SELECT status FROM orders WHERE id=$1", [o.id])).rows[0]
      .status,
    "paid",
  );
  assert.equal(
    (
      await mutation(agent, `/api/orders/${o.id}/receipt`, {
        email: "customer@example.com",
      })
    ).status,
    202,
  );
  assert.equal(
    (
      await db.query(
        "SELECT count(*)::int AS count FROM mail_outbox WHERE recipient=$1 AND message_type='other'",
        ["customer@example.com"],
      )
    ).rows[0].count,
    1,
  );
  assert.equal(
    (
      await webhook(
        "checkout.session.completed",
        { ...s, payment_status: "paid" },
        "evt_card_paid",
      )
    ).status,
    200,
  );
  assert.equal(
    (await db.query("SELECT stock FROM products WHERE id=$1", [p.id])).rows[0]
      .stock,
    3,
  );
  const o2 = (
    await mutation(agent, "/api/orders", {
      client_id: randomUUID(),
      items: [{ id: p.id, quantity: 1 }],
      payment_method: "card",
    })
  ).body;
  assert.equal(o2.status, "pending");
  const s2 = sessions.get("cs_card_2");
  assert.equal(
    (
      await mutation(
        cardAdmin,
        `/api/admin/businesses/${id1}/orders/${o2.id}/fail`,
        {},
      )
    ).status,
    200,
  );
  assert.equal(
    (await db.query("SELECT stock FROM products WHERE id=$1", [p.id])).rows[0]
      .stock,
    3,
  );
  assert.equal(
    (await webhook("checkout.session.expired", s2, "evt_card_expired")).status,
    200,
  );
  assert.equal(
    (await webhook("checkout.session.expired", s2, "evt_card_expired_again"))
      .status,
    200,
  );
  assert.equal(
    (await db.query("SELECT stock FROM products WHERE id=$1", [p.id])).rows[0]
      .stock,
    3,
  );
  assert.equal(
    (await db.query("SELECT status FROM orders WHERE id=$1", [o2.id])).rows[0]
      .status,
    "failed",
  );
  process.env.STRIPE_BASE_LKR = "price_base_lkr_test";
  const checkout = await mutation(agent, "/api/billing/checkout", {
    module: "base",
  });
  assert.equal(checkout.status, 200);
  assert.equal(checkout.body.url, "https://checkout.stripe.com/test");
  assert.equal(
    (
      await db.query(
        "SELECT session_id,status FROM billing_checkout_sessions WHERE user_id=$1 AND module='base' AND status='open'",
        [id1],
      )
    ).rows[0].status,
    "open",
  );
  const sessionCount = sessions.size;
  const repeatedCheckout = await mutation(agent, "/api/billing/checkout", {
    module: "base",
  });
  assert.equal(repeatedCheckout.status, 200);
  assert.equal(sessions.size, sessionCount);
});
test("Production rejects plaintext HTTP and sets Secure cookies on HTTPS", async () => {
  process.env.NODE_ENV = "production";
  try {
    const prod = createApp(db, { stripe: new Stripe("sk_test_not_real") });
    assert.equal((await request(prod).get("/api/health")).status, 400);
    const r = await request(prod)
      .post("/api/auth/login")
      .set("X-Forwarded-Proto", "https")
      .set("Origin", origin)
      .send({
        email: "owner@one.example",
        password,
      });
    assert.equal(r.status, 200);
    assert.match(r.headers["set-cookie"][0], /Secure/);
    assert.match(
      r.headers["content-security-policy"],
      /frame-ancestors 'none'/,
    );
    assert.equal(
      (
        await request(prod)
          .post("/api/auth/register")
          .set("X-Forwarded-Proto", "https")
          .set("Origin", origin)
          .send({
            email: "fresh@example.com",
            business_name: "Fresh store",
            currency: "USD",
            terms: true,
          })
      ).status,
      503,
    );
  } finally {
    process.env.NODE_ENV = "test";
  }
});
