import React, { useState } from "react";
import { Plus, Check } from "lucide-react";
import { money, date } from "../utils.js";
import { api } from "../storage.js";
import { Badge, Field } from "./ui.jsx";

export function BusinessWorkspace({ detail, tab, setTab, refresh, notify }) {
  const [editor, setEditor] = useState(null),
    [saving, setSaving] = useState(false);
  const business = detail.business;
  async function saveProfile(e) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget));
    setSaving(true);
    try {
      await api(
        "/admin/businesses/" + business.id,
        {
          business_name: f.business_name,
          email: f.email,
          currency: f.currency,
        },
        "PUT",
      );
      await refresh();
      notify("Business profile saved");
    } catch (e) {
      notify(e.message);
    } finally {
      setSaving(false);
    }
  }
  async function saveRecord(e) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget));
    const existing = editor.record;
    let body;
    if (editor.kind === "product") {
      body = {
        name: f.name,
        category: f.category,
        price: Math.round(Number(f.price) * 100),
        stock: f.stock === "" ? null : Number(f.stock),
        enabled: f.enabled === "true",
        image: f.image || null,
      };
    } else {
      body = {
        name: f.name,
        type: f.type,
        value:
          f.type === "percent"
            ? Number(f.value)
            : Math.round(Number(f.value) * 100),
        active: f.active === "true",
      };
    }
    setSaving(true);
    try {
      const collection = editor.kind === "product" ? "products" : "promotions";
      const resource = existing ? `/${existing.id}` : "";
      await api(
        `/admin/businesses/${business.id}/${collection}${resource}`,
        body,
        existing ? "PUT" : "POST",
      );
      setEditor(null);
      await refresh();
      notify(`${editor.kind === "product" ? "Product" : "Promotion"} saved`);
    } catch (e) {
      notify(e.message);
    } finally {
      setSaving(false);
    }
  }
  async function failPendingOrder(order) {
    if (
      !window.confirm(
        "Confirm with Stripe that this payment is unpaid, release its reserved stock, and mark the order failed?",
      )
    )
      return;
    setSaving(true);
    try {
      await api(`/admin/businesses/${business.id}/orders/${order.id}/fail`, {});
      await refresh();
      notify("Pending order reconciled as failed");
    } catch (e) {
      notify(e.message);
    } finally {
      setSaving(false);
    }
  }
  const tabs = ["Profile", "Products", "Promotions", "Orders", "Payments"];
  return (
    <>
      <div className="admin-detail-tabs" role="tablist">
        {tabs.map((name) => (
          <button
            key={name}
            role="tab"
            aria-selected={tab === name}
            className={tab === name ? "selected" : ""}
            onClick={() => {
              setTab(name);
              setEditor(null);
            }}
          >
            {name}
          </button>
        ))}
      </div>
      {tab === "Profile" && (
        <form className="admin-detail-form" onSubmit={saveProfile}>
          <p>
            <Badge>
              {business.status === "revoked" ? "suspended" : business.status}
            </Badge>
            <span className="subtle"> Joined {date(business.created_at)}</span>
          </p>
          <Field label="Business name">
            <input
              name="business_name"
              required
              minLength="2"
              maxLength="120"
              defaultValue={business.business_name}
            />
          </Field>
          <Field label="Owner email">
            <input
              name="email"
              type="email"
              required
              maxLength="254"
              defaultValue={business.email}
            />
          </Field>
          <Field label="Currency">
            <select
              name="currency"
              defaultValue={business.currency}
              disabled={detail.has_financial_history}
            >
              <option value="LKR">LKR</option>
              <option value="USD">USD</option>
            </select>
          </Field>
          {detail.has_financial_history && (
            <>
              <input type="hidden" name="currency" value={business.currency} />
              <p className="subtle">
                Currency is locked because this business has sales or payment
                history.
              </p>
            </>
          )}
          <p>License expires: {date(business.license_expiry)}</p>
          <p>
            Categories: {business.category_keys?.join(", ") || "Not selected"}
          </p>
          <p>
            Enabled modules:{" "}
            {business.enabled_module_keys?.join(", ") || "None"}
          </p>
          <button className="primary" disabled={saving}>
            Save business profile <Check size={16} />
          </button>
        </form>
      )}
      {["Products", "Promotions"].includes(tab) && (
        <>
          {editor ? (
            <form className="admin-detail-form" onSubmit={saveRecord}>
              <h3>
                {editor.record ? "Edit" : "Add"}{" "}
                {editor.kind === "product" ? "product" : "promotion"}
              </h3>
              <Field label="Name">
                <input
                  name="name"
                  required
                  maxLength={editor.kind === "product" ? 120 : 100}
                  defaultValue={editor.record?.name}
                />
              </Field>
              {editor.kind === "product" ? (
                <>
                  <Field label="Category">
                    <input
                      name="category"
                      required
                      maxLength="80"
                      defaultValue={editor.record?.category}
                    />
                  </Field>
                  <Field label={`Price (${business.currency})`}>
                    <input
                      name="price"
                      type="number"
                      min="0"
                      step="0.01"
                      required
                      defaultValue={
                        editor.record
                          ? (editor.record.price / 100).toFixed(2)
                          : ""
                      }
                    />
                  </Field>
                  <Field label="Stock (blank means untracked)">
                    <input
                      name="stock"
                      type="number"
                      min="0"
                      step="1"
                      defaultValue={editor.record?.stock ?? ""}
                    />
                  </Field>
                  <Field label="HTTPS image URL (optional)">
                    <input
                      name="image"
                      type="url"
                      defaultValue={editor.record?.image || ""}
                    />
                  </Field>
                  <Field label="Availability">
                    <select
                      name="enabled"
                      defaultValue={String(editor.record?.enabled ?? true)}
                    >
                      <option value="true">Available</option>
                      <option value="false">Disabled</option>
                    </select>
                  </Field>
                </>
              ) : (
                <>
                  <Field label="Discount type">
                    <select
                      name="type"
                      defaultValue={editor.record?.type || "percent"}
                    >
                      <option value="percent">Percent</option>
                      <option value="fixed">Fixed amount</option>
                    </select>
                  </Field>
                  <Field label="Discount value">
                    <input
                      name="value"
                      type="number"
                      min="0"
                      step="0.01"
                      required
                      defaultValue={
                        editor.record
                          ? editor.record.type === "percent"
                            ? editor.record.value
                            : (editor.record.value / 100).toFixed(2)
                          : ""
                      }
                    />
                  </Field>
                  <Field label="Status">
                    <select
                      name="active"
                      defaultValue={String(editor.record?.active ?? true)}
                    >
                      <option value="true">Active</option>
                      <option value="false">Inactive</option>
                    </select>
                  </Field>
                </>
              )}
              <div className="row-actions">
                <button className="primary" disabled={saving}>
                  Save <Check size={16} />
                </button>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setEditor(null)}
                  disabled={saving}
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : (
            <>
              <div className="admin-detail-toolbar">
                <strong>{detail[tab.toLowerCase()].length} total</strong>
                <button
                  className="primary"
                  onClick={() =>
                    setEditor({
                      kind: tab === "Products" ? "product" : "promotion",
                    })
                  }
                >
                  <Plus size={16} /> Add{" "}
                  {tab === "Products" ? "product" : "promotion"}
                </button>
              </div>
              <div className="table-wrap admin-detail-table">
                <table>
                  <thead>
                    <tr>
                      <th>Name</th>
                      {tab === "Products" ? (
                        <>
                          <th>Category</th>
                          <th>Price</th>
                          <th>Stock</th>
                          <th>Status</th>
                        </>
                      ) : (
                        <>
                          <th>Discount</th>
                          <th>Status</th>
                        </>
                      )}
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail[tab.toLowerCase()].map((item) => (
                      <tr key={item.id}>
                        <td>{item.name}</td>
                        {tab === "Products" ? (
                          <>
                            <td>{item.category}</td>
                            <td>{money(item.price, business.currency)}</td>
                            <td>{item.stock ?? "Untracked"}</td>
                            <td>{item.enabled ? "Available" : "Disabled"}</td>
                          </>
                        ) : (
                          <>
                            <td>
                              {item.type === "percent"
                                ? `${item.value}%`
                                : money(item.value, business.currency)}
                            </td>
                            <td>{item.active ? "Active" : "Inactive"}</td>
                          </>
                        )}
                        <td>
                          <button
                            className="text-button"
                            onClick={() =>
                              setEditor({
                                kind:
                                  tab === "Products" ? "product" : "promotion",
                                record: item,
                              })
                            }
                          >
                            Edit
                          </button>
                          {tab === "Products" && item.enabled && (
                            <button
                              className="text-button danger"
                              onClick={async () => {
                                try {
                                  await api(
                                    `/admin/businesses/${business.id}/products/${item.id}`,
                                    { ...item, enabled: false },
                                    "PUT",
                                  );
                                  await refresh();
                                  notify("Product disabled");
                                } catch (e) {
                                  notify(e.message);
                                }
                              }}
                            >
                              Disable
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                    {!detail[tab.toLowerCase()].length && (
                      <tr>
                        <td colSpan="6">No {tab.toLowerCase()} yet.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
      {tab === "Orders" && (
        <>
          <p className="subtle">
            Showing the latest 200 orders. Paid sales are read-only.
          </p>
          <div className="table-wrap admin-detail-table">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Items</th>
                  <th>Total</th>
                  <th>Payment</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {detail.orders.map((order) => (
                  <tr key={order.id}>
                    <td>{date(order.timestamp)}</td>
                    <td>
                      {order.items_json
                        .map((item) => `${item.name} × ${item.quantity}`)
                        .join(", ")}
                    </td>
                    <td>{money(order.total, business.currency)}</td>
                    <td>{order.payment_method}</td>
                    <td>
                      <Badge>{order.status}</Badge>
                    </td>
                    <td>
                      {order.status === "pending" &&
                        order.payment_method === "card" && (
                          <button
                            className="text-button danger"
                            disabled={saving}
                            onClick={() => failPendingOrder(order)}
                          >
                            Reconcile
                          </button>
                        )}
                    </td>
                  </tr>
                ))}
                {!detail.orders.length && (
                  <tr>
                    <td colSpan="6">No orders recorded.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
      {tab === "Payments" && (
        <>
          <h3>License payments</h3>
          <div className="table-wrap admin-detail-table">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Module</th>
                  <th>Amount</th>
                  <th>Expires</th>
                </tr>
              </thead>
              <tbody>
                {detail.payments.map((payment) => (
                  <tr key={payment.id}>
                    <td>{date(payment.paid_at)}</td>
                    <td>{payment.module}</td>
                    <td>{money(payment.amount, business.currency)}</td>
                    <td>{date(payment.expires_at)}</td>
                  </tr>
                ))}
                {!detail.payments.length && (
                  <tr>
                    <td colSpan="4">No recorded payments.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}
