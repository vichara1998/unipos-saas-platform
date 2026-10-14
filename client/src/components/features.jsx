import React, { useEffect, useState } from "react";
import { Check, Layers, RefreshCw, ShieldCheck } from "lucide-react";
import { api } from "../storage.js";
import { moduleManifest } from "../utils.js";
import { Badge, Empty, PageHead } from "./ui.jsx";

const requestStatus = (request) => {
  if (request.status === "reviewing") return "Under review";
  if (request.status === "approved") return "Approved · awaiting release";
  if (request.status === "rejected") return "Declined · request again";
  return "Request admin review";
};

export function FeatureManagement({ notify, onFeaturesChange, openModule }) {
  const [data, setData] = useState(null);
  const [selected, setSelected] = useState([]);
  const [requestCategory, setRequestCategory] = useState("");
  const [customTitle, setCustomTitle] = useState("");
  const [customDescription, setCustomDescription] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    const result = await api("/features");
    setData(result);
    onFeaturesChange?.(result.modules);
    setSelected(result.categories.map((category) => category.category_key));
    setRequestCategory(
      (current) => current || result.categories[0]?.category_key || "",
    );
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
      if (
        !result.categories.some(
          (category) => category.category_key === requestCategory,
        )
      )
        setRequestCategory(result.categories[0]?.category_key || "");
      notify("Business categories saved");
    } catch (error) {
      notify(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function requestModule(module) {
    const categoryKey = module.recommended_for.find((key) =>
      data.categories.some((category) => category.category_key === key),
    );
    if (!categoryKey) {
      notify("Add a matching business category before requesting this feature");
      return;
    }
    setBusy(true);
    try {
      await api("/feature-requests", {
        category_key: categoryKey,
        module_key: module.module_key,
      });
      await load();
      notify(`${module.name} request sent to the platform admin`);
    } catch (error) {
      notify(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function requestCustomFeature(event) {
    event.preventDefault();
    setBusy(true);
    try {
      await api(
        "/feature-requests",
        {
          category_key: requestCategory,
          title: customTitle,
          description: customDescription,
        },
        "POST",
      );
      setCustomTitle("");
      setCustomDescription("");
      await load();
      notify("Feature request sent to the platform admin");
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
        description="Choose your categories and request the features your business needs."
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
                  features without locking your business to one industry.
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
                <h3>Features for your categories</h3>
                <p className="subtle">
                  Requests go to the platform admin. A request does not activate
                  an unreleased workflow.
                </p>
              </div>
              <ShieldCheck size={19} />
            </div>
            {data.recommendations.length ? (
              data.recommendations.map((module) => {
                const assignment = data.modules.find(
                  (item) => item.module_key === module.module_key,
                );
                const request = data.requests.find(
                  (item) => item.module_key === module.module_key,
                );
                const isCore = module.access_type === "core";
                const awaitingReview = ["pending", "reviewing"].includes(
                  request?.status,
                );
                const waitingForRelease =
                  request?.status === "approved" && !assignment?.enabled;
                const modulePage = moduleManifest[module.module_key]?.page;
                return (
                  <div className="module-row" key={module.module_key}>
                    <div>
                      <h4>{module.name}</h4>
                      <p>{module.description}</p>
                      <div className="feature-meta">
                        {isCore ? (
                          <Badge>included</Badge>
                        ) : module.published ? (
                          <span>Released · admin approval required</span>
                        ) : (
                          <span>Not released yet</span>
                        )}
                        {assignment?.enabled && <Badge>active</Badge>}
                        {request && <Badge>{request.status}</Badge>}
                      </div>
                    </div>
                    {assignment?.enabled && modulePage ? (
                      <button
                        className="primary"
                        onClick={() => openModule?.(modulePage)}
                      >
                        Manage {module.name.toLowerCase()}
                      </button>
                    ) : !isCore ? (
                      <button
                        className="secondary"
                        disabled={busy || awaitingReview || waitingForRelease}
                        onClick={() => requestModule(module)}
                      >
                        {request
                          ? requestStatus(request)
                          : "Request admin review"}
                      </button>
                    ) : null}
                  </div>
                );
              })
            ) : (
              <Empty
                title="No recommendations for these categories yet"
                text="You can still send the platform admin a custom feature request."
              />
            )}
          </section>

          <section className="panel feature-section">
            <div className="panel-head">
              <div>
                <h3>Request another feature</h3>
                <p className="subtle">
                  Describe a feature that is not listed above.
                </p>
              </div>
            </div>
            <form
              className="feature-request-form"
              onSubmit={requestCustomFeature}
            >
              <label className="field">
                <span>Business category</span>
                <select
                  value={requestCategory}
                  onChange={(event) => setRequestCategory(event.target.value)}
                  required
                >
                  {data.categories.map((category) => (
                    <option
                      key={category.category_key}
                      value={category.category_key}
                    >
                      {category.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Feature name</span>
                <input
                  value={customTitle}
                  onChange={(event) => setCustomTitle(event.target.value)}
                  minLength="3"
                  maxLength="120"
                  required
                />
              </label>
              <label className="field">
                <span>Details</span>
                <textarea
                  value={customDescription}
                  onChange={(event) => setCustomDescription(event.target.value)}
                  maxLength="1000"
                  rows="3"
                />
              </label>
              <button className="primary" disabled={busy || !requestCategory}>
                Send feature request <Check size={16} />
              </button>
            </form>
          </section>

          <section className="panel feature-section">
            <div className="panel-head">
              <div>
                <h3>Your requests</h3>
                <p className="subtle">
                  Review the latest status and admin notes.
                </p>
              </div>
            </div>
            {data.requests.length ? (
              data.requests.map((request) => (
                <div className="module-row" key={request.id}>
                  <div>
                    <h4>{request.title}</h4>
                    <p>
                      {data.availableCategories.find(
                        (category) =>
                          category.category_key === request.category_key,
                      )?.name || request.category_key}
                      {request.description ? ` · ${request.description}` : ""}
                    </p>
                    {request.admin_note && <p>Admin: {request.admin_note}</p>}
                  </div>
                  <Badge>{request.status}</Badge>
                </div>
              ))
            ) : (
              <Empty
                title="No feature requests"
                text="Your requests will appear here."
              />
            )}
          </section>
        </>
      )}
    </>
  );
}
