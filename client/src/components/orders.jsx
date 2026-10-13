import React, { useState } from "react";
import { Receipt, RefreshCw, Printer, Mail } from "lucide-react";
import { money } from "../utils.js";
import { api } from "../storage.js";
import { Badge, Empty, Field, Modal, PageHead } from "./ui.jsx";

export function Orders({ orders, pending, user, reload, notify }) {
  const [receipt, setReceipt] = useState(null);
  return (
    <>
      <PageHead
        title="Every sale, accounted for"
        description="The latest 200 orders, with receipts and payment status."
      >
        <button className="secondary" onClick={() => reload()}>
          <RefreshCw size={16} /> Refresh
        </button>
      </PageHead>
      <section className="panel">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Order</th>
                <th>Date</th>
                <th>Items</th>
                <th>Payment</th>
                <th>Status</th>
                <th>Total</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.id}>
                  <td>
                    <strong>#{o.id.slice(0, 8)}</strong>
                  </td>
                  <td>{new Date(o.timestamp).toLocaleString()}</td>
                  <td>{o.items_json.reduce((s, i) => s + i.quantity, 0)}</td>
                  <td>{o.payment_method}</td>
                  <td>
                    <Badge>{o.status}</Badge>
                  </td>
                  <td>{money(o.total, user.currency)}</td>
                  <td>
                    {o.status === "paid" ? (
                      <button
                        className="text-button"
                        onClick={() => setReceipt(o)}
                      >
                        Receipt <Receipt size={15} />
                      </button>
                    ) : o.status === "pending" ? (
                      <button
                        className="text-button"
                        onClick={async () => {
                          try {
                            await api("/orders/" + o.id + "/cancel", {});
                            reload();
                            notify("Pending payment cancelled");
                          } catch (e) {
                            notify(e.message);
                          }
                        }}
                      >
                        Cancel payment
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!orders.length && (
          <Empty
            title="A fresh start"
            text="Your completed sales will appear here."
          />
        )}
      </section>
      {pending.length > 0 && (
        <section className="panel queue-panel">
          <h3>Offline queue & review</h3>
          {pending.map((q) => (
            <div className="queue-item" key={q.client_id}>
              <div>
                <strong>
                  #{q.client_id.slice(0, 8)} ·{" "}
                  {money(q.preview.total, user.currency)}
                </strong>
                <p>
                  {q.error || "Awaiting connection and server confirmation"}
                </p>
              </div>
              {q.error && (
                <div>
                  <button
                    className="secondary"
                    onClick={async () => {
                      await queue.put({ ...q, error: null });
                      reload();
                    }}
                  >
                    Retry sync
                  </button>{" "}
                  <button
                    className="text-button"
                    onClick={async () => {
                      if (
                        window.confirm(
                          "Confirm you have reconciled this order and its cash payment. Remove it from the review queue?",
                        )
                      ) {
                        await queue.remove(q.client_id);
                        reload();
                      }
                    }}
                  >
                    Mark reviewed
                  </button>
                </div>
              )}
            </div>
          ))}
        </section>
      )}
      {receipt && (
        <ReceiptModal
          order={receipt}
          user={user}
          close={() => setReceipt(null)}
          notify={notify}
        />
      )}
    </>
  );
}

export function ReceiptModal({ order: o, user, close, notify }) {
  const [to, setTo] = useState("");
  return (
    <Modal title="Order receipt" close={close}>
      <div className="receipt-paper" id="receipt-print">
        <Logo />
        <h3>{user.business_name}</h3>
        <p>
          {new Date(o.timestamp).toLocaleString()}
          <br />#{o.id.slice(0, 8)} · {o.status}
        </p>
        {o.items_json.map((i) => (
          <div className="receipt-line" key={i.id}>
            <span>
              {i.name} × {i.quantity}
            </span>
            <strong>{money(i.price * i.quantity, user.currency)}</strong>
          </div>
        ))}
        <hr />
        <div className="receipt-line">
          <span>Subtotal</span>
          <span>{money(o.subtotal, user.currency)}</span>
        </div>
        <div className="receipt-line">
          <span>Discount</span>
          <span>−{money(o.discount_amount, user.currency)}</span>
        </div>
        <div className="receipt-line receipt-total">
          <strong>Total</strong>
          <strong>{money(o.total, user.currency)}</strong>
        </div>
        <div className="receipt-line">
          <span>Payment</span>
          <span>{o.payment_method}</span>
        </div>
        {o.payment_method === "cash" && (
          <div className="receipt-line">
            <span>Change</span>
            <span>{money(o.cash_received - o.total, user.currency)}</span>
          </div>
        )}
        <p>Thank you for shopping with us.</p>
      </div>
      <button className="secondary full" onClick={() => window.print()}>
        <Printer size={17} /> Print receipt
      </button>
      {o.status === "paid" && (
        <form
          className="email-receipt"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              notify(
                (await api("/orders/" + o.id + "/receipt", { email: to }))
                  .message,
              );
            } catch (e) {
              notify(e.message);
            }
          }}
        >
          <input
            type="email"
            aria-label="Receipt email"
            placeholder="Customer email"
            required
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
          <button className="primary" aria-label="Email receipt">
            <Mail size={18} />
          </button>
        </form>
      )}
    </Modal>
  );
}
