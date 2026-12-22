import { useState } from "react";
import type { Alarm, Schedule, Send, Sound } from "../desktop";

const days = ["Lu", "Ma", "Mi", "Ju", "Vi", "Sá", "Do"];
const sounds = { bell: "Campana", chime: "Campanilla", digital: "Digital", gentle: "Suave" };

function blank(): Alarm {
  const date = new Date(Date.now() + 5 * 60_000);
  const iso = new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString();
  return {
    id: 0,
    label: "",
    time: iso.slice(11, 16),
    date: iso.slice(0, 10),
    days: 0,
    enabled: true,
    sound: "digital",
    volume: 70,
    snooze: 5,
    notify: true,
  };
}

function AlarmForm({ alarm, send, close }: { alarm: Alarm; send: Send; close: () => void }) {
  const [a, set] = useState(alarm);
  const [busy, wait] = useState(false);
  function patch(p: Partial<Alarm>) {
    set((old) => ({ ...old, ...p }));
  }
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        wait(true);
        if (
          await send({
            type: "save",
            alarm: { ...a, label: a.label.trim(), date: a.days ? null : a.date },
          })
        )
          close();
        wait(false);
      }}
    >
      <h2>{a.id ? "Editar alarma" : "Nueva alarma"}</h2>
      <div className="row">
        <label>
          Nombre
          <input
            autoFocus
            required
            maxLength={80}
            value={a.label}
            onChange={(e) => patch({ label: e.target.value })}
          />
        </label>
        <label>
          Hora
          <input
            required
            type="time"
            value={a.time}
            onChange={(e) => patch({ time: e.target.value })}
          />
        </label>
      </div>
      <label>
        Repetición
        <select
          value={[0, 127, 31, 96].includes(a.days) ? a.days : -1}
          onChange={(e) => {
            const mask = Number(e.target.value);
            patch({ days: mask === -1 ? 1 : mask, date: a.date ?? blank().date });
          }}
        >
          <option value="0">Una vez</option>
          <option value="127">Todos los días</option>
          <option value="31">Lunes a viernes</option>
          <option value="96">Fines de semana</option>
          <option value="-1">Personalizada</option>
        </select>
      </label>
      {!a.days ? (
        <label>
          Fecha
          <input
            type="date"
            required
            value={a.date ?? ""}
            onChange={(e) => patch({ date: e.target.value })}
          />
        </label>
      ) : (
        <div className="row days">
          {days.map((day, i) => (
            <button
              type="button"
              key={day}
              aria-pressed={!!(a.days & (1 << i))}
              onClick={() => patch({ days: a.days ^ (1 << i), date: a.date ?? blank().date })}
            >
              {day}
            </button>
          ))}
        </div>
      )}
      <div className="row">
        <label>
          Sonido
          <select value={a.sound} onChange={(e) => patch({ sound: e.target.value as Sound })}>
            {Object.entries(sounds).map(([key, value]) => (
              <option value={key} key={key}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <label>
          Posponer (min)
          <input
            type="number"
            required
            min="1"
            max="60"
            value={a.snooze || ""}
            onChange={(e) => patch({ snooze: Number(e.target.value) })}
          />
        </label>
      </div>
      <div className="row">
        <label>
          Volumen · {a.volume}%
          <input
            type="range"
            value={a.volume}
            onChange={(e) => patch({ volume: Number(e.target.value) })}
          />
        </label>
        <button
          type="button"
          onClick={() => send({ type: "preview", sound: a.sound, volume: a.volume })}
        >
          Escuchar
        </button>
        <button type="button" onClick={() => send({ type: "silence" })}>
          Silenciar
        </button>
      </div>
      <label>
        <input
          type="checkbox"
          checked={a.notify}
          onChange={(e) => patch({ notify: e.target.checked })}
        />
        Notificación del sistema
      </label>
      <div className="row">
        <button className="accent" disabled={busy}>
          Guardar alarma
        </button>
        <button type="button" onClick={close}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

export function Alarms({ alarms, send }: { alarms: Schedule[]; send: Send }) {
  const [editing, edit] = useState<Alarm>();
  const [deleting, confirm] = useState<number>();
  if (editing) return <AlarmForm alarm={editing} close={() => edit(undefined)} send={send} />;
  return (
    <>
      <div className="row">
        <h2>Alarmas</h2>
        <button className="accent" onClick={() => edit(blank())}>
          + Nueva alarma
        </button>
      </div>
      {alarms.length === 0 && <p>No hay alarmas programadas.</p>}
      {alarms.map(({ alarm: a, snoozed }) => (
        <article key={a.id}>
          <div className="row">
            <b>{a.time}</b>
            <strong>{a.label}</strong>
            <label>
              <input
                type="checkbox"
                checked={a.enabled}
                onChange={(e) => send({ type: "save", alarm: { ...a, enabled: e.target.checked } })}
              />
              Activa
            </label>
          </div>
          <p>{a.date ?? days.filter((_, i) => a.days & (1 << i)).join(" · ")}</p>
          {snoozed !== null && (
            <p>
              Pospuesta hasta las {new Date(snoozed).toLocaleTimeString("es-MX")}
              <button onClick={() => send({ type: "dismiss", id: a.id })}>Descartar</button>
            </p>
          )}
          {deleting === a.id ? (
            <div className="row">
              <button onClick={() => send({ type: "delete", id: a.id })}>
                Confirmar eliminación
              </button>
              <button onClick={() => confirm(undefined)}>Cancelar</button>
            </div>
          ) : (
            <div className="row">
              <button onClick={() => edit(a)}>Editar</button>
              <button onClick={() => confirm(a.id)}>Eliminar</button>
            </div>
          )}
        </article>
      ))}
      <p>Las alarmas siguen activas en la bandeja. Salir de rustclock detiene los avisos.</p>
    </>
  );
}
