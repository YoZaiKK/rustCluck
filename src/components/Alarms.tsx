import { changeView } from "../motion";
import { useLanguage } from "../i18n";
import { due, ordered, quickDate, relativeDate } from "../schedule";
import { useState, type Dispatch, type SetStateAction } from "react";
import { builtInSounds, type Alarm, type Schedule, type Send, type Sound } from "../desktop";

const days = ["Lu", "Ma", "Mi", "Ju", "Vi", "Sá", "Do"];

async function customSound(file: File): Promise<Sound> {
  if (file.size > 10_000_000) throw new Error("Elige un archivo de hasta 10 MB.");
  const decoder = new OfflineAudioContext(1, 80000, 16000);
  const buffer = await decoder.decodeAudioData(await file.arrayBuffer());
  if (buffer.duration < 0.1) throw new Error("El sonido es demasiado corto.");
  const source = decoder.createBufferSource();
  source.buffer = buffer;
  source.connect(decoder.destination);
  source.start();
  const samples = (await decoder.startRendering()).getChannelData(0);
  let binary = "";
  for (const sample of samples.subarray(0, Math.round(buffer.duration * 16000))) {
    binary += String.fromCharCode(Math.max(0, Math.min(255, Math.round(128 + 128 * sample))));
  }
  return { custom: btoa(binary) };
}

function blank(): Alarm {
  return {
    id: 0,
    label: "",
    ...quickDate(5),
    enabled: true,
    sound: "digital",
    volume: 70,
    snooze: 5,
    notify: true,
  };
}

