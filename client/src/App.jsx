import React, { useEffect, useState } from "react";

import {
  Receipt,
  LogOut,
  Sun,
  Moon,
  ArrowRight,
  ChevronRight,
  ShieldCheck,
  WifiOff,
  RefreshCw,
  Store,
  CreditCard,
  Menu,
  ListChecks,
} from "lucide-react";

import { api, cache, queue } from "./storage.js";

import {
  nav,
  navForFeatures,
  active,
  money,
  licenseRemaining,
  persistLicenseRemaining,
  syncLicenseClock,
  moduleManifest,
} from "./utils.js";

import { Auth } from "./components/auth.jsx";

import { Admin } from "./components/admin.jsx";

import { Account } from "./components/account.jsx";
import { FeatureManagement } from "./components/features.jsx";
import { HotelManagement } from "./components/hotel.jsx";
import { RestaurantManagement } from "./components/restaurant.jsx";
import { Products, Promotions } from "./components/catalog.jsx";
import { Orders } from "./components/orders.jsx";
import { Overview, POS } from "./components/overview-pos.jsx";

import { Badge, Empty, Logo } from "./components/ui.jsx";

function AdditionalModuleManagement({ moduleKey, feature }) {
  const config = moduleManifest[moduleKey] || { label: moduleKey, page: moduleKey };
  return (
    <section className="panel feature-section">
      <div className="panel-head">
        <div>
          <h3>{config.label}</h3>
          <p className="subtle">
            {feature?.description || "This additional service is available for this business."}
          </p>
        </div>
        <ShieldCheck size={19} />
      </div>
      <div className="feature-actions">
        <span className="subtle">
          {feature?.name || config.label} has been enabled for this business.
        </span>
      </div>
    </section>
  );
}

function savedWorkspacePage(user, isAdmin, availableFeatures) {
  const defaultPage = isAdmin ? "Businesses" : "Overview";
  const key = `unipos:last-page:${isAdmin ? "admin" : user.id}`;
  const savedPage = localStorage.getItem(key);
  const availablePages = isAdmin
    ? ["Businesses", "Revenue", "Feature requests"]
    : [
        ...nav.map(([name]) => name),
        ...availableFeatures
          .filter((feature) => feature.enabled)
          .map((feature) => moduleManifest[feature.module_key]?.page)
          .filter(Boolean),
      ];
  return availablePages.includes(savedPage) ? savedPage : defaultPage;
}

