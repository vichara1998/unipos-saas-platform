import assert from "node:assert/strict";
import test from "node:test";
import { emailReceipt } from "../src/app/receipts.js";

test("emails paid receipts to the requested destination using the receipt endpoint", async () => {
  const requests = [];
  await emailReceipt(
    { id: "order/123", status: "paid" },
    " customer@example.com ",
    async (...args) => requests.push(args),
  );

  assert.deepEqual(requests, [
    ["/orders/order%2F123/receipt", { email: "customer@example.com" }],
  ]);
});

test("does not request receipt email for an unpaid order or empty destination", async () => {
  let requested = false;
  const api = async () => {
    requested = true;
  };

  await assert.rejects(
    emailReceipt({ id: "pending", status: "pending" }, "a@example.com", api),
    /only be emailed for paid orders/,
  );
  await assert.rejects(
    emailReceipt({ id: "paid", status: "paid" }, "  ", api),
    /Enter an email address/,
  );
  assert.equal(requested, false);
});
