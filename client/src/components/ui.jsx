import { useEffect } from "react";
import { ShoppingBag, Package, X } from "lucide-react";

export function Logo() {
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

export function Field({ label, children }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}

export function PageHead({ title, description, children }) {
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

export function Empty({ title, text }) {
  return (
    <div className="empty">
      <ShoppingBag size={35} />
      <h3>{title}</h3>
      <p>{text}</p>
    </div>
  );
}

export function Modal({ title, children, close, className = "" }) {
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

export function Metric({ label, value, sub, icon: I }) {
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

export function Badge({ children }) {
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

export function ProductArt({ p }) {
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
