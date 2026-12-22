import type { MouseEvent } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ClockComponent } from "./components/clock/clock.component";
import { CloseButtonComponent } from "./components/closeButton/closeButton.component";
import { Alarms } from "./components/Alarms";
import { Pomodoro } from "./components/Pomodoro";
import { Preferences } from "./components/Preferences";
import { useDesktop } from "./desktop";
import "./App.css";
import "./panels.css";

const tabs = {
  clock: "Reloj",
  pomodoro: "Pomodoro",
  alarms: "Alarmas",
  settings: "Ajustes",
} as const;

function App() {
  const { state, page, navigate, send, visible, error, setError } = useDesktop();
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
  const panel = page === "alarms" || page === "settings" || page === "about";
  return (
    <main
      className={"container" + (state?.settings.locked ? " locked" : "")}
      onMouseDown={handleMouseDown}
    >
      <div className={"clock-stage" + (page !== "clock" ? " expanded" : "")}>
        {panel && state ? (
          <section className="panel" data-no-drag key={page}>
            {page === "alarms" && <Alarms alarms={state.alarms} send={send} />}
            {page === "settings" && <Preferences state={state} send={send} />}
            {page === "about" && (
              <>
                <h2>rustclock · 0.5.0</h2>
                <p>Reloj de escritorio, Pomodoro y alarmas.</p>
                <p>Cerrar oculta el reloj. Para salir, usa el menú de la bandeja.</p>
              </>
            )}
          </section>
        ) : (
          <div className="clock-container">
            {visible &&
              (page === "pomodoro" && state ? (
                <Pomodoro state={state} send={send} />
              ) : (
                <ClockComponent />
              ))}
          </div>
        )}
        <div className="close-button" title="Ocultar en la bandeja">
          <CloseButtonComponent />
        </div>
        {state && (
          <nav aria-label="Modos">
            {(Object.keys(tabs) as (keyof typeof tabs)[]).map((key) => (
              <button key={key} aria-pressed={page === key} onClick={() => navigate(key)}>
                {tabs[key]}
              </button>
            ))}
          </nav>
        )}
      </div>
      {(error || rings.length > 0 || state?.message) && (
        <aside className="alerts" data-no-drag>
          {rings.map(({ alarm: a }) => (
            <article key={a.id} role="alert">
              <strong>
                {a.time} · {a.label}
              </strong>
              <div className="row">
                <button className="accent" onClick={() => send({ type: "snooze", id: a.id })}>
                  Posponer {a.snooze} min
                </button>
                <button onClick={() => send({ type: "dismiss", id: a.id })}>Descartar</button>
              </div>
            </article>
          ))}
          {state?.message && (
            <article role="status">
              {state.message} <button onClick={() => send({ type: "silence" })}>Aceptar</button>
            </article>
          )}
          {error && (
            <article role="alert">
              {error} <button onClick={() => setError("")}>Cerrar aviso</button>
            </article>
          )}
        </aside>
      )}
    </main>
  );
}

export default App;
