import React, { useState } from "react";
import {
  ShoppingBag,
  Package,
  Receipt,
  Search,
  Plus,
  Minus,
  X,
  Check,
  ArrowRight,
  Store,
  CreditCard,
  Banknote,
} from "lucide-react";
import { money, date } from "../utils.js";
import { api, queue } from "../storage.js";
import { ReceiptModal } from "./orders.jsx";
import {
  Badge,
  Empty,
  Field,
  Metric,
  Modal,
  PageHead,
  ProductArt,
} from "./ui.jsx";

export function Overview({ user, orders, products, setPage }) {
  const today = orders.filter(
      (o) =>
        o.status === "paid" &&
        new Date(o.timestamp).toDateString() === new Date().toDateString(),
    ),
    sum = today.reduce((a, o) => a + o.total, 0),
    low = products.filter((p) => p.enabled && p.stock !== null && p.stock < 10);
  return (
    <>
      <PageHead
        title="A clear view of your day"
        description={new Date().toLocaleDateString(undefined, {
          weekday: "long",
          month: "long",
          day: "numeric",
        })}
      >
        <button className="primary" onClick={() => setPage("Point of sale")}>
          <Plus size={17} /> New sale
        </button>
      </PageHead>
      <div className="welcome-band">
        <div>
          <span>GOOD BUSINESS STARTS HERE</span>
          <h2>Ready when you are.</h2>
          <p>Your products, orders and daily totals, all in one place.</p>
        </div>
        <div className="welcome-mark">
          <Store size={58} />
        </div>
      </div>
      <div className="metric-grid">
        <Metric
          label="Today's sales"
          value={money(sum, user.currency)}
          sub="Paid orders today"
          icon={Banknote}
        />
        <Metric
          label="Orders today"
          value={today.length}
          sub="Completed transactions"
          icon={Receipt}
        />
        <Metric
          label="Average order"
          value={money(
            today.length ? Math.round(sum / today.length) : 0,
            user.currency,
          )}
          sub="Today's average basket"
          icon={ShoppingBag}
        />
        <Metric
          label="Active products"
          value={products.filter((p) => p.enabled).length}
          sub={`${low.length} products running low`}
          icon={Package}
        />
      </div>
      <div className="overview-grid">
        <section className="panel">
          <div className="panel-head">
            <h3>Recent activity</h3>
            <button className="text-button" onClick={() => setPage("Orders")}>
              View orders <ArrowRight size={15} />
            </button>
          </div>
          {orders.length ? (
            <table>
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Payment</th>
                  <th>Status</th>
                  <th className="right">Total</th>
                </tr>
              </thead>
              <tbody>
                {orders.slice(0, 6).map((o) => (
                  <tr key={o.id}>
                    <td>
                      <strong>#{o.id.slice(0, 8)}</strong>
                      <small>{date(o.timestamp)}</small>
                    </td>
                    <td>{o.payment_method}</td>
                    <td>
                      <Badge>{o.status}</Badge>
                    </td>
                    <td className="right">{money(o.total, user.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Empty
              title="Your first sale is waiting"
              text="Completed orders will appear here."
            />
          )}
        </section>
        <section className="panel">
          <div className="panel-head">
            <h3>Stock watch</h3>
            <Package size={18} />
          </div>
          {low.length ? (
            low.slice(0, 6).map((p) => (
              <div className="stock-row" key={p.id}>
                <ProductArt p={p} />
                <div>
                  <strong>{p.name}</strong>
                  <small>{p.category}</small>
                </div>
                <span className="stock-count">{p.stock} left</span>
              </div>
            ))
          ) : (
            <Empty
              title="Looking good"
              text="No active products below 10 units."
            />
          )}
          <button
            className="secondary full"
            onClick={() => setPage("Products")}
          >
            Manage products <ArrowRight size={16} />
          </button>
        </section>
      </div>
    </>
  );
}

export function POS({ user, products, promos, online, notify, done, table }) {
  const [search, setSearch] = useState(""),
    [category, setCategory] = useState("All products"),
    [cart, setCart] = useState([]),
    [promo, setPromo] = useState(""),
    [checkout, setCheckout] = useState(false),
    [method, setMethod] = useState("cash"),
    [cash, setCash] = useState(""),
    [busy, setBusy] = useState(false),
    [receipt, setReceipt] = useState(null),
    [drawer, setDrawer] = useState(false),
    [clientId, setClientId] = useState(crypto.randomUUID());
  const categories = [
      "All products",
      ...new Set(products.filter((p) => p.enabled).map((p) => p.category)),
    ],
    list = products.filter(
      (p) =>
        p.enabled &&
        (category === "All products" || p.category === category) &&
        p.name.toLowerCase().includes(search.toLowerCase()),
    );
  const pr = promos.find((p) => p.id === promo && p.active),
    subtotal = cart.reduce((s, i) => s + i.price * i.quantity, 0),
    discount = pr
      ? Math.min(
          subtotal,
          pr.type === "percent"
            ? Math.round((subtotal * pr.value) / 100)
            : pr.value,
        )
      : 0,
    total = subtotal - discount;
  const change = Math.round(Number(cash || 0) * 100) - total;
  function add(p) {
    if (p.stock === 0) {
      notify("This product is out of stock");
      return;
    }
    setCart((c) => {
      const item = c.find((i) => i.id === p.id);
      if (item && p.stock !== null && item.quantity >= p.stock) {
        notify("Stock limit reached");
        return c;
      }
      return item
        ? c.map((i) => (i.id === p.id ? { ...i, quantity: i.quantity + 1 } : i))
        : [...c, { ...p, quantity: 1 }];
    });
  }
  function qty(id, delta) {
    setCart((c) =>
      c
        .map((i) =>
          i.id === id
            ? {
                ...i,
                quantity: Math.min(
                  i.stock === null ? 1000 : i.stock,
                  i.quantity + delta,
                ),
              }
            : i,
        )
        .filter((i) => i.quantity > 0),
    );
  }
  async function charge() {
    if (busy) return;
    if (method === "cash" && change < 0) {
      notify("Cash received is below the total");
      return;
    }
    setBusy(true);
    const payload = {
      client_id: clientId,
      items: cart.map((i) => ({ id: i.id, quantity: i.quantity })),
      promo_id: promo || null,
      payment_method: method,
      cash_received: method === "cash" ? Math.round(Number(cash) * 100) : null,
      table_id: table?.id || null,
    };
    try {
      if (!online) {
        if (table)
          throw new Error(
            "Dine-in table orders require an internet connection",
          );
        if (method !== "cash")
          throw new Error("Card payments require an internet connection");
        const preview = {
          id: clientId,
          timestamp: new Date().toISOString(),
          items_json: cart,
          subtotal,
          discount_amount: discount,
          total,
          payment_method: "cash",
          cash_received: payload.cash_received,
          status: "offline estimate",
        };
        await queue.put({
          client_id: clientId,
          user_id: user.id,
          payload,
          preview,
        });
        setReceipt(preview);
        notify("Cash order queued. Server confirmation is pending.");
      } else {
        const o = await api("/orders", payload);
        if (o.checkout_url) {
          location.href = o.checkout_url;
          return;
        }
        if (o.status === "failed")
          throw new Error("Payment failed. Start a new order.");
        setReceipt(o);
      }
      setCart([]);
      setPromo("");
      setCash("");
      setCheckout(false);
      setClientId(crypto.randomUUID());
      await done();
    } catch (e) {
      notify(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageHead
        title={table ? `Dine-in · ${table.label}` : "Point of sale"}
        description={
          table
            ? "Menu items are sent to the kitchen after cash checkout."
            : "A smooth checkout. A happier customer."
        }
      >
        <span className="subtle">
          {products.filter((p) => p.enabled).length} products in your catalog
        </span>
      </PageHead>
      <div className="pos-layout">
        <section>
          <div className="search">
            <Search size={19} />
            <input
              aria-label="Search products"
              placeholder="Find a product by name…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <span>SEARCH</span>
          </div>
          <div className="category-tabs">
            {categories.map((c) => (
              <button
                key={c}
                className={category === c ? "active" : ""}
                onClick={() => setCategory(c)}
              >
                {c}
              </button>
            ))}
          </div>
          <div className="product-grid">
            {list.map((p) => (
              <button
                className={"product-card " + (p.stock === 0 ? "sold-out" : "")}
                key={p.id}
                onClick={() => add(p)}
              >
                <ProductArt p={p} />
                <div>
                  <small>{p.category}</small>
                  <h3>{p.name}</h3>
                  <div>
                    <strong>{money(p.price, user.currency)}</strong>
                    <span>
                      {p.stock === null ? "In stock" : `${p.stock} left`}
                    </span>
                  </div>
                </div>
              </button>
            ))}
          </div>
          {!list.length && (
            <Empty
              title="No products found"
              text="Add products to your catalog or try another search."
            />
          )}
        </section>
        <aside className={"cart-panel " + (drawer ? "drawer-open" : "")}>
          <div className="cart-head">
            <div>
              <h3>Current order</h3>
              <small>{cart.reduce((s, i) => s + i.quantity, 0)} items</small>
            </div>
            <button
              className="text-button"
              onClick={() => {
                setCart([]);
                setClientId(crypto.randomUUID());
              }}
            >
              Clear
            </button>
            <button
              className="icon-button mobile-only"
              onClick={() => setDrawer(false)}
              aria-label="Close cart"
            >
              <X />
            </button>
          </div>
          <div className="cart-items">
            {!cart.length ? (
              <Empty
                title="Start something good"
                text="Choose a product to begin an order."
              />
            ) : (
              cart.map((i) => (
                <div className="cart-item" key={i.id}>
                  <div>
                    <strong>{i.name}</strong>
                    <small>{money(i.price, user.currency)} each</small>
                    <div className="stepper">
                      <button
                        aria-label={`Remove one ${i.name}`}
                        onClick={() => qty(i.id, -1)}
                      >
                        <Minus size={13} />
                      </button>
                      <span>{i.quantity}</span>
                      <button
                        aria-label={`Add one ${i.name}`}
                        onClick={() => qty(i.id, 1)}
                      >
                        <Plus size={13} />
                      </button>
                    </div>
                  </div>
                  <strong>{money(i.price * i.quantity, user.currency)}</strong>
                </div>
              ))
            )}
          </div>
          <div className="cart-totals">
            <Field label="Promotion">
              <select value={promo} onChange={(e) => setPromo(e.target.value)}>
                <option value="">No promotion</option>
                {promos
                  .filter((p) => p.active)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </select>
            </Field>
            <div>
              <span>Subtotal</span>
              <strong>{money(subtotal, user.currency)}</strong>
            </div>
            <div>
              <span>Discount</span>
              <strong className="accent">
                −{money(discount, user.currency)}
              </strong>
            </div>
            <div className="grand-total">
              <span>Total</span>
              <strong>{money(total, user.currency)}</strong>
            </div>
            <button
              className="primary full"
              disabled={!cart.length}
              onClick={() => setCheckout(true)}
            >
              Charge {money(total, user.currency)}
              <ArrowRight size={17} />
            </button>
            <small className="cart-note">
              {online
                ? "Final total verified at checkout"
                : "Offline total is an estimate until synced"}
            </small>
          </div>
        </aside>
      </div>
      <button className="mobile-cart primary" onClick={() => setDrawer(true)}>
        <ShoppingBag size={18} /> Open cart · {money(total, user.currency)}
      </button>
      {checkout && (
        <Modal
          title="Complete your sale"
          close={() => !busy && setCheckout(false)}
        >
          <p className="checkout-total">{money(total, user.currency)}</p>
          <div className="method-tabs">
            <button
              className={method === "cash" ? "active" : ""}
              onClick={() => setMethod("cash")}
            >
              <Banknote /> Cash
            </button>
            {!table && (
              <button
                disabled={!online}
                className={method === "card" ? "active" : ""}
                onClick={() => setMethod("card")}
              >
                <CreditCard /> Card
              </button>
            )}
          </div>
          {method === "cash" ? (
            <>
              <Field label="Cash received">
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  autoFocus
                  value={cash}
                  onChange={(e) => setCash(e.target.value)}
                />
              </Field>
              <div className="change">
                <span>Change due</span>
                <strong>{money(Math.max(0, change), user.currency)}</strong>
              </div>
            </>
          ) : (
            <p className="subtle">
              Continue to Stripe's secure payment page. The order is marked paid
              after server confirmation.
            </p>
          )}
          <button
            className="primary full"
            disabled={
              busy || (method === "cash" && (cash === "" || change < 0))
            }
            onClick={charge}
          >
            {busy
              ? "Processing…"
              : method === "cash"
                ? "Confirm cash payment"
                : "Continue to card payment"}
            <Check size={17} />
          </button>
        </Modal>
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
