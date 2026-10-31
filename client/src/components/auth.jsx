import React, { useEffect, useState } from "react";
import { Check, ArrowRight, ShieldCheck } from "lucide-react";
import { api } from "../storage.js";
import { Field, Logo } from "./ui.jsx";

export function Auth({ admin, onLogin, notify }) {
  const action = new URLSearchParams(location.search).get("action");
  const [mode, setMode] = useState(
      ["activate", "reset"].includes(action) ? "password" : "login",
    ),
    [busy, setBusy] = useState(false),
    [industryOptions, setIndustryOptions] = useState(null),
    [selectedCategories, setSelectedCategories] = useState([]),
    [requestedModules, setRequestedModules] = useState([]);
  useEffect(() => {
    if (mode !== "register" || admin || industryOptions) return;
    api("/industry-options")
      .then(setIndustryOptions)
      .catch((error) => notify(error.message));
  }, [admin, industryOptions, mode, notify]);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    const f = Object.fromEntries(new FormData(e.target));
    try {
      if (mode === "forgot") {
        const result = await api("/auth/forgot-password", { email: f.email });
        notify(result.message);
        setMode("sent");
      } else if (mode === "register") {
        const r = await api("/auth/register", {
          ...f,
          category_keys: selectedCategories,
          requested_module_keys: requestedModules,
          terms: f.terms === "on",
        });
        notify(r.message);
        setMode("login");
      } else if (mode === "password") {
        if (f.password !== f.confirm_password) {
          notify("Passwords do not match");
          return;
        }
        notify(
          (
            await api("/auth/password", {
              password: f.password,
              confirm_password: f.confirm_password,
              token: location.hash.slice(1),
              purpose: action,
            })
          ).message,
        );
        history.replaceState({}, "", location.pathname);
        setMode("login");
      } else {
        let account;
        try {
          account = await api(admin ? "/admin/login" : "/auth/login", f);
        } catch (error) {
          if (
            !["EMPTY_RESPONSE", "INVALID_RESPONSE"].includes(error.code) ||
            error.status !== 200
          )
            throw error;
          let session;
          try {
            session = await api(admin ? "/admin/me" : "/account");
          } catch {
            throw error;
          }
          await onLogin(session);
          return;
        }
        await onLogin(account);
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
      <section
        className={`auth-form ${mode === "register" ? "register-mode" : ""}`}
      >
        <div className="auth-card">
          <span className="eyebrow">
            {admin ? "OWNER WORKSPACE" : "WELCOME TO UNIPOS"}
          </span>
          <h2>
            {mode === "forgot"
              ? "Forgot your password?"
              : mode === "sent"
                ? "Check your email"
                : mode === "register"
                  ? "Let’s meet your business"
                  : mode === "password"
                    ? "Set your password"
                    : admin
                      ? "Administrator sign in"
                      : "Welcome back"}
          </h2>
          <p>
            {mode === "forgot"
              ? "Enter your business email to request a password reset link."
              : mode === "sent"
                ? "If an eligible account exists for that email, a reset link will be sent. Check your inbox and spam folder. The link expires in one hour."
                : mode === "register"
                  ? "After approval, use the activation link emailed to you to set your password, then sign in."
                  : mode === "password"
                    ? "Choose a password with at least 12 characters."
                    : "Sign in to pick up where you left off."}
          </p>
          {mode !== "sent" && (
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
                  <section className="registration-options">
                    <div>
                      <h3>Business categories</h3>
                      <p>
                        Select all categories that describe your business. This
                        helps us recommend relevant POS features.
                      </p>
                      {!industryOptions ? (
                        <p>Loading business categories…</p>
                      ) : (
                        <div className="category-picker">
                          {industryOptions.categories.map((category) => (
                            <label
                              className="category-option"
                              key={category.category_key}
                            >
                              <input
                                type="checkbox"
                                checked={selectedCategories.includes(
                                  category.category_key,
                                )}
                                onChange={(event) => {
                                  const nextCategories = event.target.checked
                                    ? [
                                        ...selectedCategories,
                                        category.category_key,
                                      ]
                                    : selectedCategories.filter(
                                        (key) => key !== category.category_key,
                                      );
                                  setSelectedCategories(nextCategories);
                                  const relevantModuleKeys =
                                    industryOptions.recommendations
                                      .filter((module) =>
                                        module.recommended_for.some((key) =>
                                          nextCategories.includes(key),
                                        ),
                                      )
                                      .map((module) => module.module_key);
                                  setRequestedModules((current) =>
                                    current.filter((key) =>
                                      relevantModuleKeys.includes(key),
                                    ),
                                  );
                                }}
                              />
                              <span>
                                <strong>{category.name}</strong>
                                <small>{category.description}</small>
                              </span>
                            </label>
                          ))}
                        </div>
                      )}
                    </div>
                    {industryOptions && selectedCategories.length > 0 && (
                      <div className="signup-feature-requests">
                        <div>
                          <h3>Relevant POS features</h3>
                          <p>
                            Choose features to request. Unreleased workflows
                            require development before they can be activated.
                          </p>
                        </div>
                        {industryOptions.recommendations
                          .filter((module) =>
                            module.recommended_for.some((key) =>
                              selectedCategories.includes(key),
                            ),
                          )
                          .map((module) => (
                            <label
                              className="signup-module-option"
                              key={module.module_key}
                            >
                              {module.access_type === "core" ? (
                                <span aria-hidden="true">✓</span>
                              ) : (
                                <input
                                  type="checkbox"
                                  checked={requestedModules.includes(
                                    module.module_key,
                                  )}
                                  onChange={(event) =>
                                    setRequestedModules((current) =>
                                      event.target.checked
                                        ? [...current, module.module_key]
                                        : current.filter(
                                            (key) => key !== module.module_key,
                                          ),
                                    )
                                  }
                                />
                              )}
                              <span>
                                <strong>
                                  {module.name}
                                  {module.access_type === "core"
                                    ? " · Included"
                                    : module.published
                                      ? " · Available after admin approval"
                                      : " · Not released yet"}
                                </strong>
                                <small>{module.description}</small>
                              </span>
                            </label>
                          ))}
                      </div>
                    )}
                  </section>
                  <label className="checkbox">
                    <input type="checkbox" name="terms" required />I agree to
                    the{" "}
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
              {mode === "login" && (
                <Field label="Password">
                  <input
                    name="password"
                    type="password"
                    required
                    minLength="1"
                    maxLength="72"
                    autoComplete="current-password"
                  />
                </Field>
              )}
              {mode === "password" && (
                <>
                  <Field label="Create password">
                    <input
                      name="password"
                      type="password"
                      required
                      minLength="12"
                      maxLength="72"
                      autoComplete="new-password"
                    />
                  </Field>
                  <Field label="Confirm password">
                    <input
                      name="confirm_password"
                      type="password"
                      required
                      minLength="12"
                      maxLength="72"
                      autoComplete="new-password"
                    />
                  </Field>
                </>
              )}
              <button
                className="primary full"
                disabled={
                  busy ||
                  (mode === "register" &&
                    (!industryOptions || selectedCategories.length === 0))
                }
              >
                {busy
                  ? "Please wait…"
                  : mode === "forgot"
                    ? "Send reset link"
                    : mode === "register"
                      ? "Request access"
                      : mode === "password"
                        ? "Save password"
                        : "Sign in"}
                <ArrowRight size={18} />
              </button>
            </form>
          )}
          {!admin && mode === "login" && (
            <div className="auth-links">
              <button onClick={() => setMode("forgot")}>
                Forgot password?
              </button>
            </div>
          )}
          {!admin && (
            <div className="auth-links">
              <button
                onClick={() => setMode(mode === "login" ? "register" : "login")}
              >
                {mode === "login"
                  ? "New here? Request an account"
                  : "Back to sign in"}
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
