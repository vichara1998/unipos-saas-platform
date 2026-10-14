import React, { useEffect, useState } from "react";
import { ChefHat, ClipboardList, Plus, Utensils } from "lucide-react";
import { api } from "../storage.js";
import { money } from "../utils.js";
import { Badge, Empty, Field, Modal, PageHead } from "./ui.jsx";

const ticketTransitions = {
  queued: ["preparing", "cancelled"],
  preparing: ["ready", "cancelled"],
  ready: ["served"],
  served: [],
  cancelled: [],
};

export function RestaurantManagement({ user, notify, startSale, setPage }) {
  const [tables, setTables] = useState([]);
  const [tickets, setTickets] = useState([]);
  const [dialog, setDialog] = useState(false);
  const [busy, setBusy] = useState(false);

  async function load() {
    const [tableRows, ticketRows] = await Promise.all([
      api("/restaurant/tables"),
      api("/restaurant/kitchen-tickets"),
    ]);
    setTables(tableRows);
    setTickets(ticketRows);
  }

  useEffect(() => {
    load().catch((error) => notify(error.message));
  }, []);

  async function addTable(event) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    try {
      await api("/restaurant/tables", {
        label: values.label,
        seats: Number(values.seats),
      });
      setDialog(false);
      await load();
      notify("Dining table added");
    } catch (error) {
      notify(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function updateTable(table, status) {
    setBusy(true);
    try {
      await api(
        `/restaurant/tables/${table.id}`,
        { label: table.label, seats: table.seats, status },
        "PUT",
      );
      await load();
    } catch (error) {
      notify(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function updateTicket(ticket, status) {
    setBusy(true);
    try {
      await api(
        `/restaurant/kitchen-tickets/${ticket.id}/status`,
        { status },
        "PUT",
      );
      await load();
    } catch (error) {
      notify(error.message);
    } finally {
      setBusy(false);
    }
  }

  const activeTickets = tickets.filter(
    (ticket) => !["served", "cancelled"].includes(ticket.status),
  );

  return (
    <>
      <PageHead
        title="Restaurant and cafe"
        description="Dining tables, shared menu checkout, and kitchen tickets."
      >
        <div className="hotel-actions">
          <button className="secondary" onClick={() => setPage("Products")}>
            Shared menu
          </button>
          <button className="primary" onClick={() => setDialog(true)}>
            <Plus size={16} /> Add table
          </button>
        </div>
      </PageHead>
      <div className="metric-grid">
        <div className="metric">
          <div>
            <span>Dining tables</span>
            <Utensils size={19} />
          </div>
          <strong>{tables.length}</strong>
          <small>
            {tables.filter((table) => table.status === "available").length}{" "}
            available
          </small>
        </div>
        <div className="metric">
          <div>
            <span>Kitchen queue</span>
            <ChefHat size={19} />
          </div>
          <strong>{activeTickets.length}</strong>
          <small>Open tickets</small>
        </div>
      </div>
      <section className="panel hotel-section">
        <div className="panel-head">
          <div>
            <h3>Dining floor</h3>
            <p className="subtle">
              Start a cash dine-in order at an available table.
            </p>
          </div>
        </div>
        {tables.length ? (
          <div className="restaurant-table-grid">
            {tables.map((table) => (
              <article className="restaurant-table" key={table.id}>
                <div>
                  <strong>{table.label}</strong>
                  <Badge>{table.status}</Badge>
                </div>
                <p>{table.seats} seats</p>
                <div className="row-actions">
                  <button
                    className="primary"
                    disabled={busy || table.status !== "available"}
                    onClick={() => startSale(table)}
                  >
                    Start order
                  </button>
                  {table.status !== "occupied" && (
                    <button
                      className="text-button"
                      disabled={busy}
                      onClick={() =>
                        updateTable(
                          table,
                          table.status === "available"
                            ? "maintenance"
                            : "available",
                        )
                      }
                    >
                      {table.status === "available"
                        ? "Maintenance"
                        : "Set available"}
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        ) : (
          <Empty
            title="No dining tables"
            text="Add tables to start dine-in service."
          />
        )}
      </section>
      <section className="panel hotel-section">
        <div className="panel-head">
          <div>
            <h3>Kitchen tickets</h3>
            <p className="subtle">
              Tickets are created after a dine-in cash sale is confirmed.
            </p>
          </div>
          <ClipboardList size={19} />
        </div>
        {activeTickets.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Ticket</th>
                  <th>Table</th>
                  <th>Items</th>
                  <th>Total</th>
                  <th>Status</th>
                  <th>Next step</th>
                </tr>
              </thead>
              <tbody>
                {activeTickets.map((ticket) => {
                  const next = ticketTransitions[ticket.status] || [];
                  return (
                    <tr key={ticket.id}>
                      <td>#{ticket.order_id.slice(0, 8)}</td>
                      <td>{ticket.table_label}</td>
                      <td>
                        {ticket.items_json
                          .map((item) => `${item.quantity} × ${item.name}`)
                          .join(", ")}
                      </td>
                      <td>{money(ticket.total, user.currency)}</td>
                      <td>
                        <Badge>{ticket.status}</Badge>
                      </td>
                      <td>
                        <div className="row-actions">
                          {next.map((status) => (
                            <button
                              className={
                                status === "cancelled"
                                  ? "text-button danger"
                                  : "text-button"
                              }
                              disabled={busy}
                              key={status}
                              onClick={() => updateTicket(ticket, status)}
                            >
                              {status.replaceAll("_", " ")}
                            </button>
                          ))}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title="Kitchen is clear"
            text="New dine-in orders appear here as kitchen tickets."
          />
        )}
      </section>
      {dialog && (
        <Modal title="Add dining table" close={() => setDialog(false)}>
          <form className="hotel-form" onSubmit={addTable}>
            <Field label="Table label">
              <input
                name="label"
                required
                maxLength="30"
                placeholder="Table 1"
              />
            </Field>
            <Field label="Seats">
              <input
                name="seats"
                type="number"
                min="1"
                max="100"
                required
                defaultValue="2"
              />
            </Field>
            <button className="primary full" disabled={busy}>
              Save table <Plus size={16} />
            </button>
          </form>
        </Modal>
      )}
    </>
  );
}
