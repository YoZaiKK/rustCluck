import { Language, translator } from "./i18n";
import { Backup } from "./components/Backup";
import { useEffect, useState, type CSSProperties, type MouseEvent } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { FaceLibrary } from "./components/clock/FaceLibrary";
import { ClockComponent } from "./components/clock/clock.component";
import { CloseButtonComponent } from "./components/closeButton/closeButton.component";
import { Alarms, blank } from "./components/Alarms";
import { Pomodoro } from "./components/Pomodoro";
import { Preferences } from "./components/Preferences";
import { version } from "../package.json";
import { due, ordered } from "./schedule";
import { Reports } from "./components/Reports";
import { Countdowns, Stopwatch, World } from "./components/TimeTools";
import { useDesktop, type Alarm, type Settings } from "./desktop";
import "./App.css";
import { changeView, useStageMotion } from "./motion";
import "./panels.css";
import "./motion.css";

const tabs = {
  clock: "Reloj",
  pomodoro: "Pomodoro",
  alarms: "Alarmas",
  settings: "Ajustes",
  more: "Más",
} as const;

const extras = {
  faces: "Esferas del reloj",
  stats: "Estadísticas",
  tasks: "Tareas",
  history: "Historial de alarmas",
  countdown: "Temporizadores",
  stopwatch: "Cronómetro",
  world: "Reloj mundial",
  backup: "Copia de seguridad",
  about: "Acerca de",
} as const;

