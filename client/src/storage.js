import { openDB } from "idb";

export function createStorage(database) {
  const getDatabase = () =>
    typeof database === "function" ? database() : Promise.resolve(database);
  return {
    cache: {
      get: async (key) => (await getDatabase()).get("cache", key),
      set: async (key, value) => (await getDatabase()).put("cache", value, key),
      clear: async () => (await getDatabase()).clear("cache"),
    },
    queue: {
      all: async (userId) => {
        if (userId == null) return [];
        return (await (await getDatabase()).getAll("queue")).filter(
          (order) => order.user_id === userId,
        );
      },
      put: async (order) => {
        if (order.user_id == null) {
          throw new Error("Offline orders must belong to an account");
        }
        const db = await getDatabase();
        const existing = await db.get("queue", order.client_id);
        if (existing && existing.user_id !== order.user_id) {
          throw new Error("Offline order belongs to another account");
        }
        return db.put("queue", order);
      },
      remove: async (clientId, userId) => {
        if (userId == null) return false;
        const db = await getDatabase();
        const existing = await db.get("queue", clientId);
        if (!existing || existing.user_id !== userId) return false;
        await db.delete("queue", clientId);
        return true;
      },
    },
  };
}

let db;
function getDatabase() {
  if (!db) {
    db = openDB("unipos-v1", 1, {
      upgrade(database) {
        database.createObjectStore("cache");
        database.createObjectStore("queue", { keyPath: "client_id" });
      },
    });
  }
  return db;
}

export const { cache, queue } = createStorage(getDatabase);
export async function api(path, body, method) {
  let r;
  try {
    r = await fetch("/api" + path, {
      method: method || (body ? "POST" : "GET"),
      headers: body ? { "Content-Type": "application/json" } : {},
      credentials: "same-origin",
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    e.network = true;
    throw e;
  }
  const data = await r.json();
  if (!r.ok)
    throw Object.assign(new Error(data.error || "Request failed"), {
      status: r.status,
    });
  return data;
}
