import type { CSSProperties } from "react";
import { activeFace, facePalette, type FaceDesign } from "./designs";
import { useLanguage } from "../../i18n";
import { useClock } from "../../useClock";
import "./clock.component.css";

import { defaults, type Schedule, type Settings, type Snapshot } from "../../desktop";
import { due, relativeDate } from "../../schedule";

const rings = [
  { unit: "hours", count: 12 },
  { unit: "minutes", count: 60 },
  { unit: "seconds", count: 60 },
] as const;

type ClockProps = {
  settings?: Settings;
  next?: Schedule;
  state?: Snapshot & { receivedAt: number };
};

export function ClockComponent(props: ClockProps) {
  return <ClockFace {...props} now={useClock()} />;
}

export function ClockFace({
  settings: s = defaults,
  next,
  state,
  now,
  design = activeFace(s),
}: ClockProps & { now: Date; design?: FaceDesign }) {
  const { t, locale } = useLanguage();
  const colors = facePalette(s, design);

  const current = {
    hours: now.getHours(),
    minutes: now.getMinutes(),
    seconds: now.getSeconds(),
  };

  const time = [current.hours, current.minutes, current.seconds]
    .map((value) => String(value).padStart(2, "0"))
    .join(":");

  const display = s.twelve
    ? String(current.hours % 12 || 12) +
      time.slice(2, s.seconds ? 8 : 5) +
      (current.hours < 12 ? " AM" : " PM")
    : time.slice(0, s.seconds ? 8 : 5);
  const timer = state?.timer;
  const compactTimer = s.compact && timer && (timer.paused || timer.deadline !== null);
  const left =
    timer && state
      ? Math.ceil(
          Math.max(0, timer.remaining - (timer.paused ? 0 : performance.now() - state.receivedAt)) /
            1000
        )
      : 0;
  const alarmTime = next && due(next);
  return (
    <section
      className="clock-widget"
      aria-label={t("Reloj")}
      data-design={design.id}
      data-font={design.font}
      style={
        {
          "--accent": colors.accent,
          "--second": colors.secondColor,
          "--ink": colors.ink,
          "--surface": design.background,
          "--alpha": s.opacity / 100,
        } as CSSProperties
      }
    >
      <div className="clock-widget__face" role="timer" aria-label={display} aria-live="off">
        {design.dial === "rings" ? (
          rings
            .filter((r) => s.seconds || r.unit !== "seconds")
            .map(({ unit, count }) => (
              <div
                key={unit}
                className={`clock-widget__ring clock-widget__ring--${unit}`}
                aria-hidden="true"
              >
                {Array.from({ length: count }, (_, index) => (
                  <span
                    key={index}
                    className={`clock-widget__dot${
                      current[unit] % count === index ? " clock-widget__dot--active" : ""
                    }`}
                    style={{
                      transform: `rotate(${
                        (360 / count) * index
                      }deg) translateY(calc((var(--clock-radius) + var(--dot-h) * 0.5) * -1))`,
                    }}
                  />
                ))}
              </div>
            ))
        ) : (
          <Dial dial={design.dial} now={now} seconds={s.seconds} />
        )}
        <time
          className={s.twelve ? "clock-widget__time twelve" : "clock-widget__time"}
          dateTime={time}
          aria-hidden="true"
        >
          {display}
        </time>
        {compactTimer ? (
          <div className="clock-date">
            Pomodoro · {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
          </div>
        ) : (
          s.showDate && (
            <div className="clock-date">
              {now.toLocaleDateString(locale, {
                weekday: "long",
                day: "numeric",
                month: "short",
              })}
            </div>
          )
        )}
        {next && alarmTime != null && (
          <div className="clock-next" title={next.alarm.label}>
            {t("Próxima ·")} {relativeDate(alarmTime, now, locale)}
            <br />
            {next.alarm.label}
          </div>
        )}
      </div>
    </section>
  );
}

function Dial({ dial, now, seconds }: { dial: FaceDesign["dial"]; now: Date; seconds: boolean }) {
  const sec = now.getSeconds();
  const minute = now.getMinutes();
  const hour = ((now.getHours() % 12) + minute / 60) / 12;
  const progress = [hour, minute / 60, sec / 60];
  return (
    <svg
      className="dial"
      aria-hidden="true"
      viewBox="-100 -100 200 200"
      fill="none"
      stroke="var(--accent)"
    >
      {dial === "cardinal" && (
        <>
          <circle r="89" strokeWidth=".6" opacity=".55" />
          {[0, 90, 180, 270].map((angle) => (
            <circle
              key={angle}
              transform={`rotate(${angle})`}
              cy="-89"
              r="2.5"
              fill="var(--accent)"
            />
          ))}
        </>
      )}
      {dial === "segments" &&
        Array.from({ length: 60 }, (_, i) => (
          <path
            key={i}
            d={i % 5 ? "M0 -92v6" : "M0 -94v11"}
            strokeWidth={i % 5 ? 2 : 3}
            opacity={i <= minute ? 1 : 0.22}
            transform={`rotate(${6 * i})`}
          />
        ))}
      {dial === "arcs" &&
        progress.slice(0, seconds ? 3 : 2).map((fraction, i) => (
          <g
            key={i}
            transform="rotate(-90)"
            stroke={["var(--accent)", "var(--ink)", "var(--second)"][i]}
            strokeWidth={i === 0 ? 5 : 2.5}
          >
            <circle r={96 - i * 7} opacity=".16" />
            <circle
              r={96 - i * 7}
              pathLength="1"
              strokeLinecap="round"
              strokeDasharray={fraction + " 1"}
            />
          </g>
        ))}
      {seconds && dial !== "arcs" && (
        <circle
          cy={dial === "cardinal" ? -89 : -79}
          r="2.6"
          fill="var(--second)"
          stroke="none"
          transform={`rotate(${sec * 6})`}
        />
      )}
    </svg>
  );
}
