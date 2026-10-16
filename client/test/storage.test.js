import assert from "node:assert/strict";
import test from "node:test";
import { createStorage } from "../src/storage.js";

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