function AlarmForm({
  alarm: a,
  send,
  close,
  edit,
}: {
  alarm: Alarm;
  send: Send;
  close: () => void;
  edit: Dispatch<SetStateAction<Alarm | undefined>>;
}) {
  const { t } = useLanguage();
  const [audioError, fail] = useState("");
  const [busy, wait] = useState(false);
  function patch(p: Partial<Alarm>) {
    const update = () => edit((old) => (old && old.id === a.id ? { ...old, ...p } : old));
    if (p.monthly !== undefined || (p.days !== undefined && !!p.days !== !!a.days)) {
      changeView(update);
    } else update();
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
      <h2>{a.id ? t("Editar alarma") : t("Nueva alarma")}</h2>
      <div className="row">
        <label>
          {t("Nombre")}
          <input
            autoFocus
            required
            maxLength={80}
            value={a.label}
            onChange={(e) => patch({ label: e.target.value })}
          />
        </label>
        <label>
          {t("Hora")}
          <input
            required
            type="time"
            value={a.time}
            onChange={(e) => patch({ time: e.target.value })}
          />
        </label>
      </div>
      <div className="row quick">
        {[5, 10, 15, 30, 60].map((n) => (
          <button
            key={n}
            type="button"
            onClick={() =>
              patch({ ...quickDate(n), monthly: false, interval: 0, resumeDate: null })
            }
          >
            {n === 60 ? "+1 h" : "+" + n + " min"}
          </button>
        ))}
      </div>
      <label>
        {t("Repetición")}
        <select
          value={a.monthly ? -2 : a.interval ? -3 : [0, 127, 31, 96].includes(a.days) ? a.days : -1}
          onChange={(e) => {
            const mask = Number(e.target.value);
            patch({
              days: mask === -1 ? 1 : Math.max(0, mask),
              date: a.date ?? blank().date,
              monthly: mask === -2,
              interval: mask === -3 ? 2 : 0,
              resumeDate: null,
            });
          }}
        >
          <option value="0">{t("Una vez")}</option>
          <option value="127">{t("Todos los días")}</option>
          <option value="31">{t("Lunes a viernes")}</option>
          <option value="96">{t("Fines de semana")}</option>
          <option value="-2">{t("Mensual")}</option>
          <option value="-3">{t("Cada N días")}</option>
          <option value="-1">{t("Personalizada")}</option>
        </select>
      </label>
      {!!a.interval && (
        <label>
          {t("Cada cuántos días")}
          <input
            type="number"
            required
            min={1}
            max={365}
            value={a.interval}
            onChange={(e) => patch({ interval: Number(e.target.value) || 1 })}
          />
        </label>
      )}
      {a.monthly && <p>{t("Se omiten los meses que no tengan el día elegido.")}</p>}
      {!!(a.monthly || a.interval || a.days) && (
        <label>
          {t("Suspender hasta (opcional)")}
          <input
            type="date"
            value={a.resumeDate ?? ""}
            onChange={(e) => patch({ resumeDate: e.target.value || null })}
          />
        </label>
      )}
      {!a.days ? (
        <label>
          {t("Fecha")}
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
              key={t(day)}
              aria-pressed={!!(a.days & (1 << i))}
              onClick={() =>
                patch({
                  days: a.days ^ (1 << i),
                  date: a.date ?? blank().date,
                  resumeDate: a.days === 1 << i ? null : a.resumeDate,
                })
              }
            >
              {t(day)}
            </button>
          ))}
        </div>
      )}
      <div className="row">
        <label>
          {t("Sonido")}
          <select
            name="sound"
            value={typeof a.sound === "string" ? a.sound : "custom"}
            disabled={busy}
            onChange={(e) => {
              fail("");
              patch({ sound: e.target.value as keyof typeof builtInSounds });
            }}
          >
            {typeof a.sound !== "string" && <option value="custom">{t("Personalizado")}</option>}
            <optgroup label={t("Sonidos incluidos")}>
              {Object.entries(builtInSounds).map(([key, value]) => (
                <option value={key} key={key}>
                  {t(value)}
                </option>
              ))}
            </optgroup>
          </select>
        </label>
        <label>
          {t("Posponer (min)")}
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
          {t("Volumen ·")} {a.volume}%
          <input
            type="range"
            value={a.volume}
            onChange={(e) => patch({ volume: Number(e.target.value) })}
          />
        </label>
        <button
          type="button"
          disabled={busy}
          onClick={() => send({ type: "preview", sound: a.sound, volume: a.volume })}
        >
          {t("Escuchar")}
        </button>
        <button type="button" onClick={() => send({ type: "silence" })}>
          {t("Silenciar")}
        </button>
      </div>
      <label>
        {t("Audio propio (opcional) · primeros 5 segundos")}
        <input
          type="file"
          accept="audio/*"
          disabled={busy}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            e.target.value = "";
            wait(true);
            fail("");
            try {
              patch({ sound: await customSound(file) });
            } catch (err) {
              fail(String(err));
            } finally {
              wait(false);
            }
          }}
        />
      </label>
      {audioError && <p role="alert">{audioError}</p>}
      <label>
        {t("Máximo de aplazamientos")}
        <input
          type="number"
          min={0}
          max={255}
          placeholder={t("Sin límite")}
          value={a.maxSnoozes ?? ""}
          onChange={(e) => patch({ maxSnoozes: e.target.value ? Number(e.target.value) : null })}
        />
      </label>
      <label>
        <input
          type="checkbox"
          checked={!!a.fade}
          onChange={(e) => patch({ fade: e.target.checked })}
        />
        {t("Subir el volumen gradualmente")}
      </label>
      <label>
        <input
          type="checkbox"
          checked={a.notify}
          onChange={(e) => patch({ notify: e.target.checked })}
        />
        {t("Notificación del sistema")}
      </label>
      <div className="row">
        <button className="accent" disabled={busy}>
          {t("Guardar alarma")}
        </button>
        <button type="button" onClick={close}>
          {t("Cancelar")}
        </button>
      </div>
    </form>
  );
}

