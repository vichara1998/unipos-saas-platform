import React, { useEffect, useState } from "react";
import { CalendarDays, Check, Plus, RefreshCw, Wrench } from "lucide-react";
import { api } from "../storage.js";
import { date, money } from "../utils.js";
import { Badge, Empty, Field, Metric, Modal, PageHead } from "./ui.jsx";

export function HotelManagement({ user, notify }) {
  const [rooms, setRooms] = useState([]);
  const [reservations, setReservations] = useState([]);
  const [dialog, setDialog] = useState("");
  const [editingRoom, setEditingRoom] = useState(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    const [roomRows, reservationRows] = await Promise.all([
      api("/hotel/rooms"),
      api("/hotel/reservations"),
    ]);
    setRooms(roomRows);
    setReservations(reservationRows);
  }

  useEffect(() => {
    load().catch((error) => notify(error.message));
  }, []);

  async function saveRoom(event) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    const body = {
      room_number: values.room_number,
      room_type: values.room_type,
      capacity: Number(values.capacity),
      nightly_rate: Math.round(Number(values.nightly_rate) * 100),
      status: values.status,
    };
    setBusy(true);
    try {
      await api(
        editingRoom ? `/hotel/rooms/${editingRoom.id}` : "/hotel/rooms",
        body,
        editingRoom ? "PUT" : "POST",
      );
      setDialog("");
      setEditingRoom(null);
      await load();
      notify("Room saved");
    } catch (error) {
      notify(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function saveReservation(event) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    try {
      await api("/hotel/reservations", {
        room_id: values.room_id,
        guest_name: values.guest_name,
        guest_email: values.guest_email || null,
        guest_phone: values.guest_phone,
        check_in: values.check_in,
        check_out: values.check_out,
        deposit_amount: Math.round(Number(values.deposit_amount || 0) * 100),
      });
      setDialog("");
      await load();
      notify("Reservation created");
    } catch (error) {
      notify(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function setRoomStatus(room) {
    setBusy(true);
    try {
      await api(
        `/hotel/rooms/${room.id}`,
        { ...room, status: room.status === "ready" ? "maintenance" : "ready" },
        "PUT",
      );
      await load();
    } catch (error) {
      notify(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function updateReservation(reservation, status) {
    setBusy(true);
    try {
      await api(
        `/hotel/reservations/${reservation.id}/status`,
        { status },
        "PUT",
      );
      await load();
      notify(`Reservation ${status.replaceAll("_", " ")}`);
    } catch (error) {
      notify(error.message);
    } finally {
      setBusy(false);
    }
  }

  const readyRooms = rooms.filter((room) => room.status === "ready").length;
  const activeStays = reservations.filter(
    (reservation) => reservation.status === "checked_in",
  ).length;
  const upcoming = reservations.filter(
    (reservation) =>
      reservation.status === "booked" &&
      new Date(`${reservation.check_in}T00:00:00`) >=
        new Date(new Date().toDateString()),
  ).length;

  return (
    <>
      <PageHead
        title="Hotel and guesthouse"
        description="Rooms, guest reservations, deposits, and stay status."
      >
        <div className="hotel-actions">
          <button
            className="secondary"
            onClick={() => {
              setEditingRoom(null);
              setDialog("room");
            }}
          >
            <Plus size={16} /> Add room
          </button>
          <button
            className="primary"
            disabled={!readyRooms}
            onClick={() => setDialog("reservation")}
          >
            <CalendarDays size={16} /> Book stay
          </button>
        </div>
      </PageHead>
      <div className="metric-grid">
        <Metric
          label="Rooms ready"
          value={readyRooms}
          sub="Available for reservations"
          icon={Wrench}
        />
        <Metric
          label="Upcoming stays"
          value={upcoming}
          sub="Bookings not checked in"
          icon={CalendarDays}
        />
        <Metric
          label="Guests in house"
          value={activeStays}
          sub="Currently checked in"
          icon={Check}
        />
      </div>
      <section className="panel hotel-section">
        <div className="panel-head">
          <div>
            <h3>Rooms</h3>
            <p className="subtle">
              Room rates use the business currency shown below.
            </p>
          </div>
          <span className="subtle">{user.currency}</span>
        </div>
        {rooms.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Room</th>
                  <th>Type</th>
                  <th>Capacity</th>
                  <th>Nightly rate</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {rooms.map((room) => (
                  <tr key={room.id}>
                    <td>
                      <strong>{room.room_number}</strong>
                    </td>
                    <td>{room.room_type}</td>
                    <td>{room.capacity}</td>
                    <td>{money(room.nightly_rate, user.currency)}</td>
                    <td>
                      <Badge>{room.status}</Badge>
                    </td>
                    <td>
                      <div className="row-actions">
                        <button
                          className="text-button"
                          onClick={() => {
                            setEditingRoom(room);
                            setDialog("room");
                          }}
                        >
                          Edit
                        </button>
                        <button
                          className="text-button"
                          disabled={busy}
                          onClick={() => setRoomStatus(room)}
                        >
                          {room.status === "ready" ? "Maintenance" : "Ready"}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title="No rooms yet"
            text="Add rooms before accepting reservations."
          />
        )}
      </section>
      <section className="panel hotel-section">
        <div className="panel-head">
          <div>
            <h3>Guest reservations</h3>
            <p className="subtle">
              Deposits are recorded on the reservation; payment collection is
              not integrated yet.
            </p>
          </div>
          <button
            className="secondary"
            disabled={!readyRooms}
            onClick={() => setDialog("reservation")}
          >
            <Plus size={16} /> New reservation
          </button>
        </div>
        {reservations.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Guest</th>
                  <th>Room</th>
                  <th>Stay</th>
                  <th>Total</th>
                  <th>Deposit noted</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {reservations.map((reservation) => (
                  <tr key={reservation.id}>
                    <td>
                      <strong>{reservation.guest_name}</strong>
                      <small>{reservation.guest_phone}</small>
                      {reservation.guest_email && (
                        <small>{reservation.guest_email}</small>
                      )}
                    </td>
                    <td>
                      {reservation.room_number} · {reservation.room_type}
                    </td>
                    <td>
                      {date(reservation.check_in)} to{" "}
                      {date(reservation.check_out)}
                    </td>
                    <td>{money(reservation.total_amount, user.currency)}</td>
                    <td>{money(reservation.deposit_amount, user.currency)}</td>
                    <td>
                      <Badge>{reservation.status}</Badge>
                    </td>
                    <td>
                      <div className="row-actions">
                        {reservation.status === "booked" && (
                          <>
                            <button
                              className="text-button"
                              disabled={busy}
                              onClick={() =>
                                updateReservation(reservation, "checked_in")
                              }
                            >
                              Check in
                            </button>
                            <button
                              className="text-button danger"
                              disabled={busy}
                              onClick={() =>
                                updateReservation(reservation, "cancelled")
                              }
                            >
                              Cancel
                            </button>
                          </>
                        )}
                        {reservation.status === "checked_in" && (
                          <button
                            className="text-button"
                            disabled={busy}
                            onClick={() =>
                              updateReservation(reservation, "checked_out")
                            }
                          >
                            Check out
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title="No reservations yet"
            text="Guest stays will appear here."
          />
        )}
      </section>
      {dialog === "room" && (
        <Modal
          title={editingRoom ? "Edit room" : "Add room"}
          close={() => setDialog("")}
        >
          <form className="hotel-form" onSubmit={saveRoom}>
            <Field label="Room number">
              <input
                name="room_number"
                required
                maxLength="20"
                defaultValue={editingRoom?.room_number || ""}
              />
            </Field>
            <Field label="Room type">
              <input
                name="room_type"
                required
                maxLength="50"
                defaultValue={editingRoom?.room_type || ""}
                placeholder="Single, Double, Suite"
              />
            </Field>
            <div className="form-row">
              <Field label="Capacity">
                <input
                  name="capacity"
                  type="number"
                  min="1"
                  max="50"
                  required
                  defaultValue={editingRoom?.capacity || 2}
                />
              </Field>
              <Field label={`Nightly rate (${user.currency})`}>
                <input
                  name="nightly_rate"
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  defaultValue={
                    editingRoom
                      ? (editingRoom.nightly_rate / 100).toFixed(2)
                      : ""
                  }
                />
              </Field>
            </div>
            <Field label="Room status">
              <select
                name="status"
                defaultValue={editingRoom?.status || "ready"}
              >
                <option value="ready">Ready</option>
                <option value="maintenance">Maintenance</option>
              </select>
            </Field>
            <button className="primary full" disabled={busy}>
              Save room <Check size={16} />
            </button>
          </form>
        </Modal>
      )}
      {dialog === "reservation" && (
        <Modal title="New guest reservation" close={() => setDialog("")}>
          <form className="hotel-form" onSubmit={saveReservation}>
            <Field label="Room">
              <select name="room_id" required>
                {rooms
                  .filter((room) => room.status === "ready")
                  .map((room) => (
                    <option key={room.id} value={room.id}>
                      {room.room_number} · {room.room_type} ·{" "}
                      {money(room.nightly_rate, user.currency)} / night
                    </option>
                  ))}
              </select>
            </Field>
            <Field label="Guest name">
              <input name="guest_name" required minLength="2" maxLength="120" />
            </Field>
            <div className="form-row">
              <Field label="Guest phone">
                <input
                  name="guest_phone"
                  required
                  minLength="5"
                  maxLength="40"
                />
              </Field>
              <Field label="Guest email · optional">
                <input name="guest_email" type="email" maxLength="254" />
              </Field>
            </div>
            <div className="form-row">
              <Field label="Check in">
                <input name="check_in" type="date" required />
              </Field>
              <Field label="Check out">
                <input name="check_out" type="date" required />
              </Field>
            </div>
            <Field label={`Deposit noted (${user.currency})`}>
              <input
                name="deposit_amount"
                type="number"
                min="0"
                step="0.01"
                defaultValue="0"
              />
            </Field>
            <button className="primary full" disabled={busy}>
              Create reservation <Check size={16} />
            </button>
          </form>
        </Modal>
      )}
    </>
  );
}
