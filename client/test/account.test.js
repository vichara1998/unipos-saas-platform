import assert from "node:assert/strict";
import test from "node:test";
import {
  logoutAccount,
  restoreCachedAccount,
  saveCachedAccount,
} from "../src/app/account.js";
import { createStorage } from "../src/storage.js";

function memoryDatabase() {
  const stores = { cache: new Map(), queue: new Map() };
  return {
    get: async (store, key) => stores[store].get(key),
    put: async (store, value, key) => {
      stores[store].set(store === "queue" ? value.client_id : key, value);
    },
    clear: async (store) => stores[store].clear(),
    getAll: async (store) => [...stores[store].values()],
    delete: async (store, key) => stores[store].delete(key),
  };
}

test("cached account data is account-scoped and restored from that account", async () => {
  const { cache } = createStorage(memoryDatabase());
  globalThis.sessionStorage = { getItem: () => "60000" };
  const account = {
    id: "account-a",
    license_remaining_ms: 60_000,
    license_clock_started_at: 1,
  };

  await saveCachedAccount(cache, account);
  const restored = await restoreCachedAccount(cache);

  assert.equal(restored.id, account.id);
  assert.equal(restored.license_clock_started_at > 1, true);
  assert.equal(
    (await cache.get("account:account-a")).license_clock_started_at,
    undefined,
  );
});

test("logout clears account cache only after server revocation and preserves queued orders", async () => {
  const { cache, queue } = createStorage(memoryDatabase());
  const calls = [];
  await saveCachedAccount(cache, { id: "account-a", license_remaining_ms: 10 });
  await cache.set("catalog:account-a", { products: [] });
  await queue.put({
    client_id: "order-a",
    user_id: "account-a",
    payload: {},
    preview: { total: 0 },
  });

  await logoutAccount({
    isAdmin: false,
    api: async (...args) => calls.push(args),
    cache,
  });

  assert.deepEqual(calls, [["/auth/logout", {}]]);
  assert.equal(await cache.get("account:account-a"), undefined);
  assert.equal(await cache.get("catalog:account-a"), undefined);
  assert.equal((await queue.all("account-a")).length, 1);
});

test("failed server logout leaves cached account and queued orders untouched", async () => {
  const { cache, queue } = createStorage(memoryDatabase());
  await cache.set("account", { id: "account-a" });
  await queue.put({
    client_id: "order-a",
    user_id: "account-a",
    payload: {},
    preview: { total: 0 },
  });

  await assert.rejects(
    logoutAccount({
      isAdmin: true,
      api: async () => {
        throw new Error("revoke failed");
      },
      cache,
    }),
    /revoke failed/,
  );

  assert.deepEqual(await cache.get("account"), { id: "account-a" });
  assert.equal((await queue.all("account-a")).length, 1);
});
