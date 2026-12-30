import { useLanguage } from "../i18n";
import { useEffect, useState } from "react";
import type { Send, Snapshot } from "../desktop";

export function Pomodoro({
  state,
  send,
}: {
  state: Snapshot & { receivedAt: number };
  send: Send;
}) {
  const { t } = useLanguage();
  const { timer, settings, receivedAt } = state;
  const running = timer.deadline !== null;
  const end = receivedAt + timer.remaining;
  const [left, setLeft] = useState(() =>
    running ? Math.max(0, end - performance.now()) : timer.remaining
  );
  useEffect(() => {
    let timeout: number;
    function sync() {
      const remaining = running ? Math.max(0, end - performance.now()) : timer.remaining;
      setLeft(remaining);
      if (running && remaining > 0) timeout = window.setTimeout(sync, remaining % 1000 || 1000);
    }
    sync();
    return () => window.clearTimeout(timeout);
  }, [end, timer, running]);
  const seconds = Math.ceil(left / 1000);
  const display = [Math.floor(seconds / 60), seconds % 60]
    .map((t) => String(t).padStart(2, "0"))
    .join(":");
  const phase = { focus: t("Enfoque"), short: t("Descanso breve"), long: t("Descanso largo") }[
    timer.phase
  ];
  const action = running ? "pause" : timer.paused ? "resume" : "start";
  const cycle = timer.completed % settings.cycles;
  const task = state.tools.tasks.find((item) => item.id === timer.task)?.label;
  return (
    <section
      className={"pomodoro " + (timer.paused ? "paused" : timer.phase)}
      aria-label="Pomodoro"
    >
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r="48" />
        <circle
          cx="50"
          cy="50"
          r="48"
          pathLength="100"
          strokeDasharray={Math.min(100, (left / timer.duration) * 100) + " 100"}
        />
      </svg>
      <strong key={phase + action}>
        {phase}
        {timer.paused ? t(" · En pausa") : ""}
      </strong>
      <span role="timer" aria-live="off">
        {display}
      </span>
      {task && (
        <small className="task" title={task}>
          {task}
        </small>
      )}
      <small>
        {t("Sesiones")} · {timer.phase === "long" ? settings.cycles : cycle} {t("de")}{" "}
        {settings.cycles}
      </small>
      <div className="pomodoro-actions">
        <button className="accent" onClick={() => send({ type: "timer", action })}>
          <span className="action-label" key={action}>
            {running ? t("Pausar") : timer.paused ? t("Reanudar") : t("Iniciar")}
          </span>
        </button>
        <button onClick={() => send({ type: "timer", action: "reset" })}>{t("Reiniciar")}</button>
        <button onClick={() => send({ type: "timer", action: "skip" })}>{t("Saltar fase")}</button>
        <button onClick={() => send({ type: "timer", action: "stop" })}>{t("Detener")}</button>
      </div>
    </section>
  );
}
