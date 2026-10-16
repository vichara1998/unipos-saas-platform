import { money } from "../utils.js";

export async function syncQueuedOrders({ user, queue, api }) {
  if (!user) return;
  for (const order of await queue.all(user.id)) {
    if (order.error) continue;
    try {
      const syncedOrder = await api("/orders", order.payload);
      if (syncedOrder.total !== order.preview.total) {
        await queue.put({
          ...order,
          error: `Synced at current prices. Server total ${money(syncedOrder.total, user.currency)} differs from offline estimate ${money(order.preview.total, user.currency)}. Receipt ${syncedOrder.id}. Reconcile cash.`,
        });
      } else {
        await queue.remove(order.client_id, user.id);
      }
    } catch (error) {
      if (error.network) break;
      await queue.put({ ...order, error: error.message });
    }
  }
}
