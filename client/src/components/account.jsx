import React, { useEffect, useState } from "react";
import { Tag, ArrowRight, Store } from "lucide-react";
import { money, date, active, licenseRemaining } from "../utils.js";
import { api } from "../storage.js";
import { Badge, Empty, Field, Metric, PageHead } from "./ui.jsx";

export function Account({ user, notify }) {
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
            <dt>Time remaining</dt>
            <dd>{licenseRemaining(user)}</dd>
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
