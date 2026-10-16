import React, { useEffect, useState } from "react";
import {
  Search,
  Plus,
  Check,
  ShieldCheck,
  RefreshCw,
  Store,
  Users,
  CreditCard,
  Download,
  Trash2,
} from "lucide-react";
import { money, date } from "../utils.js";
import { api } from "../storage.js";
import { Badge, Empty, Field, Metric, Modal, PageHead } from "./ui.jsx";
import { BusinessWorkspace } from "./business-workspace.jsx";

function localDateValue(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

function licenseExpiryDateBounds(expiry) {
  const now = new Date(),
    currentExpiry = new Date(expiry),
    base = new Date(
      Math.max(
        now.getTime(),
        Number.isFinite(currentExpiry.getTime())
          ? currentExpiry.getTime()
          : now.getTime(),
      ),
    );
  const minDate = new Date(now);
  minDate.setDate(minDate.getDate() + 1);
  base.setDate(base.getDate() + 730);
  return {
    min: localDateValue(minDate),
    max: localDateValue(base),
  };
}

export function Admin({ page, businesses, stats, reload, notify }) {
  const [filter, setFilter] = useState("all"),
    [search, setSearch] = useState(""),
    [detail, setDetail] = useState(null),
    [detailTab, setDetailTab] = useState("Profile"),
    [action, setAction] = useState(null),
    [featureRequests, setFeatureRequests] = useState([]),
    [requestBusy, setRequestBusy] = useState(false),
    [busy, setBusy] = useState(false);
  const expiryBounds = action
      ? licenseExpiryDateBounds(action.business.license_expiry)
      : null,
    currentExpiryDate = action
      ? localDateValue(action.business.license_expiry)
      : "";
  useEffect(() => {
    if (page !== "Feature requests") return;
    api("/admin/feature-requests")
      .then(setFeatureRequests)
      .catch((error) => notify(error.message));
  }, [page]);
  async function reviewFeatureRequest(e, request) {
    e.preventDefault();
    setRequestBusy(true);
    const form = Object.fromEntries(new FormData(e.currentTarget));
    try {
      await api(
        "/admin/feature-requests/" + request.id,
        { status: form.status, admin_note: form.admin_note },
        "PUT",
      );
      setFeatureRequests(await api("/admin/feature-requests"));
      notify("Feature request reviewed");
    } catch (error) {
      notify(error.message);
    } finally {
      setRequestBusy(false);
    }
  }
  async function deleteFeatureRequest(request) {
    if (
      !window.confirm(
        `Permanently remove the feature request "${request.title}"?`,
      )
    )
      return;
    setRequestBusy(true);
    try {
      await api("/admin/feature-requests/" + request.id, {}, "DELETE");
      setFeatureRequests((current) =>
        current.filter((entry) => entry.id !== request.id),
      );
      notify("Feature request removed");
    } catch (error) {
      notify(error.message);
    } finally {
      setRequestBusy(false);
    }
  }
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
      if (action.kind === "delete") {
        await api(
          "/admin/businesses/" + action.business.id,
          { confirm_business_name: f.confirm_business_name },
          "DELETE",
        );
        setDetail(null);
      } else {
        await api("/admin/businesses/" + action.business.id + "/action", {
          action: action.kind,
          reason: f.reason || "",
          days: Number(f.days || 365),
          ...(action.kind === "set_license_expiry"
            ? {
                expiry_date: f.expiry_date,
                timezone_offset: new Date().getTimezoneOffset(),
              }
            : {}),
        });
      }
      setAction(null);
      notify(
        action.kind === "delete"
          ? "Business and its platform records permanently deleted"
          : "Business account updated",
      );
      await reload();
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
  if (page === "Feature requests")
    return (
      <>
        <PageHead
          title="Feature requests"
          description="Review category-specific requests from businesses. Approval does not publish or activate unfinished workflows."
        />
        <section className="panel">
          {featureRequests.length ? (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Business</th>
                    <th>Requested feature</th>
                    <th>Status</th>
                    <th>Review</th>
                  </tr>
                </thead>
                <tbody>
                  {featureRequests.map((request) => (
                    <tr key={request.id}>
                      <td>
                        <strong>{request.business_name}</strong>
                        <small>{request.email}</small>
                        <small>{request.category_name}</small>
                        <small>{date(request.created_at)}</small>
                      </td>
                      <td>
                        <strong>{request.title}</strong>
                        {request.module_name && (
                          <small>Module: {request.module_name}</small>
                        )}
                        {request.description && (
                          <small>{request.description}</small>
                        )}
                      </td>
                      <td>
                        <Badge>{request.status}</Badge>
                      </td>
                      <td>
                        <form
                          className="request-review"
                          onSubmit={(event) =>
                            reviewFeatureRequest(event, request)
                          }
                        >
                          <select name="status" defaultValue={request.status}>
                            <option value="pending">Pending</option>
                            <option value="reviewing">Reviewing</option>
                            <option value="approved">Approved</option>
                            <option value="rejected">Rejected</option>
                          </select>
                          <textarea
                            name="admin_note"
                            defaultValue={request.admin_note || ""}
                            placeholder="Note for the business"
                            maxLength="1000"
                            rows="2"
                          />
                          <button className="secondary" disabled={requestBusy}>
                            Save review <Check size={15} />
                          </button>
                        </form>
                        <button
                          className="text-button danger"
                          type="button"
                          disabled={requestBusy}
                          onClick={() => deleteFeatureRequest(request)}
                        >
                          <Trash2 size={14} /> Remove request
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty
              title="No feature requests yet"
              text="Requests submitted during registration or from the business workspace will appear here."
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
                        type="button"
                        disabled={busy}
                        onClick={() => openBusiness(b)}
                      >
                        {b.business_name}
                      </button>
                      <small>{b.email}</small>
                      <small>
                        Categories:{" "}
                        {b.category_keys?.join(", ") || "Not selected"}
                      </small>
                      <small>
                        Modules: {b.enabled_module_keys?.join(", ") || "None"}
                      </small>
                    </td>
                    <td>
                      <Badge>{b.display_status}</Badge>
                    </td>
                    <td>{date(b.license_expiry)}</td>
                    <td>
                      <div className="row-actions admin-business-actions">
                        {b.status === "pending" ? (
                          <>
                            <button
                              className="secondary"
                              type="button"
                              onClick={() =>
                                setAction({ business: b, kind: "approve" })
                              }
                            >
                              Approve
                            </button>
                            <button
                              className="text-button danger"
                              type="button"
                              onClick={() =>
                                setAction({ business: b, kind: "reject" })
                              }
                            >
                              Reject
                            </button>
                          </>
                        ) : ["active", "approved"].includes(b.status) ? (
                          <>
                            {!b.has_password && (
                              <button
                                className="text-button"
                                type="button"
                                disabled={busy}
                                onClick={async () => {
                                  setBusy(true);
                                  try {
                                    notify(
                                      (
                                        await api(
                                          `/admin/businesses/${b.id}/password-link`,
                                          {},
                                        )
                                      ).message,
                                    );
                                  } catch (error) {
                                    notify(error.message);
                                  } finally {
                                    setBusy(false);
                                  }
                                }}
                              >
                                Send setup link
                              </button>
                            )}
                            <button
                              disabled={busy}
                              className="text-button"
                              type="button"
                              onClick={() =>
                                setAction({
                                  business: b,
                                  kind: "set_license_expiry",
                                })
                              }
                            >
                              Set license expiry
                            </button>
                            <button
                              disabled={busy}
                              className="text-button danger"
                              type="button"
                              onClick={() =>
                                setAction({ business: b, kind: "suspend" })
                              }
                            >
                              Suspend
                            </button>
                          </>
                        ) : b.status === "revoked" ? (
                          <>
                            <button
                              disabled={busy}
                              className="text-button"
                              type="button"
                              onClick={() =>
                                setAction({ business: b, kind: "reactivate" })
                              }
                            >
                              Reactivate
                            </button>
                            <button
                              disabled={busy}
                              className="text-button"
                              type="button"
                              onClick={() =>
                                setAction({
                                  business: b,
                                  kind: "set_license_expiry",
                                })
                              }
                            >
                              Set license expiry
                            </button>
                          </>
                        ) : null}
                        <button
                          className="text-button danger"
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            setAction({ business: b, kind: "delete" })
                          }
                        >
                          <Trash2 size={14} /> Delete permanently
                        </button>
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
          title={
            action.kind === "delete"
              ? "Permanently delete account"
              : action.kind === "set_license_expiry"
                ? "Set license expiry"
                : `${action.kind[0].toUpperCase() + action.kind.slice(1)} account`
          }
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
            {action.kind === "set_license_expiry" && (
              <>
                <p>
                  Current expiry: {date(action.business.license_expiry)}. Pick
                  the new expiry date. It must be after today and can be up to
                  730 days beyond the current expiry.
                </p>
                <Field label="License valid through">
                  <input
                    name="expiry_date"
                    type="date"
                    min={expiryBounds.min}
                    max={expiryBounds.max}
                    defaultValue={
                      currentExpiryDate >= expiryBounds.min
                        ? currentExpiryDate
                        : expiryBounds.min
                    }
                    required
                  />
                </Field>
              </>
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
            {action.kind === "delete" && (
              <>
                <p>
                  This permanently deletes the business account, products,
                  orders, license payment records, and related platform data.
                  This cannot be undone. External Stripe records and the admin
                  audit log are retained.
                </p>
                <Field
                  label={`Type "${action.business.business_name}" to confirm`}
                >
                  <input
                    name="confirm_business_name"
                    required
                    autoComplete="off"
                  />
                </Field>
              </>
            )}
            <button className="primary full" disabled={busy}>
              Confirm{" "}
              {action.kind === "set_license_expiry"
                ? "license expiry"
                : action.kind}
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
