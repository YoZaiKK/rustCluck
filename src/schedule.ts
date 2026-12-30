import type { Schedule } from "./desktop";

export function due(s: Schedule) {
  return s.alarm.enabled ? (s.snoozed ?? s.next) : null;
}

export function ordered(alarms: Schedule[]) {
  return [...alarms].sort(
    (a, b) => (due(a) ?? Infinity) - (due(b) ?? Infinity) || a.alarm.id - b.alarm.id
  );
}

export function relativeDate(ms: number, now = new Date(), locale = "es-MX") {
  const date = new Date(ms);
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const day =
    date.toDateString() === now.toDateString()
      ? locale === "es-MX"
        ? "Hoy"
        : "Today"
      : date.toDateString() === tomorrow.toDateString()
        ? locale === "es-MX"
          ? "Mañana"
          : "Tomorrow"
        : date.toLocaleDateString(locale, { day: "numeric", month: "short" });
  return (
    day +
    " · " +
    date.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", hour12: false })
  );
}

export function quickDate(minutes: number, now = Date.now()) {
  const date = new Date(now + minutes * 60_000);
  const iso = new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString();
  return { time: iso.slice(11, 16), date: iso.slice(0, 10), days: 0 };
}