export { blank };
export function Alarms({
  alarms,
  send,
  editing,
  edit,
}: {
  alarms: Schedule[];
  send: Send;
  editing?: Alarm;
  edit: Dispatch<SetStateAction<Alarm | undefined>>;
}) {
  const { t, locale } = useLanguage();
  const [query, search] = useState("");
  const [filter, select] = useState("all");
  const rows = ordered(alarms).filter(
    ({ alarm }) =>
      alarm.label.toLowerCase().includes(query.trim().toLowerCase()) &&
      (filter === "all" || alarm.enabled === (filter === "on"))
  );
  const [deleting, confirm] = useState<number>();
  if (editing)
    return (
      <AlarmForm
        edit={edit}
        alarm={editing}
        close={() => changeView(() => edit(undefined))}
        send={send}
      />
    );
  return (
    <>
      <div className="row">
        <h2>{t("Alarmas")}</h2>
        <button className="accent" onClick={() => changeView(() => edit(blank()))}>
          {t("+ Nueva alarma")}
        </button>
      </div>
      {alarms.length === 0 && <p>{t("No hay alarmas programadas.")}</p>}
      {alarms.length > 0 && (
        <div className="row">
          <input
            type="search"
            aria-label={t("Buscar alarma")}
            placeholder={t("Buscar alarma")}
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <select
            aria-label={t("Filtrar alarmas")}
            value={filter}
            onChange={(e) => {
              const value = e.target.value;
              changeView(() => select(value));
            }}
          >
            <option value="all">{t("Todas")}</option>
            <option value="on">{t("Activas")}</option>
            <option value="off">{t("Inactivas")}</option>
          </select>
        </div>
      )}
      {!!alarms.length && !rows.length && <p>{t("Sin resultados.")}</p>}
      {rows.map((s) => {
        const { alarm: a, snoozed } = s;
        const next = due(s);
        const recurring = !!(a.days || a.monthly || a.interval);
        return (
          <article key={a.id}>
            <div className="row">
              <b>{a.time}</b>
              <strong>{a.label}</strong>
              <label>
                <input
                  type="checkbox"
                  checked={a.enabled}
                  onChange={(e) =>
                    send({ type: "save", alarm: { ...a, enabled: e.target.checked } })
                  }
                />
                {t("Activa")}
              </label>
            </div>
            <p>
              {a.monthly
                ? t("Mensual · ")
                : a.interval
                  ? t("Cada ") + a.interval + t(" días · ")
                  : ""}
              {a.date ??
                days
                  .filter((_, i) => a.days & (1 << i))
                  .map(t)
                  .join(" · ")}
            </p>
            {next !== null && snoozed === null && recurring && (
              <p>
                {t("Próxima ·")} {relativeDate(next, new Date(), locale)}
              </p>
            )}
            {snoozed !== null && (
              <p>
                {t("Pospuesta hasta las")} {new Date(snoozed).toLocaleTimeString(locale)}
                <button onClick={() => send({ type: "dismiss", id: a.id })}>
                  {t("Descartar")}
                </button>
              </p>
            )}
            {deleting === a.id ? (
              <div className="row">
                <button onClick={() => send({ type: "delete", id: a.id })}>
                  {t("Confirmar eliminación")}
                </button>
                <button onClick={() => changeView(() => confirm(undefined))}>
                  {t("Cancelar")}
                </button>
              </div>
            ) : (
              <div className="row wrap">
                <button onClick={() => changeView(() => edit(a))}>{t("Editar")}</button>
                <button onClick={() => changeView(() => edit({ ...a, id: 0, enabled: true }))}>
                  {t("Duplicar")}
                </button>
                {recurring && a.enabled && s.active === null && (
                  <button onClick={() => send({ type: "skipAlarm", id: a.id })}>
                    {t("Omitir próxima")}
                  </button>
                )}
                <button onClick={() => changeView(() => confirm(a.id))}>{t("Eliminar")}</button>
              </div>
            )}
          </article>
        );
      })}
      <p>{t("Las alarmas siguen activas en la bandeja. Salir de rustclock detiene los avisos.")}</p>
    </>
  );
}