function App() {
  const { state, feedback, page, navigate, send, visible, error, setError } = useDesktop();
  const [draft, setDraft] = useState<Partial<Settings>>({});
  const [editing, edit] = useState<Alarm>();
  const [libraryOrigin, setLibraryOrigin] = useState<"more" | "settings">("more");
  function openLibrary(origin: "more" | "settings") {
    setLibraryOrigin(origin);
    navigate("faces");
  }
  const stage = useStageMotion();
  const settings = state?.settings;
  const english = settings?.english ?? false;
  const t = translator(english);
  useEffect(() => {
    document.documentElement.lang = english ? "en" : "es";
  }, [english]);
  const upcoming = ordered(state?.alarms ?? []).find((a) => due(a) != null);
  useEffect(() => {
    if (!state) return;
    const { timer } = state;
    function keyboard(e: KeyboardEvent) {
      if (e.repeat || e.altKey || e.metaKey || e.shiftKey || e.isComposing) return;
      if (e.key === "Escape") {
        if (page === "alarms" && editing) changeView(() => edit(undefined));
        else navigate("clock");
      } else if ((e.target as HTMLElement)?.closest?.("input,select,textarea,[contenteditable]"))
        return;
      else if (e.ctrlKey && /^[1-4]$/.test(e.key)) {
        navigate((["clock", "pomodoro", "alarms", "settings"] as const)[Number(e.key) - 1]);
      } else if (e.ctrlKey && e.key.toLowerCase() === "n") {
        if (page === "alarms") {
          if (!editing) changeView(() => edit(blank()));
        } else {
          navigate("alarms", () => {
            if (!editing) edit(blank());
          });
        }
      } else if (
        !e.ctrlKey &&
        e.code === "Space" &&
        page === "pomodoro" &&
        !(e.target as HTMLElement)?.closest?.("button:not(nav button)")
      ) {
        void send({
          type: "timer",
          action: timer.deadline !== null ? "pause" : timer.paused ? "resume" : "start",
        });
      } else return;
      e.preventDefault();
    }
    window.addEventListener("keydown", keyboard);
    return () => window.removeEventListener("keydown", keyboard);
  }, [state, page, navigate, send, editing]);
  function handleMouseDown(event: MouseEvent<HTMLElement>) {
    if (event.button !== 0 || state?.settings.locked) return;
    const target = event.target as Element;
    if (target.closest("button, input, select, label, textarea, a, [data-no-drag]")) return;
    event.preventDefault();
    try {
      void getCurrentWindow().startDragging().catch(console.error);
    } catch (e) {
      console.error(e);
    }
  }

  const rings = state?.alarms.filter((s) => s.ringing !== null) ?? [];
  const panel = page !== "clock" && page !== "pomodoro";
  return (
    <Language.Provider value={english}>
      <main
        className={"container" + (state?.settings.locked ? " locked" : "")}
        style={
          settings &&
          ({
            "--scale": settings.compact ? 0.6 : settings.scale / 100,
          } as CSSProperties)
        }
        onMouseDown={handleMouseDown}
      >
        <div ref={stage} className={"clock-stage" + (page !== "clock" ? " expanded" : "")}>
          <section className="panel" data-no-drag hidden={page !== "stopwatch"}>
            <Stopwatch visible={visible && page === "stopwatch"} />
          </section>
          {page === "stopwatch" ? null : panel && state ? (
            <section className="panel" data-no-drag key={page}>
              {page === "alarms" && (
                <Alarms alarms={state.alarms} send={send} editing={editing} edit={edit} />
              )}
              {page === "settings" && (
                <Preferences
                  state={state}
                  send={send}
                  draft={draft}
                  setDraft={setDraft}
                  faces={() => openLibrary("settings")}
                  about={() => navigate("about")}
                />
              )}
              {page === "faces" && (
                <FaceLibrary
                  state={state}
                  next={upcoming}
                  send={send}
                  cancel={() => navigate(libraryOrigin)}
                  applied={() => {
                    // A pending reset may contain a face ID. Keep unrelated edits.
                    setDraft(({ faceId, ...other }) => other);
                    navigate("clock");
                  }}
                />
              )}
              {page === "more" && (
                <>
                  <h2>{t("Herramientas")}</h2>
                  <div className="tools">
                    {(Object.keys(extras) as (keyof typeof extras)[]).map((p) => (
                      <button
                        key={p}
                        onClick={() => (p === "faces" ? openLibrary("more") : navigate(p))}
                      >
                        {t(extras[p])}
                      </button>
                    ))}
                  </div>
                </>
              )}
              {page === "countdown" && visible && <Countdowns state={state} send={send} />}
              {page === "world" && visible && <World state={state} send={send} />}
              {visible && ["stats", "history", "tasks"].includes(page) && (
                <Reports page={page} state={state} send={send} />
              )}
              {page === "backup" && (
                <Backup
                  send={send}
                  restored={() => {
                    setDraft({});
                    edit(undefined);
                    navigate("clock");
                  }}
                />
              )}
              {page === "about" && (
                <>
                  <h2>rustclock · {version}</h2>
                  <p>{t("Reloj de escritorio, Pomodoro y alarmas.")}</p>
                  <p>{t("Cerrar oculta el reloj. Para salir, usa el menú de la bandeja.")}</p>
                  <p>
                    {t(
                      "Ctrl + 1–4 · cambiar de vista. Ctrl + N · nueva alarma. Esc · volver. Espacio · iniciar o pausar Pomodoro."
                    )}
                  </p>
                </>
              )}
            </section>
          ) : (
            <div className={"clock-container" + (page === "clock" ? " face" : "")}>
              {visible &&
                (page === "pomodoro" && state ? (
                  <Pomodoro state={state} send={send} />
                ) : (
                  <ClockComponent settings={settings} next={upcoming} state={state} />
                ))}
            </div>
          )}
          <div className="close-button" title={t("Ocultar en la bandeja")}>
            <CloseButtonComponent />
          </div>
          {state && (
            <nav aria-label={t("Modos")}>
              {(Object.keys(tabs) as (keyof typeof tabs)[]).map((key) => (
                <button
                  key={key}
                  aria-pressed={page === key || (key === "more" && page in extras)}
                  onClick={() => navigate(key)}
                >
                  {t(tabs[key])}
                </button>
              ))}
            </nav>
          )}
        </div>
        {feedback && (
          <div className="feedback" role="status">
            {t(feedback)}
          </div>
        )}
        {(error || rings.length > 0 || !!state?.messages.length) && (
          <aside className="alerts" data-no-drag>
            {rings.map(({ alarm: a, snoozes }) => (
              <article key={a.id} role="alert">
                <strong>
                  {a.time} · {a.label}
                </strong>
                <div className="row">
                  {(a.maxSnoozes == null || snoozes < a.maxSnoozes) && (
                    <button className="accent" onClick={() => send({ type: "snooze", id: a.id })}>
                      {t("Posponer")} {a.snooze} min
                    </button>
                  )}
                  <button onClick={() => send({ type: "dismiss", id: a.id })}>
                    {t("Descartar")}
                  </button>
                </div>
              </article>
            ))}
            {state?.messages.map(({ id, text }) => (
              <article role="status" key={"notice-" + id}>
                {text}{" "}
                <button onClick={() => send({ type: "acknowledge", id })}>{t("Aceptar")}</button>
              </article>
            ))}
            {error && (
              <article role="alert">
                {error}{" "}
                <button onClick={() => changeView(() => setError(""), "notice")}>
                  {t("Cerrar aviso")}
                </button>
              </article>
            )}
          </aside>
        )}
      </main>
    </Language.Provider>
  );
}

export default App;
