export async function emailReceipt(order, email, api) {
  if (order.status !== "paid") {
    throw new Error("Receipts can only be emailed for paid orders");
  }
  const destination = email.trim();
  if (!destination) throw new Error("Enter an email address");
  return api(`/orders/${encodeURIComponent(order.id)}/receipt`, {
    email: destination,
  });
}
