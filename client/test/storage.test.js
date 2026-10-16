import assert from "node:assert/strict";
import test from "node:test";
import { api, createStorage } from "../src/storage.js";

function memoryDatabase() {
  const stores = { cache: new Map(), queue: new Map() };
  return {
    get: async (store, key) => stores[store].get(key),
    put: async (store, value, key) => {
      stores[store].set(store === "queue" ? value.client_id : key, value);
      return key ?? value.client_id;
    },
    clear: async (store) => stores[store].clear(),
    getAll: async (store) => [...stores[store].values()],
    delete: async (store, key) => stores[store].delete(key),
  };
}

test("clearing cached data preserves offline orders and their account ownership", async () => {
  const { cache, queue } = createStorage(memoryDatabase());
  const order = {
    client_id: "order-a",
    user_id: "account-a",
    payload: { items: [] },
    preview: { total: 100 },
  };

  await cache.set("account:account-a", { id: "account-a" });
  await queue.put(order);
  await cache.clear();

  assert.equal(await cache.get("account:account-a"), undefined);
  assert.deepEqual(await queue.all("account-a"), [order]);
  assert.deepEqual(await queue.all("account-b"), []);
  assert.deepEqual(await queue.all(), []);
});

test("offline orders cannot be reassigned or removed by another account", async () => {
  const { queue } = createStorage(memoryDatabase());
  const order = {
    client_id: "order-a",
    user_id: "account-a",
    payload: {},
    preview: { total: 0 },
  };

  await queue.put(order);
  await assert.rejects(
    queue.put({ ...order, user_id: "account-b" }),
    /belongs to another account/,
  );
  assert.equal(await queue.remove(order.client_id, "account-b"), false);
  assert.deepEqual(await queue.all("account-a"), [order]);
  assert.equal(await queue.remove(order.client_id, "account-a"), true);
  assert.deepEqual(await queue.all("account-a"), []);
});

test("offline orders must have an account before persistence", async () => {
  const { queue } = createStorage(memoryDatabase());
  await assert.rejects(
    queue.put({ client_id: "unowned", payload: {}, preview: {} }),
    /must belong to an account/,
  );
});

test("API reports useful errors when the server response is empty or invalid", async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response(null, { status: 502 });
    await assert.rejects(api("/auth/login", {}), {
      code: "EMPTY_RESPONSE",
      message:
        "The server returned an empty response (HTTP 502). Please try again.",
      status: 502,
    });

    globalThis.fetch = async () =>
      new Response("upstream unavailable", { status: 502 });
    await assert.rejects(api("/auth/login", {}), {
      code: "INVALID_RESPONSE",
      message:
        "The server returned an invalid response (HTTP 502). Please try again.",
      status: 502,
    });

    globalThis.fetch = async () => new Response(null, { status: 200 });
    await assert.rejects(api("/auth/login", {}), {
      code: "EMPTY_RESPONSE",
      message: "The server returned an empty response. Please try again.",
      status: 200,
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("API preserves JSON errors returned by the server", async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ error: "Invalid email or password" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    await assert.rejects(api("/auth/login", {}), {
      message: "Invalid email or password",
      status: 401,
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});
