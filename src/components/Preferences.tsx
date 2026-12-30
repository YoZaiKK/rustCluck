import { useLanguage } from "../i18n";
import { activeFace, changePalette, facePalette } from "./clock/designs";
import { defaults } from "../desktop";
import type { Settings, Send, Snapshot } from "../desktop";

const presets = [
  ["Clásico", 25, 5, 15],
  ["Profundo", 50, 10, 30],
  ["Rápido", 15, 3, 10],
  ["Extendido", 90, 15, 30],
] as const;
const palettes = [
  ["Clásico", "#2fa46a", "#ffffff", "#fb2c36"],
  ["Blanco", "#ffffff", "#ffffff", "#d1d1d1"],
  ["Medianoche", "#b19cff", "#ede7ff", "#ffafe0"],
  ["Ámbar", "#ffbc54", "#fff3d7", "#ff7a3c"],
  ["Océano", "#59c8ff", "#dcf7ff", "#58ffd3"],
] as const;

export function Preferences({
  state,
  send,
  draft,
  setDraft,
  about,
  faces,
}: {
  state: Snapshot;
  send: Send;
  draft: Partial<Settings>;
  setDraft: (draft: Partial<Settings>) => void;
  about: () => void;
  faces: () => void;
}) {
  const { t } = useLanguage();
  const s = { ...state.settings, ...draft };
  const palette = facePalette(s, activeFace(s));
  const toggle = (
    key:
      | "shortcuts"
      | "compact"
      | "showDate"
      | "twelve"
      | "seconds"
      | "top"
      | "locked"
      | "startHidden"
      | "autoBreak"
      | "autoFocus"
      | "muted"
      | "notifications",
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
      <h2>{t("Preferencias")}</h2>
      <label>
        {t("Idioma")}
        <select
          value={s.english ? "en" : "es"}
          onChange={(e) => setDraft({ ...draft, english: e.target.value === "en" })}
        >
          <option value="es">Español</option>
          <option value="en">English</option>
        </select>
      </label>
      <label>
        <input
          type="checkbox"
          checked={state.autostart}
          onChange={(e) => send({ type: "autostart", enabled: e.target.checked })}
        />
        {t("Iniciar con el sistema · cambio inmediato")}
      </label>
      {toggle("startHidden", t("Iniciar en la bandeja al entrar al sistema"))}
      {toggle("top", t("Siempre visible"))}
      {toggle("locked", t("Bloquear posición"))}
      <h3>{t("Reloj")}</h3>
      <button type="button" onClick={faces}>
        {t("Esferas del reloj")}
      </button>
      {toggle("shortcuts", t("Atajos globales al reiniciar rustclock"))}
      <small>
        {t("Ctrl + Mayús + R · mostrar u ocultar. Ctrl + Mayús + P · iniciar, pausar o reanudar.")}
      </small>
      {toggle("compact", t("Reloj compacto"))}
      {toggle("showDate", t("Mostrar fecha"))}
      {toggle("seconds", t("Mostrar segundos"))}
      {toggle("twelve", t("Formato de 12 horas"))}
      <div className="row wrap">
        {palettes.map(([name, accent, ink, secondColor]) => (
          <button
            type="button"
            key={name}
            style={{ color: accent }}
            onClick={() =>
              setDraft({ ...draft, ...changePalette(s, { accent, ink, secondColor }) })
            }
          >
            {t(name)}
          </button>
        ))}
      </div>
      <div className="row">
        {(["accent", "ink", "secondColor"] as const).map((key, i) => (
          <label key={key}>
            {[t("Acento"), t("Texto"), t("Segundos")][i]}
            <input
              type="color"
              value={palette[key]}
              onChange={(e) =>
                setDraft({ ...draft, ...changePalette(s, { ...palette, [key]: e.target.value }) })
              }
            />
          </label>
        ))}
      </div>
      <div className="row">
        {(["scale", "opacity"] as const).map((key, i) => (
          <label key={key}>
            {i ? t("Fondo") : t("Tamaño")} · {s[key]}%
            <input
              type="range"
              min={i ? 0 : 55}
              value={s[key]}
              onChange={(e) => setDraft({ ...draft, [key]: Number(e.target.value) })}
            />
          </label>
        ))}
      </div>
      <h3>{t("Pomodoro · minutos")}</h3>
      <div className="row quick">
        {presets.map(([name, focus, short, long]) => (
          <button
            type="button"
            key={name}
            title={[focus, short, long].join(" / ")}
            onClick={() => setDraft({ ...draft, focus, short, long })}
          >
            {t(name)}
          </button>
        ))}
      </div>
      <label>
        {t("Objetivo diario de sesiones")}
        <input
          type="number"
          min={1}
          max={100}
          required
          value={s.goal || ""}
          onChange={(e) => setDraft({ ...draft, goal: Number(e.target.value) })}
        />
      </label>
      <div className="row">
        {minutes("focus", t("Enfoque"))}
        {minutes("short", t("Breve"))}
        {minutes("long", t("Largo"))}
        {minutes("cycles", t("Sesiones"))}
      </div>
      {toggle("autoBreak", t("Iniciar descansos automáticamente"))}
      {toggle("autoFocus", t("Iniciar el siguiente enfoque automáticamente"))}
      <h3>{t("Sonido y avisos")}</h3>
      {toggle("muted", t("Silenciar todos los sonidos de rustclock"))}
      {toggle("notifications", t("Mostrar notificaciones del sistema"))}
      <label>
        {t("Volumen de Pomodoro ·")} {s.volume}%
        <input
          type="range"
          value={s.volume}
          onChange={(e) => setDraft({ ...draft, volume: Number(e.target.value) })}
        />
      </label>
      <div className="row">
        <button type="button" onClick={() => setDraft({ ...defaults, zones: s.zones })}>
          {t("Restablecer valores")}
        </button>
        <button type="button" onClick={about}>
          {t("Acerca de")}
        </button>
      </div>
      <div className="row sticky">
        <button className="accent" disabled={!Object.keys(draft).length}>
          {t("Guardar cambios")}
        </button>
        <button type="button" onClick={() => send({ type: "test" })}>
          {t("Probar notificación")}
        </button>
      </div>
    </form>
  );
}