export function App() {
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
  const [features, setFeatures] = useState([]);
  const [pageReady, setPageReady] = useState(false);
  const [, tickLicense] = useState(0);
  const [restaurantTable, setRestaurantTable] = useState(null);
  useEffect(() => {
    const timer = setInterval(() => tickLicense((tick) => tick + 1), 60000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!user || isAdmin) return;
    const persist = () => persistLicenseRemaining(user);
    persist();
    const timer = setInterval(persist, 1000);
    window.addEventListener("pagehide", persist);
    return () => {
      clearInterval(timer);
      window.removeEventListener("pagehide", persist);
    };
  }, [isAdmin, user?.id, user?.license_remaining_ms, user?.license_clock_started_at]);
  const notify = (m) => {
    setToast(m);
    setTimeout(() => setToast(""), 5500);
  };
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("theme", theme);
  }, [theme]);
  useEffect(() => {
    if (!pageReady || !user) return;
    localStorage.setItem(
      `unipos:last-page:${isAdmin ? "admin" : user.id}`,
      page,
    );
  }, [isAdmin, page, pageReady, user?.id]);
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
        return [];
      } else {
        const a = syncLicenseClock(await api("/account"));
        setUser(a);
        setFeatures([]);
        const cachedAccount = { ...a };
        delete cachedAccount.license_clock_started_at;
        await cache.set("account", cachedAccount);
        let loadedFeatures = [];
        if (active(a)) {
          const [p, pr, o, f] = await Promise.all([
            api("/products"),
            api("/promotions"),
            api("/orders"),
            api("/features"),
          ]);
          setProducts(p);
          setPromos(pr);
          setOrders(o);
          setFeatures(f.modules);
          loadedFeatures = f.modules;
          await cache.set("catalog:" + a.id, { products: p, promos: pr });
        }
        setPending(await queue.all(a.id));
        return loadedFeatures;
      }
    } catch (e) {
      if (e.status === 401) {
        setUser(null);
        await cache.clear();
      }
      notify(e.message);
      return [];
    }
  }
  useEffect(() => {
    (async () => {
      try {
        const response = await api(isAdmin ? "/admin/me" : "/account");
        const u = isAdmin ? response : syncLicenseClock(response);
        setUser(u);
        const availableFeatures = await load(u);
        setPage(savedWorkspacePage(u, isAdmin, availableFeatures));
        setPageReady(true);
      } catch (e) {
        if (e.network && !isAdmin) {
          const cached = await cache.get("account");
          const u = cached ? syncLicenseClock(cached, true) : null;
          if (u && active(u)) {
            setUser(u);
            setFeatures([]);
            const c = await cache.get("catalog:" + u.id);
            setProducts(c?.products || []);
            setPromos(c?.promos || []);
            setPending(await queue.all(u.id));
            setPage(savedWorkspacePage(u, false, []));
            setPageReady(true);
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
  useEffect(() => {
    if (!user || isAdmin || !active(user)) return;
    const refreshFeatures = () => {
      if (document.visibilityState !== "visible") return;
      api("/features")
        .then((result) => setFeatures(result.modules))
        .catch(() => {});
    };
    window.addEventListener("focus", refreshFeatures);
    document.addEventListener("visibilitychange", refreshFeatures);
    return () => {
      window.removeEventListener("focus", refreshFeatures);
      document.removeEventListener("visibilitychange", refreshFeatures);
    };
  }, [isAdmin, user?.id, user?.status, user?.license_expiry]);
  async function logout() {
    if (!online) {
      notify("Connect to the internet to revoke this device session securely.");
      return;
    }
    try {
      await api(isAdmin ? "/admin/logout" : "/auth/logout", {});
      await cache.clear();
      setUser(null);
      setPageReady(false);
      setProducts([]);
      setPromos([]);
      setOrders([]);
      setPending([]);
      setFeatures([]);
    } catch (e) {
      notify(e.message);
    }
  }
  async function requestLogout() {
    if (
      !window.confirm(
        "Are you sure you want to log out of your UniPOS account?",
      )
    )
      return;
    await logout();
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
            setFeatures([]);
            const account = isAdmin ? u : syncLicenseClock(u);
            setUser(account);
            setPageReady(false);
            const availableFeatures = await load(account);
            setPage(savedWorkspacePage(account, isAdmin, availableFeatures));
            setPageReady(true);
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
    ["Feature requests", ListChecks],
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
        <nav>
          {isAdmin ? (
            <>
              <div className="nav-caption">ADMINISTRATION</div>
              {adminNav.map(([n, I]) => (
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
            </>
          ) : (
            (() => {
              const sections = navForFeatures(active(user) ? features : []);
              const renderLinks = (links) =>
                links.map(([n, I]) => (
                  <button
                    key={n}
                    className={page === n ? "selected" : ""}
                    onClick={() => {
                      if (n !== "Point of sale") setRestaurantTable(null);
                      setPage(n);
                      setMobile(false);
                    }}
                  >
                    <I size={19} />
                    {n}
                    {page === n && <span className="nav-dot" />}
                  </button>
                ));
              return (
                <>
                  <div className="nav-caption">WORKSPACE</div>
                  {renderLinks(sections.workspace)}
                  {sections.services.length > 0 && (
                    <>
                      <div className="nav-caption">SERVICES</div>
                      {renderLinks(sections.services)}
                    </>
                  )}
                  <div className="nav-caption">MANAGEMENT</div>
                  {renderLinks(sections.management)}
                </>
              );
            })()
          )}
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
                : active(user)
                  ? `License ${licenseRemaining(user)}`
                  : "License requires renewal"}
            </p>
          </div>
          <button className="profile" onClick={requestLogout}>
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
          ) : page === "Features" ? (
            <FeatureManagement
              notify={notify}
              onFeaturesChange={setFeatures}
              openModule={setPage}
            />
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
              table={restaurantTable}
              done={async () => {
                await load();
                setRestaurantTable(null);
              }}
            />
          ) : page === "Hotel" ? (
            <HotelManagement user={user} notify={notify} />
          ) : page === "Restaurant" ? (
            <RestaurantManagement
              user={user}
              notify={notify}
              setPage={setPage}
              startSale={(table) => {
                setRestaurantTable(table);
                setPage("Point of sale");
              }}
            />
          ) : Object.keys(moduleManifest).some((moduleKey) => moduleManifest[moduleKey].page === page) ? (
            (() => {
              const moduleKey = Object.keys(moduleManifest).find(
                (key) => moduleManifest[key].page === page,
              );
              const feature = features.find((item) => item.module_key === moduleKey);
              return (
                <AdditionalModuleManagement
                  moduleKey={moduleKey}
                  feature={feature}
                />
              );
            })()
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

export function Legal() {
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
export default App;
