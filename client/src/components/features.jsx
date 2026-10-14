import React, { useEffect, useState } from "react";
import { Check, Layers, RefreshCw, ShieldCheck } from "lucide-react";
import { api } from "../storage.js";
import { Badge, Empty, PageHead } from "./ui.jsx";

export function FeatureManagement({ notify }) {
  const [data, setData] = useState(null);
  const [selected, setSelected] = useState([]);
  const [busy, setBusy] = useState(false);

  async function load() {
    const result = await api("/features");
    setData(result);
    setSelected(result.categories.map((category) => category.category_key));
  }

  useEffect(() => {
    load().catch((error) => notify(error.message));
  }, []);

  async function saveCategories() {
    setBusy(true);
    try {
      const result = await api(
        "/account/categories",
        { categories: selected },
        "PUT",
      );
      setData(result);
      setSelected(result.categories.map((category) => category.category_key));
      notify("Business categories saved");
    } catch (error) {
      notify(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function toggle(module) {
    setBusy(true);
    try {
      const result = await api(
        "/features/" + encodeURIComponent(module.module_key),
        { enabled: !module.enabled },
        "PUT",
      );
      setData(result);
      notify(`${module.name} ${module.enabled ? "disabled" : "enabled"}`);
    } catch (error) {
      notify(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHead
        title="Features for your business"
        description="Choose your business categories and manage authorized modules."
      />
      {!data ? (
        <section className="panel feature-loading">
          <RefreshCw size={18} />
          <span>Loading feature registry…</span>
        </section>
      ) : (
        <>
          <section className="panel feature-section">
            <div className="panel-head">
              <div>
                <h3>Business categories</h3>
                <p className="subtle">
                  Select every category that fits. This helps recommend relevant
                  modules without locking your business to one industry.
                </p>
              </div>
              <Layers size={19} />
            </div>
            <div className="category-picker">
              {data.availableCategories.map((category) => (
                <label className="category-option" key={category.category_key}>
                  <input
                    type="checkbox"
                    checked={selected.includes(category.category_key)}
                    onChange={(event) =>
                      setSelected((current) =>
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
            <div className="feature-actions">
              <span className="subtle">
                {selected.length} selected · at least one required
              </span>
              <button
                className="primary"
                disabled={busy || selected.length === 0}
                onClick={saveCategories}
              >
                Save categories <Check size={16} />
              </button>
            </div>
          </section>
          <section className="panel feature-section">
            <div className="panel-head">
              <div>
                <h3>Published modules</h3>
                <p className="subtle">
                  Modules require a valid platform entitlement. Disabling one
                  keeps its historical data.
                </p>
              </div>
              <ShieldCheck size={19} />
            </div>
            {data.modules.length ? (
              data.modules.map((module) => {
                const recommended = module.recommended_for.some((category) =>
                  selected.includes(category),
                );
                const entitled =
                  module.access_type === "core" || Boolean(module.expires_at);
                const lockedCore = module.module_key === "retail";
                return (
                  <div className="module-row" key={module.module_key}>
                    <div>
                      <h4>
                        {module.name} {recommended && <Badge>recommended</Badge>}
                      </h4>
                      <p>{module.description}</p>
                      <div className="feature-meta">
                        <Badge>{module.enabled ? "active" : "inactive"}</Badge>
                        <span>Version {module.version}</span>
                        {module.dependencies.length > 0 && (
                          <span>
                            Requires {module.dependencies.join(", ")}
                          </span>
                        )}
                        {!entitled && <span>Active license required</span>}
                      </div>
                    </div>
                    {!lockedCore && (
                      <button
                        className={module.enabled ? "secondary" : "primary"}
                        disabled={busy || (!module.enabled && !entitled)}
                        onClick={() => toggle(module)}
                      >
                        {module.enabled ? "Disable" : "Enable"}
                      </button>
                    )}
                  </div>
                );
              })
            ) : (
              <Empty
                title="No modules published yet"
                text="New modules will appear here after they are reviewed and published by the platform administrator."
              />
            )}
          </section>
        </>
      )}
    </>
  );
}