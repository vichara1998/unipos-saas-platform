import { openDB } from "idb";
const db = openDB("unipos-v1", 1, {
  upgrade(d) {
    d.createObjectStore("cache");
    d.createObjectStore("queue", { keyPath: "client_id" });
  },
});
export const cache = {
  get: async (k) => (await db).get("cache", k),
  set: async (k, v) => (await db).put("cache", v, k),
  clear: async () => {
    const d = await db;
    await d.clear("cache");
    await d.clear("queue");
  },
};
export const queue = {
  all: async (userId) =>
    (await (await db).getAll("queue")).filter((o) => o.user_id === userId),
  put: async (o) => (await db).put("queue", o),
  remove: async (id) => (await db).delete("queue", id),
};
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
