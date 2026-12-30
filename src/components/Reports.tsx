import { useLanguage } from "../i18n";
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { Page, Snapshot, Send } from "../desktop";

type Day = { date: string; sessions: number; focus: number; rest: number };
type Report = {
  days: Day[];
  streak: number;
  tasks: Record<number, number>;
  history: { label: string; status: string; due: number }[];
};
const status: Record<string, string> = {
  ringing: "Sonando",
  snoozed: "Pospuesta",
  missed: "Perdida",
  timeout: "Sin respuesta",
  dismissed: "Descartada",
  cancelled: "Cancelada",
  skipped: "Omitida",
};

function Stats({ report: r, goal }: { report: Report; goal: number }) {
  const { t, locale } = useLanguage();
  const today = r.days[6];
  const peak = Math.max(1, ...r.days.map((d) => d.sessions));
  const total = (field: keyof Omit<Day, "date">) => r.days.reduce((n, d) => n + d[field], 0);
  return (
    <>
      <h2>{t("Estadísticas")}</h2>
      <p>
        {t("Hoy ·")} {today.sessions} {t("sesiones ·")} {today.focus / 60000} {t("min de enfoque")}
      </p>
      <progress aria-label={t("Objetivo diario")} max={goal} value={today.sessions} />
      <div className="row">
        <span>
          {t("Objetivo ·")} {today.sessions} / {goal}
        </span>
        <span>
          {t("Racha ·")} {r.streak} {t("días")}
        </span>
      </div>
      <div className="bars">
        {r.days.map((day) => (
          <div key={day.date} title={day.date}>
            {day.sessions}
            <i style={{ height: (72 * day.sessions) / peak }} />
            {new Date(day.date + "T12:00").toLocaleDateString(locale, { weekday: "short" })}
          </div>
        ))}
      </div>
      <h3>{t("Últimos 7 días")}</h3>
      <p>
        {total("sessions")} {t("sesiones ·")} {(total("sessions") / 7).toFixed(1)} {t("al día")}
      </p>
      <p>
        {total("focus") / 60000} {t("min de enfoque ·")} {total("rest") / 60000}{" "}
        {t("min de descanso")}
      </p>
    </>
  );
}

export function Reports({ page, state, send }: { page: Page; state: Snapshot; send: Send }) {
  const { t, locale } = useLanguage();
  const [report, load] = useState<Report>();
  const [error, fail] = useState("");
  useEffect(() => {
    let current = true;
    function refresh() {
      void invoke<Report>("report").then(
        (r) => {
          if (current) {
            load(r);
            fail("");
          }
        },
        (e) => {
          if (current) fail(String(e));
        }
      );
    }
    refresh();
    const interval = setInterval(refresh, 60000);
    return () => {
      current = false;
      clearInterval(interval);
    };
  }, [state.revision]);
  if (error) return <p role="alert">{error}</p>;
  if (!report) return <p>{t("Cargando…")}</p>;
  if (page === "stats") return <Stats report={report} goal={state.settings.goal} />;
  if (page === "history")
    return (
      <>
        <h2>{t("Historial de alarmas")}</h2>
        <p>{t("Últimos 100 registros · hora programada")}</p>
        {!report.history.length && <p>{t("Aún no hay registros.")}</p>}
        {report.history.map((item, i) => (
          <article key={i}>
            <strong>{item.label}</strong>
            <p>
              {new Date(item.due).toLocaleString(locale)} · {t(status[item.status] ?? item.status)}
            </p>
          </article>
        ))}
      </>
    );

  const projects = new Map<string, number>();
  for (const task of state.tools.tasks) {
    const project = task.project || t("Sin proyecto");
    projects.set(project, (projects.get(project) ?? 0) + (report.tasks[task.id] ?? 0));
  }
  return (
    <>
      <h2>{t("Tareas")}</h2>
      <p>{t("Elige una tarea para asignarle la sesión al terminar el enfoque.")}</p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const data = new FormData(form);
          if (
            await send({
              type: "task",
              task: {
                id: 0,
                label: String(data.get("label")).trim(),
                project: String(data.get("project")).trim(),
                estimate: Number(data.get("estimate")),
                done: false,
              },
            })
          )
            form.reset();
        }}
      >
        <div className="row">
          <label>
            {t("Tarea")}
            <input name="label" maxLength={80} required />
          </label>
          <label>
            {t("Proyecto")}
            <input name="project" maxLength={80} />
          </label>
          <label>
            {t("Sesiones")}
            <input name="estimate" type="number" defaultValue={1} required min={1} max={99} />
          </label>
        </div>
        <button>{t("Agregar tarea")}</button>
      </form>
      {state.tools.tasks.map((task) => (
        <article key={task.id}>
          <div className="row">
            <label>
              <input
                type="checkbox"
                checked={task.done}
                onChange={() => send({ type: "task", task: { ...task, done: !task.done } })}
              />
              {task.label}
            </label>
            {!task.done && (
              <button
                aria-pressed={state.timer.task === task.id}
                onClick={() =>
                  send({ type: "selectTask", id: state.timer.task === task.id ? null : task.id })
                }
              >
                {state.timer.task === task.id ? t("Quitar enfoque") : t("Enfocar")}
              </button>
            )}
          </div>
          <p>
            {task.project} · {report.tasks[task.id] ?? 0} / {task.estimate} {t("sesiones")}
          </p>
        </article>
      ))}
      {Array.from(projects, ([project, count]) => (
        <p key={project}>
          {project} · {count} {t("sesiones en total")}
        </p>
      ))}
    </>
  );
}
