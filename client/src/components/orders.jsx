import React, { useState } from "react";
import { Mail, Receipt, RefreshCw, Printer } from "lucide-react";
import { money } from "../utils.js";
import { api, queue } from "../storage.js";
import { emailReceipt } from "../app/receipts.js";
import { Badge, Empty, Field, Modal, PageHead } from "./ui.jsx";
import { Logo } from "./ui.jsx";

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
                        await queue.remove(q.client_id, user.id);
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
  const [email, setEmail] = useState(user.email || "");
  const [sending, setSending] = useState(false);
  const [emailMessage, setEmailMessage] = useState("");
  const [emailError, setEmailError] = useState("");

  async function sendReceipt(event) {
    event.preventDefault();
    if (sending) return;
    setSending(true);
    setEmailMessage("");
    setEmailError("");
    try {
      await emailReceipt(o, email, api);
      setEmailMessage(`Receipt queued for ${email.trim()}.`);
      notify?.("Receipt email queued");
    } catch (error) {
      setEmailError(error.message || "Unable to queue the receipt email.");
      notify?.(error.message || "Unable to queue the receipt email.");
    } finally {
      setSending(false);
    }
  }

  function printReceipt() {
    const receipt = document.getElementById("receipt-print");
    if (!receipt) throw new Error("Receipt content is not available to print");
    const printWindow = window.open("", "_blank", "width=420,height=650");
    if (!printWindow) {
      window.alert("Allow pop-ups for this site to print the receipt.");
      return;
    }
    printWindow.addEventListener("afterprint", () => printWindow.close(), {
      once: true,
    });
    printWindow.document.open();
    printWindow.document.write(`<!doctype html>
      <html>
        <head>
          <meta charset="utf-8">
          <base href="${window.location.origin}/">
          <title>Receipt</title>
          <style>
            @page { size: 80mm auto; margin: 0; }
            * { box-sizing: border-box; }
            html, body { width: 80mm; margin: 0; padding: 0; }
            body { color: #000; background: #fff; font: 10pt/1.35 Arial, sans-serif; }
            .receipt-paper { width: 80mm; padding: 4mm; overflow-wrap: anywhere; }
            .logo { display: flex; align-items: center; justify-content: center; gap: 7px; margin: 0 0 4mm; font-size: 15pt; font-weight: 700; }
            .logo img { width: 28px; height: 28px; }
            .logo small { display: block; font-size: 6pt; letter-spacing: 1px; }
            h3, p { margin: 0 0 3mm; text-align: center; }
            p { font-size: 9pt; line-height: 1.5; }
            .receipt-line { display: flex; justify-content: space-between; gap: 3mm; margin: 3mm 0; }
            .receipt-line > :first-child { min-width: 0; }
            .receipt-total { margin: 5mm 0; font-size: 13pt; }
            hr { border: 0; border-top: 1px dashed #777; margin: 4mm 0; }
          </style>
        </head>
        <body>${receipt.outerHTML}</body>
      </html>`);
    printWindow.document.close();
    const images = Array.from(printWindow.document.images);
    Promise.all(
      images.map((image) =>
        image.complete
          ? Promise.resolve()
          : new Promise((resolve) => {
              image.addEventListener("load", resolve, { once: true });
              image.addEventListener("error", resolve, { once: true });
            }),
      ),
    ).then(() => {
      printWindow.requestAnimationFrame(() => {
        printWindow.focus();
        printWindow.print();
      });
    });
  }
  return (
    <Modal title="Order receipt" close={() => !sending && close()}>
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
      <button className="secondary full" onClick={printReceipt}>
        <Printer size={17} /> Print receipt
      </button>
      {o.status === "paid" ? (
        <form className="receipt-email-form" onSubmit={sendReceipt}>
          <Field label="Email receipt">
            <input
              type="email"
              name="receipt-email"
              autoComplete="email"
              maxLength="254"
              required
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                setEmailError("");
                setEmailMessage("");
              }}
            />
          </Field>
          {emailError && (
            <p className="subtle" role="alert">
              {emailError}
            </p>
          )}
          {emailMessage && (
            <p className="subtle" role="status">
              {emailMessage}
            </p>
          )}
          <button
            className="primary full"
            type="submit"
            disabled={sending || !email.trim()}
          >
            <Mail size={17} /> {sending ? "Sending…" : "Email receipt"}
          </button>
        </form>
      ) : (
        <p className="subtle">
          Email receipts are available after the order is confirmed as paid.
        </p>
      )}
    </Modal>
  );
}
