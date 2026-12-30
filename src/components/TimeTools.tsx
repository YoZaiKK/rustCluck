import { changeView } from "../motion";
import { useLanguage } from "../i18n";
import { useEffect, useState } from "react";
import type { Send, Snapshot } from "../desktop";
import { useClock } from "../useClock";

function format(ms: number, precise = false) {
  const seconds = Math.floor(ms / 1000);
  return (
    [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
      .map((n) => String(n).padStart(2, "0"))
      .join(":") + (precise ? "." + String(Math.floor(ms / 10) % 100).padStart(2, "0") : "")
  );
}
function useTick(active: boolean, interval: number) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => tick((t) => t + 1), interval);
    return () => clearInterval(id);
  }, [active, interval]);
}

export function Stopwatch({ visible }: { visible: boolean }) {
  const { t } = useLanguage();
  const [started, start] = useState<number | null>(null);
  const [elapsed, set] = useState(0);
  const [laps, record] = useState<number[]>([]);
  const [feedback, notify] = useState("");
  useTick(visible && started !== null, 40);
  if (!visible) return null;
  const read = () => elapsed + (started === null ? 0 : performance.now() - started);
  const splits = laps.map((v, i) => v - (laps[i - 1] ?? 0));
  return (
    <>
      <h2>{t("Cronómetro")}</h2>
      <div role="timer" className="digits">
        {format(read(), true)}
      </div>
      <div className="row wrap">
        <button
          className="accent"
          onClick={() => {
            if (started === null) start(performance.now());
            else {
              set(read());
              start(null);
            }
          }}
        >
          <span
            className="action-label"
            key={started !== null ? "pause" : elapsed ? "resume" : "start"}
          >
            {started !== null ? t("Pausar") : elapsed ? t("Reanudar") : t("Iniciar")}
          </span>
        </button>
        <button disabled={started === null} onClick={() => record([...laps, read()])}>
          {t("Vuelta")}
        </button>
        <button
          onClick={() =>
            changeView(() => {
              set(0);
              start(null);
              record([]);
              notify("");
            })
          }
        >
          {t("Reiniciar")}
        </button>
      </div>
      {laps.length > 0 && (
        <>
          <p>
            {t("Mejor ·")} {format(Math.min(...splits), true)}
            <br />
            {t("Media ·")} {format(laps[laps.length - 1] / laps.length, true)}
          </p>
          <button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(
                  splits
                    .map((ms, i) => [i + 1, format(ms, true), format(laps[i], true)].join("\t"))
                    .join("\n")
                );
                notify(t("Vueltas copiadas"));
              } catch {
                notify(t("No se pudo copiar"));
              }
            }}
          >
            {t("Copiar vueltas")}
          </button>{" "}
          {feedback}
          {splits.map((ms, i) => (
            <p key={i}>
              {i + 1} · {format(ms, true)} · {format(laps[i], true)}
            </p>
          ))}
        </>
      )}
    </>
  );
}

type Props = { state: Snapshot & { receivedAt: number }; send: Send };

