import React from "react";
import { Tag, ArrowRight, Store } from "lucide-react";
import { date, licenseRemaining, licenseRemainingMs } from "../utils.js";
import { Badge, PageHead } from "./ui.jsx";

export function Account({ user, notify }) {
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
              <Badge>
                {user.status === "active" && licenseRemainingMs(user) === 0
                  ? "License expired"
                  : user.status}
              </Badge>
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
            onClick={() =>
              notify(
                "Annual license activation and renewal are not available in the app yet. Please contact your administrator for assistance.",
              )
            }
          >
            {user.license_expiry
              ? "Renew annual license"
              : "Activate annual license"}
            <ArrowRight size={16} />
          </button>
          <p className="subtle">
            Contact your administrator for help with annual license activation
            or renewal.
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
              <Badge>Coming soon</Badge>
            </div>
          ))}
          <p className="module-note">
            Optional modules are planned and are not available for activation
            yet.
          </p>
        </section>
      </div>
    </>
  );
}
