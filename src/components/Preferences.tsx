import { useState } from "react";
import type { Settings, Send, Snapshot } from "../desktop";

export function Preferences({ state, send }: { state: Snapshot; send: Send }) {
  const [draft, setDraft] = useState<Partial<Settings>>({});
  const s = { ...state.settings, ...draft };
  const toggle = (
    key: "top" | "locked" | "startHidden" | "autoBreak" | "autoFocus" | "muted" | "notifications",
    text: string
  ) => (
    <label>
      <input
        type="checkbox"
        checked={s[key]}
        onChange={(e) => setDraft({ ...draft, [key]: e.target.checked })}
      />
      {text}
    </label>
  );
  const minutes = (key: "focus" | "short" | "long" | "cycles", text: string) => (
    <label>
      {text}
      <input
        type="number"
        min={1}
        max={key === "cycles" ? 12 : 180}
        required
        value={s[key] || ""}
        onChange={(e) => setDraft({ ...draft, [key]: Number(e.target.value) })}
      />
    </label>
  );
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (await send({ type: "settings", settings: s })) setDraft({});
      }}
    >
      <h2>Preferencias</h2>
      <label>
        <input
          type="checkbox"
          checked={state.autostart}
          onChange={(e) => send({ type: "autostart", enabled: e.target.checked })}
        />
        Iniciar con el sistema · cambio inmediato
      </label>
      {toggle("startHidden", "Iniciar en la bandeja al entrar al sistema")}
      {toggle("top", "Siempre visible")}
      {toggle("locked", "Bloquear posición")}
      <h3>Pomodoro · minutos</h3>
      <div className="row">
        {minutes("focus", "Enfoque")}
        {minutes("short", "Breve")}
        {minutes("long", "Largo")}
        {minutes("cycles", "Sesiones")}
      </div>
      {toggle("autoBreak", "Iniciar descansos automáticamente")}
      {toggle("autoFocus", "Iniciar el siguiente enfoque automáticamente")}
      <h3>Sonido y avisos</h3>
      {toggle("muted", "Silenciar todos los sonidos de rustclock")}
      {toggle("notifications", "Mostrar notificaciones del sistema")}
      <label>
        Volumen de Pomodoro · {s.volume}%
        <input
          type="range"
          value={s.volume}
          onChange={(e) => setDraft({ ...draft, volume: Number(e.target.value) })}
        />
      </label>
      <div className="row">
        <button className="accent" disabled={!Object.keys(draft).length}>
          Guardar cambios
        </button>
        <button type="button" onClick={() => send({ type: "test" })}>
          Probar notificación
        </button>
      </div>
    </form>
  );
}
