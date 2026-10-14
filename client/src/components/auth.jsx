import React, { useEffect, useState } from "react";
import { Check, ArrowRight, ShieldCheck } from "lucide-react";
import { api } from "../storage.js";
import { Field, Logo } from "./ui.jsx";

export function Auth({ admin, onLogin, notify }) {
  const action = new URLSearchParams(location.search).get("action");
  const [mode, setMode] = useState(
      action === "reset" || action === "activate" ? "password" : "login",
    ),
    [busy, setBusy] = useState(false),
    [industryOptions, setIndustryOptions] = useState(null),
    [selectedCategories, setSelectedCategories] = useState([]),
    [requestedModules, setRequestedModules] = useState([]);
  useEffect(() => {
    if (admin || mode !== "register") return;
    let cancelled = false;
    api("/industry-options")
      .then((options) => {
        if (!cancelled) setIndustryOptions(options);
      })
      .catch((error) => {
        if (!cancelled) notify(error.message);
      });
    return () => {
      cancelled = true;
    };
  }, [admin, mode]);
  const recommendedModules = (industryOptions?.recommendations || []).filter(
    (module) =>
      module.access_type === "paid" &&
      module.recommended_for.some((category) =>
        selectedCategories.includes(category),
      ),
  );
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    const f = Object.fromEntries(new FormData(e.target));
    try {
      if (mode === "register") {
        const r = await api("/auth/register", {
          ...f,
          category_keys: selectedCategories,
          requested_module_keys: requestedModules.filter((key) =>
            recommendedModules.some((module) => module.module_key === key),
          ),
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
      <section
        className={`auth-form ${mode === "register" ? "register-mode" : ""}`}
      >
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
                <section className="registration-options">
                  <div>
                    <h3>What kind of business do you run?</h3>
                    <p>
                      Select all that apply. You can request additional features
                      for these categories.
                    </p>
                  </div>
                  {!industryOptions ? (
                    <p className="subtle">Loading business categories…</p>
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
                            onChange={(event) =>
                              setSelectedCategories((current) =>
                                event.target.checked
                                  ? [...current, category.category_key]
                                  : current.filter(
                                      (key) => key !== category.category_key,
                                    ),
                              )
                            }
                          />
                          <span>
                            <strong>{category.name}</strong>
                            <small>{category.description}</small>
                          </span>
                        </label>
                      ))}
                    </div>
                  )}
                  {selectedCategories.length > 0 && (
                    <div className="signup-feature-requests">
                      <h3>Request recommended features</h3>
                      <p>
                        These requests go to the platform admin. Unreleased
                        workflows are not enabled by submitting a request.
                      </p>
                      {recommendedModules.map((module) => (
                        <label
                          className="signup-module-option"
                          key={module.module_key}
                        >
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
                          <span>
                            <strong>{module.name}</strong>
                            <small>{module.description}</small>
                          </span>
                        </label>
                      ))}
                    </div>
                  )}
                </section>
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