export function Countdowns({ state, send }: Props) {
  const { t } = useLanguage();
  const [parts, set] = useState([0, 5, 0]);
  const timers = state.tools.countdowns;
  useTick(
    timers.some((t) => t.deadline !== null),
    250
  );
  const duration = ((parts[0] * 60 + parts[1]) * 60 + parts[2]) * 1000;
  return (
    <>
      <h2>{t("Temporizadores")}</h2>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const input = form.elements.namedItem("label") as HTMLInputElement;
          if (
            await send({
              type: "createCountdown",
              duration,
              label: input.value.trim() || t("Temporizador"),
            })
          )
            input.value = "";
        }}
      >
        <label>
          {t("Nombre opcional")}
          <input name="label" maxLength={80} />
        </label>
        <div className="row">
          {[t("Horas"), t("Minutos"), t("Segundos")].map((label, i) => (
            <label key={label}>
              {label}
              <input
                type="number"
                required
                min={0}
                max={i ? 59 : 23}
                value={parts[i]}
                onChange={(e) => set(parts.map((n, j) => (i === j ? Number(e.target.value) : n)))}
              />
            </label>
          ))}
        </div>
        <div className="row quick">
          {[1, 5, 10, 15, 30].map((n) => (
            <button type="button" key={n} onClick={() => set([0, n, 0])}>
              {n} min
            </button>
          ))}
        </div>
        <button disabled={!duration} className="accent">
          {t("Iniciar temporizador")}
        </button>
      </form>
      {timers.map((timer) => {
        const running = timer.deadline !== null;
        const left = Math.max(
          0,
          timer.remaining - (running ? performance.now() - state.receivedAt : 0)
        );
        return (
          <article key={timer.id}>
            <div className="row">
              <strong>{timer.label}</strong>
              <b role="timer">{format(Math.ceil(left / 1000) * 1000)}</b>
            </div>
            <div className="row">
              <button
                disabled={!left}
                onClick={() =>
                  send({ type: "countdown", id: timer.id, action: running ? "pause" : "resume" })
                }
              >
                <span className="action-label" key={running ? "pause" : "resume"}>
                  {running ? t("Pausar") : t("Reanudar")}
                </span>
              </button>
              <button onClick={() => send({ type: "countdown", id: timer.id, action: "reset" })}>
                {t("Reiniciar")}
              </button>
              <button onClick={() => send({ type: "countdown", id: timer.id, action: "stop" })}>
                {t("Eliminar")}
              </button>
            </div>
          </article>
        );
      })}
    </>
  );
}

const cities = (
  Intl as typeof Intl & { supportedValuesOf?: (key: string) => string[] }
).supportedValuesOf?.("timeZone") ?? ["America/Mexico_City", "Europe/Madrid", "Asia/Tokyo"];

export function World({ state, send }: Props) {
  const { t, locale } = useLanguage();
  const now = useClock();
  const { zones } = state.settings;
  const save = (zones: string[]) =>
    send({ type: "settings", settings: { ...state.settings, zones } });
  return (
    <>
      <h2>{t("Reloj mundial")}</h2>
      <p>
        {t("Hora local ·")} {now.toLocaleTimeString(locale)}
      </p>
      <select
        aria-label={t("Añadir zona")}
        disabled={zones.length >= 12}
        value=""
        onChange={(e) => save([...zones, e.target.value])}
      >
        <option disabled value="">
          {t("Añadir zona…")}
        </option>
        {cities
          .filter((z) => !zones.includes(z))
          .map((z) => (
            <option key={z}>{z}</option>
          ))}
      </select>
      {zones.map((timeZone) => {
        let text = t("Zona no disponible");
        try {
          const parts = new Intl.DateTimeFormat("en-GB", {
            timeZone,
            hour: "2-digit",
            hourCycle: "h23",
            timeZoneName: "longOffset",
          }).formatToParts(now);
          const offset = parts.find((p) => p.type === "timeZoneName")?.value ?? "GMT";
          const [, sign, hours, minutes] = /GMT([+-])(\d+):(\d+)/.exec(offset) ?? [
            "",
            "+",
            "0",
            "0",
          ];
          const diff =
            ((Number(hours) * 60 + Number(minutes)) * (sign === "-" ? -1 : 1) +
              now.getTimezoneOffset()) /
            60;
          const hour = Number(parts.find((p) => p.type === "hour")?.value);
          text =
            (hour >= 6 && hour < 18 ? "☀ " : "☾ ") +
            now.toLocaleString(locale, {
              timeZone,
              weekday: "short",
              hour: "2-digit",
              minute: "2-digit",
            }) +
            " · " +
            (diff > 0 ? "+" : "") +
            diff +
            " h";
        } catch {
          /* An older runtime may lack a saved time zone. */
        }
        return (
          <article key={timeZone}>
            <div className="row">
              <strong>{timeZone}</strong>
              <button onClick={() => save(zones.filter((z) => z !== timeZone))}>
                {t("Quitar")}
              </button>
            </div>
            <p>{text}</p>
          </article>
        );
      })}
    </>
  );
}
