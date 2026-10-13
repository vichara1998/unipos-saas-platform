import React, { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  LayoutDashboard,
  ShoppingBag,
  Package,
  Tag,
  Receipt,
  Settings,
  LogOut,
  Sun,
  Moon,
  Search,
  Plus,
  Minus,
  X,
  Check,
  ArrowRight,
  ChevronRight,
  ShieldCheck,
  WifiOff,
  RefreshCw,
  Store,
  Users,
  CreditCard,
  Banknote,
  Menu,
  Printer,
  Mail,
  Download,
} from "lucide-react";
import { registerSW } from "virtual:pwa-register";
import { api, cache, queue } from "./storage";
import "./styles.css";
registerSW({ immediate: true });
const nav = [
  ["Overview", LayoutDashboard],
  ["Point of sale", ShoppingBag],
  ["Products", Package],
  ["Promotions", Tag],
  ["Orders", Receipt],
  ["Account", Settings],
];
const money = (n, c = "LKR") =>
  new Intl.NumberFormat("en", { style: "currency", currency: c }).format(
    n / 100,
  );
const date = (d) =>
  d
    ? new Date(d).toLocaleDateString(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
      })
    : "—";
const active = (u) =>
  u?.status === "active" && new Date(u.license_expiry) > new Date();
function App() {
  const isAdmin = location.pathname.startsWith("/superadmin");
  const [theme, setTheme] = useState(localStorage.getItem("theme") || "light");
  const [user, setUser] = useState(null),
    [loading, setLoading] = useState(true),
    [page, setPage] = useState(isAdmin ? "Businesses" : "Overview"),
    [toast, setToast] = useState(""),
    [online, setOnline] = useState(navigator.onLine),
    [mobile, setMobile] = useState(false);
  const [products, setProducts] = useState([]),
    [promos, setPromos] = useState([]),
    [orders, setOrders] = useState([]),
    [businesses, setBusinesses] = useState([]),
    [stats, setStats] = useState(null),
    [pending, setPending] = useState([]),
    [busy, setBusy] = useState(false);
  const notify = (m) => {
    setToast(m);
    setTimeout(() => setToast(""), 5500);
  };
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("theme", theme);
  }, [theme]);
  useEffect(() => {
    const f = () => setOnline(navigator.onLine);
    window.addEventListener("online", f);
    window.addEventListener("offline", f);
    return () => {
      window.removeEventListener("online", f);
      window.removeEventListener("offline", f);
    };
  }, []);
  async function load(u = user) {
    if (!u) return;
    try {
      if (isAdmin) {
        const [b, s] = await Promise.all([
          api("/admin/businesses"),
          api("/admin/revenue"),
        ]);
        setBusinesses(b);
        setStats(s);
      } else {
        const a = await api("/account");
        setUser(a);
        await cache.set("account", a);
        if (active(a)) {
          const [p, pr, o] = await Promise.all([
            api("/products"),
            api("/promotions"),
            api("/orders"),
          ]);
          setProducts(p);
          setPromos(pr);
          setOrders(o);
          await cache.set("catalog:" + a.id, { products: p, promos: pr });
        }
        setPending(await queue.all(a.id));
      }
    } catch (e) {
      if (e.status === 401) {
        setUser(null);
        await cache.clear();
      }
      notify(e.message);
    }
  }
  useEffect(() => {
    (async () => {
      try {
        const u = await api(isAdmin ? "/admin/me" : "/account");
        setUser(u);
        await load(u);
      } catch (e) {
        if (e.network && !isAdmin) {
          const u = await cache.get("account");
          if (u && active(u)) {
            setUser(u);
            const c = await cache.get("catalog:" + u.id);
            setProducts(c?.products || []);
            setPromos(c?.promos || []);
            setPending(await queue.all(u.id));
          }
        }
      } finally {
        setLoading(false);
      }
    })();
  }, []);
  async function sync() {
    if (!user || isAdmin || !navigator.onLine) return;
    setBusy(true);
    try {
      for (const q of await queue.all(user.id)) {
        if (q.error) continue;
        try {
          const o = await api("/orders", q.payload);
          if (o.total !== q.preview.total) {
            await queue.put({
              ...q,
              error: `Synced at current prices. Server total ${money(o.total, user.currency)} differs from offline estimate ${money(q.preview.total, user.currency)}. Receipt ${o.id}. Reconcile cash.`,
            });
          } else await queue.remove(q.client_id);
        } catch (e) {
          if (e.network) break;
          await queue.put({ ...q, error: e.message });
        }
      }
      await load();
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (online && user && !isAdmin) sync();
  }, [online, user?.id]);
  async function logout() {
    if (!online) {
      notify("Connect to the internet to revoke this device session securely.");
      return;
    }
    try {
      await api(isAdmin ? "/admin/logout" : "/auth/logout", {});
      await cache.clear();
      setUser(null);
      setProducts([]);
      setPromos([]);
      setOrders([]);
      setPending([]);
    } catch (e) {
      notify(e.message);
    }
  }
  const toggle = () => setTheme((t) => (t === "light" ? "dark" : "light"));
  if (loading)
    return (
      <div className="loading">
        <Logo />
        <p>Opening your workspace…</p>
      </div>
    );
  if (!user)
    return (
      <>
        <button
          className="theme-float icon-button"
          onClick={toggle}
          aria-label="Change theme"
        >
          {theme === "light" ? <Moon /> : <Sun />}
        </button>
        <Auth
          admin={isAdmin}
          onLogin={async (u) => {
            await cache.clear();
            setUser(u);
            await load(u);
          }}
          notify={notify}
        />
        {toast && (
          <div role="status" className="toast">
            {toast}
          </div>
        )}
      </>
    );
  const adminNav = [
    ["Businesses", Store],
    ["Revenue", CreditCard],
  ];
  return (
    <div className="shell">
      <aside className={"sidebar " + (mobile ? "open" : "")}>
        <Logo />
        <div className="workspace">
          <div className="workspace-icon">
            <Store size={19} />
          </div>
          <div>
            <strong>
              {isAdmin ? "Mindaura International" : user.business_name}
            </strong>
            <span>
              {isAdmin ? "Super admin workspace" : "Business workspace"}
            </span>
          </div>
        </div>
        <div className="nav-caption">WORKSPACE</div>
        <nav>
          {(isAdmin ? adminNav : nav).map(([n, I]) => (
            <button
              key={n}
              className={page === n ? "selected" : ""}
              onClick={() => {
                setPage(n);
                setMobile(false);
              }}
            >
              <I size={19} />
              {n}
              {page === n && <span className="nav-dot" />}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="help-card">
            <ShieldCheck size={20} />
            <strong>
              {isAdmin ? "Owner access" : "Your business, protected"}
            </strong>
            <p>
              {isAdmin
                ? "Separate administrator session"
                : `License ${active(user) ? "active until " + date(user.license_expiry) : "requires renewal"}`}
            </p>
          </div>
          <button className="profile" onClick={logout}>
            <span className="avatar">{user.email?.[0]?.toUpperCase()}</span>
            <span>
              <strong>{isAdmin ? "Administrator" : "Business owner"}</strong>
              <small>{user.email}</small>
            </span>
            <LogOut size={17} />
          </button>
        </div>
      </aside>
      <main>
        <header className="topbar">
          <button
            className="icon-button mobile-only"
            onClick={() => setMobile(!mobile)}
            aria-label="Open navigation"
          >
            <Menu />
          </button>
          <div className="breadcrumb">
            Workspace <ChevronRight size={15} />
            <strong>{page}</strong>
          </div>
          <div className="header-actions">
            <span className={"connection " + (!online ? "offline" : "")}>
              <i />
              {online ? "Connected" : "Offline"}
            </span>
            <button
              className="icon-button"
              onClick={toggle}
              aria-label="Change theme"
            >
              {theme === "light" ? <Moon size={19} /> : <Sun size={19} />}
            </button>
            <span className="avatar small">
              {user.email?.[0]?.toUpperCase()}
            </span>
          </div>
        </header>
        <div className="content">
          {!isAdmin && !active(user) && (
            <div className="banner">
              <ShieldCheck size={20} />
              <span>
                Approval received. Renew or purchase your annual license to open
                the POS.
              </span>
              <button onClick={() => setPage("Account")}>
                Manage license <ArrowRight size={16} />
              </button>
            </div>
          )}
          {!online && (
            <div className="banner amber">
              <WifiOff size={18} />
              <span>
                Offline cash orders are queued. Final stock, prices, and license
                are checked when you reconnect.
              </span>
            </div>
          )}
          {pending.length > 0 && (
            <div className="banner amber">
              <RefreshCw size={18} />
              <span>
                {pending.length} offline order(s) awaiting sync or review.
              </span>
              <button disabled={!online || busy} onClick={sync}>
                Sync now
              </button>
            </div>
          )}
          {isAdmin ? (
            <Admin
              page={page}
              businesses={businesses}
              stats={stats}
              reload={load}
              notify={notify}
            />
          ) : page === "Account" ? (
            <Account user={user} notify={notify} />
          ) : !active(user) ? (
            <Empty
              title="Your workspace is ready"
              text="Activate your annual license from Account settings to start selling."
            />
          ) : page === "Overview" ? (
            <Overview
              user={user}
              orders={orders}
              products={products}
              setPage={setPage}
            />
          ) : page === "Point of sale" ? (
            <POS
              user={user}
              products={products}
              promos={promos}
              online={online}
              notify={notify}
              done={load}
            />
          ) : page === "Products" ? (
            <Products
              products={products}
              user={user}
              reload={load}
              notify={notify}
            />
          ) : page === "Promotions" ? (
            <Promotions
              promos={promos}
              user={user}
              reload={load}
              notify={notify}
            />
          ) : (
            <Orders
              orders={orders}
              pending={pending}
              user={user}
              reload={load}
              notify={notify}
            />
          )}
        </div>
        <footer>
          UniPOS <span>Made for the way you work.</span>
          <span>{new Date().getFullYear()} · Mindaura International</span>
        </footer>
      </main>
      {toast && (
        <div role="status" className="toast">
          {toast}
        </div>
      )}
    </div>
  );
}
function Logo() {
  return (
    <div className="logo">
      <img src="/icon.svg" alt="" />
      <span>
        Uni<span>POS</span>
        <small>YOUR BUSINESS, IN ORDER</small>
      </span>
    </div>
  );
}
function Auth({ admin, onLogin, notify }) {
  const action = new URLSearchParams(location.search).get("action");
  const [mode, setMode] = useState(
      action === "reset" || action === "activate" ? "password" : "login",
    ),
    [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    const f = Object.fromEntries(new FormData(e.target));
    try {
      if (mode === "register") {
        const r = await api("/auth/register", {
          ...f,
          terms: f.terms === "on",
        });
        notify(r.message);
        setMode("login");
      } else if (mode === "forgot") {
        notify((await api("/auth/forgot", { email: f.email })).message);
      } else if (mode === "password") {
        notify(
          (
            await api("/auth/password", {
              password: f.password,
              token: location.hash.slice(1),
              purpose: action,
            })
          ).message,
        );
        history.replaceState({}, "", location.pathname);
        setMode("login");
      } else {
        onLogin(await api(admin ? "/admin/login" : "/auth/login", f));
      }
    } catch (e) {
      notify(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="auth-layout">
      <section className="auth-story">
        <Logo />
        <div>
          <span className="eyebrow">
            A LITTLE LESS ADMIN. A LOT MORE BUSINESS.
          </span>
          <h1>
            A good day starts
            <br />
            with everything
            <br />
            in order.
          </h1>
          <p>
            From the first sale to the last receipt.
            <br />
            One thoughtful workspace for your business.
          </p>
          <div className="story-slip">
            <span>YOUR DAILY ROUTINE, SIMPLIFIED</span>
            <div>
              <Check /> Sell with confidence
            </div>
            <div>
              <Check /> Keep stock in sight
            </div>
            <div>
              <Check /> Make every receipt count
            </div>
          </div>
        </div>
        <small>Mindaura International · UniPOS</small>
      </section>
      <section className="auth-form">
        <div className="auth-card">
          <span className="eyebrow">
            {admin ? "OWNER WORKSPACE" : "WELCOME TO UNIPOS"}
          </span>
          <h2>
            {mode === "register"
              ? "Let’s meet your business"
              : mode === "forgot"
                ? "Reset your password"
                : mode === "password"
                  ? "Set your password"
                  : admin
                    ? "Administrator sign in"
                    : "Welcome back"}
          </h2>
          <p>
            {mode === "register"
              ? "Access begins with approval from our team."
              : mode === "password"
                ? "Choose a password with at least 12 characters."
                : "Sign in to pick up where you left off."}
          </p>
          <form onSubmit={submit}>
            {mode !== "password" && (
              <Field label="Business email">
                <input
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  placeholder="you@business.com"
                />
              </Field>
            )}
            {mode === "register" && (
              <>
                <Field label="Business name">
                  <input
                    name="business_name"
                    required
                    minLength="2"
                    maxLength="120"
                    placeholder="Your business name"
                  />
                </Field>
                <Field label="Account currency">
                  <select name="currency">
                    <option value="LKR">Sri Lankan Rupee (LKR)</option>
                    <option value="USD">US Dollar (USD)</option>
                  </select>
                </Field>
                <label className="checkbox">
                  <input type="checkbox" name="terms" required />I agree to the{" "}
                  <a href="/terms" target="_blank" rel="noreferrer">
                    Terms
                  </a>{" "}
                  and{" "}
                  <a href="/privacy" target="_blank" rel="noreferrer">
                    Privacy Policy
                  </a>
                  .
                </label>
              </>
            )}
            {["login", "password"].includes(mode) && (
              <Field label="Password">
                <input
                  name="password"
                  type="password"
                  required
                  minLength={mode === "password" ? 12 : 1}
                  maxLength="72"
                  autoComplete={
                    mode === "password" ? "new-password" : "current-password"
                  }
                />
              </Field>
            )}
            <button className="primary full" disabled={busy}>
              {busy
                ? "Please wait…"
                : mode === "register"
                  ? "Request access"
                  : mode === "forgot"
                    ? "Send reset link"
                    : mode === "password"
                      ? "Save password"
                      : "Sign in"}
              <ArrowRight size={18} />
            </button>
          </form>
          {!admin && (
            <div className="auth-links">
              <button
                onClick={() =>
                  setMode(mode === "register" ? "login" : "register")
                }
              >
                {mode === "register"
                  ? "Already have an account? Sign in"
                  : "New here? Request an account"}
              </button>
              <button
                onClick={() => setMode(mode === "forgot" ? "login" : "forgot")}
              >
                {mode === "forgot" ? "Back to sign in" : "Forgot password?"}
              </button>
            </div>
          )}
          <div className="secure-note">
            <ShieldCheck size={15} />{" "}
            {admin
              ? "Protected administrator access"
              : "Private workspace · Approval required"}
          </div>
        </div>
      </section>
    </div>
  );
}
function Field({ label, children }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}
function PageHead({ title, description, children }) {
  return (
    <div className="page-head">
      <div>
        <span className="eyebrow">YOUR WORKSPACE</span>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      <div>{children}</div>
    </div>
  );
}
function Empty({ title, text }) {
  return (
    <div className="empty">
      <ShoppingBag size={35} />
      <h3>{title}</h3>
      <p>{text}</p>
    </div>
  );
}
function Modal({ title, children, close, className = "" }) {
  useEffect(() => {
    const f = (e) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("keydown", f);
    return () => document.removeEventListener("keydown", f);
  }, []);
  return (
    <div className="overlay" onClick={close}>
      <section
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={"modal " + className}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <h2>{title}</h2>
          <button
            className="icon-button"
            onClick={close}
            aria-label="Close dialog"
          >
            <X />
          </button>
        </div>
        {children}
      </section>
    </div>
  );
}
function Overview({ user, orders, products, setPage }) {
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
function Metric({ label, value, sub, icon: I }) {
  return (
    <div className="metric">
      <div>
        <span>{label}</span>
        <I size={19} />
      </div>
      <strong>{value}</strong>
      <small>{sub}</small>
    </div>
  );
}
function Badge({ children }) {
  return (
    <span
      className={
        "badge " +
        (["active", "paid", "approved"].includes(children)
          ? "green"
          : ["pending", "expired"].includes(children)
            ? "yellow"
            : "")
      }
    >
      {children}
    </span>
  );
}
function ProductArt({ p }) {
  const classes = ["pantry", "bakery", "drinks", "general"];
  const c = p.category?.toLowerCase();
  return (
    <div className={"product-art " + (classes.includes(c) ? c : "general")}>
      {p.image ? (
        <img src={p.image} alt={p.name} loading="lazy" />
      ) : (
        <>
          <Package size={32} />
          <span>{p.category}</span>
        </>
      )}
    </div>
  );
}
function POS({ user, products, promos, online, notify, done }) {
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
    };
    try {
      if (!online) {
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
      done();
    } catch (e) {
      notify(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageHead
        title="Point of sale"
        description="A smooth checkout. A happier customer."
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
            <button
              disabled={!online}
              className={method === "card" ? "active" : ""}
              onClick={() => setMethod("card")}
            >
              <CreditCard /> Card
            </button>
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
function Products({ products, user, reload, notify }) {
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
function Promotions({ promos, user, reload, notify }) {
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
            <button className="text-button" onClick={() => open(p)}>
              Edit promotion <ArrowRight size={16} />
            </button>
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
function Orders({ orders, pending, user, reload, notify }) {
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
function ReceiptModal({ order: o, user, close, notify }) {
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
function Account({ user, notify }) {
  const [busy, setBusy] = useState(false);
  async function buy(module) {
    setBusy(true);
    try {
      const r = await api("/billing/checkout", { module });
      location.href = r.url;
    } catch (e) {
      notify(e.message);
      setBusy(false);
    }
  }
  return (
    <>
      <PageHead
        title="Built around your business"
        description="Your account, annual license and optional modules."
      />
      <div className="account-grid">
        <section className="panel account-profile">
          <Store size={28} />
          <h2>{user.business_name}</h2>
          <p>{user.email}</p>
          <dl>
            <dt>Currency</dt>
            <dd>{user.currency}</dd>
            <dt>Account status</dt>
            <dd>
              <Badge>{user.status}</Badge>
            </dd>
            <dt>License expiry</dt>
            <dd>{date(user.license_expiry)}</dd>
            <dt>Base module</dt>
            <dd>General retail</dd>
          </dl>
          <button
            className="primary full"
            disabled={busy}
            onClick={() => buy("base")}
          >
            {active(user) ? "Renew annual license" : "Activate annual license"}
            <ArrowRight size={16} />
          </button>
          <p className="subtle">
            Each successful payment grants 365 days from payment time.
          </p>
        </section>
        <section className="panel">
          <div className="panel-head">
            <h3>Annual module add-ons</h3>
            <Tag size={19} />
          </div>
          {[
            [
              "restaurant",
              "Restaurant",
              "Annual entitlement. Table and kitchen workflows are planned.",
            ],
            [
              "salon",
              "Salon / services",
              "Annual entitlement. Appointment workflows are planned.",
            ],
            [
              "multi_location",
              "Multi-location",
              "Annual entitlement. Branch management is planned.",
            ],
            [
              "extra_users",
              "Extra user accounts",
              "Annual entitlement. Staff invitations are planned.",
            ],
          ].map(([key, title, text]) => (
            <div className="module-row" key={key}>
              <div>
                <h4>{title}</h4>
                <p>{text}</p>
                {user.modules?.find((m) => m.module === key) && (
                  <Badge>active</Badge>
                )}
              </div>
              <button
                className="secondary"
                disabled={busy}
                onClick={() => buy(key)}
              >
                Purchase
              </button>
            </div>
          ))}
          <p className="module-note">
            Annual add-ons are billed separately. Downgrades do not create
            refunds. Add-on billing is implemented; specialized module workflows
            are not included in this MVP.
          </p>
        </section>
      </div>
      <section className="panel">
        <div className="panel-head">
          <h3>Payment history</h3>
        </div>
        <table>
          <thead>
            <tr>
              <th>Module</th>
              <th>Paid</th>
              <th>Expiry</th>
              <th>Amount</th>
            </tr>
          </thead>
          <tbody>
            {user.payments?.map((p, i) => (
              <tr key={i}>
                <td>{p.module}</td>
                <td>{date(p.paid_at)}</td>
                <td>{date(p.expires_at)}</td>
                <td>{money(p.amount, user.currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!user.payments?.length && (
          <Empty
            title="No payments yet"
            text="Your billing receipts will appear here."
          />
        )}
      </section>
    </>
  );
}
function Admin({ page, businesses, stats, reload, notify }) {
  const [filter, setFilter] = useState("all"),
    [search, setSearch] = useState(""),
    [detail, setDetail] = useState(null),
    [detailTab, setDetailTab] = useState("Profile"),
    [action, setAction] = useState(null),
    [busy, setBusy] = useState(false);
  async function openBusiness(business) {
    setBusy(true);
    try {
      setDetail(await api("/admin/businesses/" + business.id + "/workspace"));
      setDetailTab("Profile");
    } catch (e) {
      notify(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function refreshBusiness() {
    if (detail)
      setDetail(
        await api("/admin/businesses/" + detail.business.id + "/workspace"),
      );
    await reload();
  }
  async function execute(e) {
    e.preventDefault();
    setBusy(true);
    const f = Object.fromEntries(new FormData(e.target));
    try {
      await api("/admin/businesses/" + action.business.id + "/action", {
        action: action.kind,
        reason: f.reason || "",
        days: Number(f.days || 365),
      });
      setAction(null);
      notify("Business account updated");
      reload();
    } catch (e) {
      notify(e.message);
    } finally {
      setBusy(false);
    }
  }
  if (page === "Revenue")
    return (
      <>
        <PageHead
          title="Your business at a glance"
          description="Revenue stays separated by account currency."
        />
        <div className="metric-grid">
          <Metric
            label="Active licenses"
            value={
              stats?.licenses.reduce((s, r) => s + r.active_licenses, 0) || 0
            }
            sub="Current approved businesses"
            icon={Users}
          />
          <Metric
            label="Upcoming renewals"
            value={stats?.upcoming || 0}
            sub="Within the next 30 days"
            icon={RefreshCw}
          />
          {stats?.revenue.map((r) => (
            <Metric
              key={r.currency}
              label={`Monthly equivalent · ${r.currency}`}
              value={money(
                Math.round(Number(r.annual_revenue) / 12),
                r.currency,
              )}
              sub="Trailing annual revenue / 12 · not recurring MRR"
              icon={CreditCard}
            />
          ))}
        </div>
        <section className="panel">
          <div className="panel-head">
            <h3>Lifetime license revenue</h3>
          </div>
          {stats?.revenue.map((r) => (
            <div className="module-row" key={r.currency}>
              <strong>{r.currency}</strong>
              <h2>{money(Number(r.lifetime_revenue), r.currency)}</h2>
            </div>
          ))}
          {!stats?.revenue.length && (
            <Empty
              title="Revenue begins here"
              text="Confirmed license payments will appear here."
            />
          )}
        </section>
      </>
    );
  return (
    <>
      <PageHead
        title="Businesses, under your care"
        description="Manage business profiles, catalogs, access, payments, and orders."
      >
        <a className="secondary" href="/api/admin/export">
          <Download size={17} /> Export CSV
        </a>
      </PageHead>
      <div className="metric-grid">
        <Metric
          label="Registered businesses"
          value={businesses.length}
          sub="Latest 1,000 accounts"
          icon={Store}
        />
        <Metric
          label="Awaiting approval"
          value={businesses.filter((b) => b.status === "pending").length}
          sub="Ready for your review"
          icon={Users}
        />
        <Metric
          label="Active licenses"
          value={businesses.filter((b) => b.licensed).length}
          sub="Access enabled"
          icon={ShieldCheck}
        />
        <Metric
          label="Expired licenses"
          value={
            businesses.filter((b) => b.display_status === "expired").length
          }
          sub="Renewal required"
          icon={RefreshCw}
        />
      </div>
      <section className="panel">
        <div className="panel-toolbar">
          <div className="search">
            <Search size={18} />
            <input
              aria-label="Search businesses"
              placeholder="Search business or email…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <select value={filter} onChange={(e) => setFilter(e.target.value)}>
            {[
              "all",
              "pending",
              "active",
              "approved",
              "expired",
              "rejected",
              "suspended",
            ].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Business</th>
                <th>Status</th>
                <th>License expiry</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {businesses
                .filter(
                  (b) =>
                    (filter === "all" || b.display_status === filter) &&
                    (b.business_name + " " + b.email)
                      .toLowerCase()
                      .includes(search.toLowerCase()),
                )
                .map((b) => (
                  <tr key={b.id}>
                    <td>
                      <button
                        className="text-button"
                        disabled={busy}
                        onClick={() => openBusiness(b)}
                      >
                        {b.business_name}
                      </button>
                      <small>{b.email}</small>
                    </td>
                    <td>
                      <Badge>{b.display_status}</Badge>
                    </td>
                    <td>{date(b.license_expiry)}</td>
                    <td>
                      <div className="row-actions">
                        {b.status === "pending" ? (
                          <>
                            <button
                              className="secondary"
                              onClick={() =>
                                setAction({ business: b, kind: "approve" })
                              }
                            >
                              Approve
                            </button>
                            <button
                              className="text-button danger"
                              onClick={() =>
                                setAction({ business: b, kind: "reject" })
                              }
                            >
                              Reject
                            </button>
                          </>
                        ) : ["active", "approved"].includes(b.status) ? (
                          <>
                            <button
                              className="text-button"
                              onClick={() =>
                                setAction({ business: b, kind: "extend" })
                              }
                            >
                              Extend
                            </button>
                            <button
                              className="text-button danger"
                              onClick={() =>
                                setAction({ business: b, kind: "suspend" })
                              }
                            >
                              Suspend
                            </button>
                          </>
                        ) : b.status === "revoked" ? (
                          <button
                            className="text-button"
                            onClick={() =>
                              setAction({ business: b, kind: "reactivate" })
                            }
                          >
                            Reactivate
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </section>
      {action && (
        <Modal
          title={`${action.kind[0].toUpperCase() + action.kind.slice(1)} account`}
          close={() => setAction(null)}
        >
          <p>
            {action.business.business_name} · {action.business.email}
          </p>
          <form onSubmit={execute}>
            {action.kind === "reject" && (
              <Field label="Reason for declining">
                <textarea name="reason" required maxLength="500" />
              </Field>
            )}
            {action.kind === "extend" && (
              <Field label="Additional days">
                <input
                  name="days"
                  type="number"
                  min="1"
                  max="730"
                  defaultValue="365"
                  required
                />
              </Field>
            )}
            {action.kind === "revoke" && (
              <p>All current sessions will be revoked immediately.</p>
            )}
            {action.kind === "suspend" && (
              <p>
                This blocks sign-in immediately and revokes active sessions. You
                can reactivate the business later.
              </p>
            )}
            {action.kind === "reactivate" && (
              <p>
                Restore account access. POS access still requires a valid
                license.
              </p>
            )}
            <button className="primary full" disabled={busy}>
              Confirm {action.kind}
              <Check size={16} />
            </button>
          </form>
        </Modal>
      )}
      {detail && (
        <Modal
          title={detail.business.business_name}
          close={() => setDetail(null)}
          className="admin-modal"
        >
          <BusinessWorkspace
            detail={detail}
            tab={detailTab}
            setTab={setDetailTab}
            refresh={refreshBusiness}
            notify={notify}
          />
        </Modal>
      )}
    </>
  );
}
function BusinessWorkspace({ detail, tab, setTab, refresh, notify }) {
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
          <p>Modules: {business.module_keys.join(", ")}</p>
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
function Legal() {
  const privacy = location.pathname === "/privacy";
  return (
    <div className="legal">
      <Logo />
      <h1>{privacy ? "Privacy Policy" : "Terms of Service"}</h1>
      <p>
        The client must supply the final{" "}
        {privacy ? "privacy policy" : "terms of service"} before production
        registration is enabled.
      </p>
      <p>
        This development package includes a placeholder only. Annual module
        downgrades do not generate refunds.
      </p>
      <a href="/">Return to UniPOS</a>
    </div>
  );
}
createRoot(document.getElementById("root")).render(
  ["/terms", "/privacy"].includes(location.pathname) ? <Legal /> : <App />,
);
