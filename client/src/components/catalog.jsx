import React, { useState } from "react";
import {
  Tag,
  Search,
  Plus,
  Check,
  ArrowRight,
  ChevronRight,
} from "lucide-react";
import { money } from "../utils.js";
import { api } from "../storage.js";
import { Badge, Empty, Field, Modal, PageHead, ProductArt } from "./ui.jsx";

export function Products({ products, user, reload, notify }) {
  const [edit, setEdit] = useState(null),
    [search, setSearch] = useState(""),
    [busy, setBusy] = useState(false);
  async function save(e) {
    e.preventDefault();
    setBusy(true);
    const f = Object.fromEntries(new FormData(e.target));
    try {
      await api(
        edit.id ? "/products/" + edit.id : "/products",
        {
          name: f.name,
          category: f.category,
          price: Math.round(Number(f.price) * 100),
          stock: f.stock === "" ? null : Number(f.stock),
          image: f.image || null,
          enabled: f.enabled === "on",
        },
        edit.id ? "PUT" : "POST",
      );
      setEdit(null);
      notify("Product saved");
      reload();
    } catch (e) {
      notify(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageHead
        title="Your product catalog"
        description="The details that keep your business moving."
      >
        <button className="primary" onClick={() => setEdit({ enabled: true })}>
          <Plus size={17} /> Add product
        </button>
      </PageHead>
      <div className="panel">
        <div className="panel-toolbar">
          <div className="search">
            <Search size={18} />
            <input
              placeholder="Search your catalog…"
              aria-label="Search catalog"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <span className="subtle">{products.length} products</span>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Product</th>
                <th>Category</th>
                <th>Price</th>
                <th>Stock</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {products
                .filter((p) =>
                  p.name.toLowerCase().includes(search.toLowerCase()),
                )
                .map((p) => (
                  <tr key={p.id}>
                    <td className="product-cell">
                      <ProductArt p={p} />
                      <strong>{p.name}</strong>
                    </td>
                    <td>{p.category}</td>
                    <td>{money(p.price, user.currency)}</td>
                    <td>{p.stock ?? "Untracked"}</td>
                    <td>
                      <Badge>{p.enabled ? "active" : "disabled"}</Badge>
                    </td>
                    <td>
                      <button
                        className="text-button"
                        onClick={() => setEdit(p)}
                      >
                        Edit <ChevronRight size={15} />
                      </button>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
        {!products.length && (
          <Empty
            title="Build your catalog"
            text="Add your first product to start selling."
          />
        )}
      </div>
      {edit && (
        <Modal
          title={edit.id ? "Edit product" : "Add a product"}
          close={() => setEdit(null)}
        >
          <form onSubmit={save}>
            <Field label="Product name">
              <input
                name="name"
                defaultValue={edit.name}
                required
                maxLength="120"
              />
            </Field>
            <div className="form-row">
              <Field label="Category">
                <input
                  name="category"
                  defaultValue={edit.category}
                  required
                  maxLength="80"
                />
              </Field>
              <Field label={`Price (${user.currency})`}>
                <input
                  name="price"
                  type="number"
                  min="0"
                  max="1000000"
                  step="0.01"
                  defaultValue={
                    edit.price === undefined ? "" : edit.price / 100
                  }
                  required
                />
              </Field>
            </div>
            <Field label="Stock quantity · blank to leave untracked">
              <input
                name="stock"
                type="number"
                min="0"
                max="1000000"
                defaultValue={edit.stock ?? ""}
              />
            </Field>
            <Field label="Product image URL · optional">
              <input
                name="image"
                type="url"
                placeholder="https://…"
                defaultValue={edit.image || ""}
              />
            </Field>
            <label className="checkbox">
              <input
                type="checkbox"
                name="enabled"
                defaultChecked={edit.enabled}
              />
              Available for sale
            </label>
            <button className="primary full" disabled={busy}>
              Save product <Check size={17} />
            </button>
          </form>
        </Modal>
      )}
    </>
  );
}

export function Promotions({ promos, user, reload, notify }) {
  const [edit, setEdit] = useState(null),
    [type, setType] = useState("percent"),
    [busy, setBusy] = useState(false);
  async function save(e) {
    e.preventDefault();
    setBusy(true);
    const f = Object.fromEntries(new FormData(e.target));
    try {
      await api(
        edit.id ? "/promotions/" + edit.id : "/promotions",
        {
          name: f.name,
          type,
          value:
            type === "fixed"
              ? Math.round(Number(f.value) * 100)
              : Number(f.value),
          active: f.active === "on",
        },
        edit.id ? "PUT" : "POST",
      );
      setEdit(null);
      reload();
      notify("Promotion saved");
    } catch (e) {
      notify(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function remove(promotion) {
    if (
      !window.confirm(`Permanently remove the "${promotion.name}" promotion?`)
    )
      return;
    setBusy(true);
    try {
      await api("/promotions/" + promotion.id, {}, "DELETE");
      await reload();
      notify("Promotion removed");
    } catch (e) {
      notify(e.message);
    } finally {
      setBusy(false);
    }
  }
  function open(p) {
    setType(p.type || "percent");
    setEdit(p);
  }
  return (
    <>
      <PageHead
        title="A reason to come back"
        description="Simple promotions, ready for your next sale."
      >
        <button className="primary" onClick={() => open({ active: true })}>
          <Plus size={17} /> Create promotion
        </button>
      </PageHead>
      <div className="promo-grid">
        {promos.map((p) => (
          <div className="promo-card" key={p.id}>
            <div>
              <span className="promo-icon">
                <Tag />
              </span>
              <Badge>{p.active ? "active" : "disabled"}</Badge>
            </div>
            <strong>
              {p.type === "percent"
                ? p.value + "%"
                : money(p.value, user.currency)}{" "}
              off
            </strong>
            <h3>{p.name}</h3>
            <p>
              {p.type === "percent"
                ? "Percentage discount"
                : "Fixed amount discount"}{" "}
              · One per order
            </p>
            <div className="promo-actions">
              <button
                className="text-button"
                disabled={busy}
                onClick={() => open(p)}
              >
                Edit promotion <ArrowRight size={16} />
              </button>
              <button
                className="text-button danger"
                disabled={busy}
                onClick={() => remove(p)}
              >
                Remove
              </button>
            </div>
          </div>
        ))}
      </div>
      {!promos.length && (
        <Empty
          title="Make your first offer"
          text="Create a percentage or fixed amount promotion."
        />
      )}
      {edit && (
        <Modal title="Promotion details" close={() => setEdit(null)}>
          <form onSubmit={save}>
            <Field label="Promotion name">
              <input
                name="name"
                required
                defaultValue={edit.name}
                maxLength="100"
              />
            </Field>
            <Field label="Discount type">
              <select value={type} onChange={(e) => setType(e.target.value)}>
                <option value="percent">Percentage</option>
                <option value="fixed">Fixed amount</option>
              </select>
            </Field>
            <Field
              label={
                type === "percent"
                  ? "Percentage (0–100)"
                  : `Amount (${user.currency})`
              }
            >
              <input
                key={type}
                name="value"
                type="number"
                min="0"
                max={type === "percent" ? 100 : 1000000}
                step={type === "percent" ? 1 : ".01"}
                defaultValue={
                  edit.value === undefined
                    ? ""
                    : type === "fixed"
                      ? edit.value / 100
                      : edit.value
                }
                required
              />
            </Field>
            <label className="checkbox">
              <input
                name="active"
                type="checkbox"
                defaultChecked={edit.active}
              />
              Active promotion
            </label>
            <button className="primary full" disabled={busy}>
              Save promotion <Check size={17} />
            </button>
          </form>
        </Modal>
      )}
    </>
  );
}
