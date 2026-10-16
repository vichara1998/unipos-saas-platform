import assert from "node:assert/strict";
import test from "node:test";
import { syncQueuedOrders } from "../src/app/offlineSync.js";

function makeQueue(orders) {
  const saved = new Map(orders.map((order) => [order.client_id, order]));
  return {
    all: async (userId) =>
      [...saved.values()].filter((order) => order.user_id === userId),
    put: async (order) => saved.set(order.client_id, order),
    remove: async (clientId, userId) => {
      if (saved.get(clientId)?.user_id !== userId) return false;
      return saved.delete(clientId);
    },
    saved,
  };
}

const queued = (clientId, userId, total, error = null) => ({
  client_id: clientId,
  user_id: userId,
  payload: { client_id: clientId },
  preview: { total },
  error,
});

test("sync confirms matching totals, retains price discrepancies, and skips other accounts", async () => {
  const queue = makeQueue([
    queued("matching", "account-a", 500),
    queued("discrepant", "account-a", 300),
    queued("other-account", "account-b", 100),
  ]);
  const submitted = [];
  const api = async (_path, payload) => {
    submitted.push(payload.client_id);
    return {
      id: "receipt-1",
      total: payload.client_id === "matching" ? 500 : 350,
    };
  };

  await syncQueuedOrders({
    user: { id: "account-a", currency: "LKR" },
    queue,
    api,
  });

  assert.deepEqual(submitted, ["matching", "discrepant"]);
  assert.equal(queue.saved.has("matching"), false);
  assert.match(
    queue.saved.get("discrepant").error,
    /differs from offline estimate/,
  );
  assert.equal(queue.saved.has("other-account"), true);
});

test("sync marks server failures for review and stops on a network failure", async () => {
  const queue = makeQueue([
    queued("server-error", "account-a", 100),
    queued("network-error", "account-a", 100),
    queued("not-attempted", "account-a", 100),
    queued("already-in-review", "account-a", 100, "Review me"),
  ]);
  const submitted = [];
  const api = async (_path, payload) => {
    submitted.push(payload.client_id);
    if (payload.client_id === "server-error") throw new Error("Rejected");
    const error = new Error("Offline");
    error.network = true;
    throw error;
  };

  await syncQueuedOrders({
    user: { id: "account-a", currency: "LKR" },
    queue,
    api,
  });

  assert.deepEqual(submitted, ["server-error", "network-error"]);
  assert.equal(queue.saved.get("server-error").error, "Rejected");
  assert.equal(queue.saved.get("network-error").error, null);
  assert.equal(queue.saved.get("not-attempted").error, null);
});
