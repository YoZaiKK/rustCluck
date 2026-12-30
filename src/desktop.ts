import { changeView } from "./motion";
import { useCallback, useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export type Page =
  | "clock"
  | "faces"
  | "pomodoro"
  | "alarms"
  | "settings"
  | "about"
  | "more"
  | "stats"
  | "history"
  | "tasks"
  | "world"
  | "stopwatch"
  | "countdown"
  | "backup";
export const builtInSounds = {
  bell: "Campana",
  chime: "Campanilla",
  digital: "Digital",
  gentle: "Suave",
  sunrise: "Amanecer",
  pulse: "Pulso",
  cascade: "Cascada",
};
export type Sound = keyof typeof builtInSounds | { custom: string };
export type Alarm = {
  id: number;
  label: string;
  time: string;
  date: string | null;
  days: number;
  monthly?: boolean;
  interval?: number;
  resumeDate?: string | null;
  maxSnoozes?: number | null;
  fade?: boolean;
  enabled: boolean;
  sound: Sound;
  volume: number;
  snooze: number;
  notify: boolean;
};
export type Schedule = {
  alarm: Alarm;
  next: number | null;
  snoozes: number;
  active: number | null;
  snoozed: number | null;
  ringing: number | null;
};
export type FacePalette = { accent: string; ink: string; secondColor: string };
export const defaults = {
  faceId: "classic",
  facePalettes: {} as Record<string, FacePalette>,
  goal: 8,
  showDate: true,
  seconds: true,
  twelve: false,
  english: false,
  compact: false,
  shortcuts: false,
  accent: "#2fa46a",
  ink: "#ffffff",
  secondColor: "#fb2c36",
  scale: 100,
  opacity: 100,
  zones: [] as string[],
  top: false,
  locked: false,
  startHidden: false,
  notifications: true,
  muted: false,
  volume: 70,
  focus: 25,
  short: 5,
  long: 15,
  cycles: 4,
  autoBreak: false,
  autoFocus: false,
};
export type Settings = typeof defaults;
export type Task = { id: number; label: string; project: string; estimate: number; done: boolean };
export type Countdown = {
  id: number;
  label: string;
  duration: number;
  remaining: number;
  deadline: number | null;
};
export type Timer = {
  task: number | null;
  phase: "focus" | "short" | "long";
  completed: number;
  duration: number;
  remaining: number;
  deadline: number | null;
  paused: boolean;
};
export type Snapshot = {
  alarms: Schedule[];
  settings: Settings;
  timer: Timer;
  revision: number;
  autostart: boolean;
  messages: { id: number; text: string }[];
  tools: { tasks: Task[]; countdowns: Countdown[]; sequence: number };
};
type Action =
  | { type: "restore"; content: string }
  | { type: "acknowledge" | "skipAlarm"; id: number }
  | { type: "createCountdown"; label: string; duration: number }
  | { type: "countdown"; id: number; action: "resume" | "pause" | "reset" | "stop" }
  | { type: "task"; task: Task }
  | { type: "selectTask"; id: number | null }
  | { type: "snapshot" | "silence" | "test" }
  | { type: "timer"; action: "start" | "resume" | "pause" | "stop" | "reset" | "skip" }
  | { type: "save"; alarm: Alarm }
  | { type: "snooze" | "dismiss" | "delete"; id: number }
  | { type: "autostart"; enabled: boolean }
  | { type: "preview"; sound: Sound; volume: number }
  | { type: "settings"; settings: Settings };
export type Send = (action: Action) => Promise<boolean>;

export function useDesktop() {
  const [page, setPage] = useState<Page>("clock");
  const navigate = useCallback((next: Page, prepare?: () => void) => {
    changeView(() => {
      prepare?.();
      setPage(next);
    }, "screen");
  }, []);
  const [state, setState] = useState<Snapshot & { receivedAt: number }>();
  const [feedback, setFeedback] = useState("");
  useEffect(() => {
    if (!feedback) return;
    const timeout = window.setTimeout(() => setFeedback(""), 2200);
    return () => window.clearTimeout(timeout);
  }, [feedback]);
  const [error, setError] = useState("");
  const [visible, setVisible] = useState(!document.hidden);
  const latest = useRef<{ snapshot: Snapshot; pending: boolean } | null>(null);
  const accept = useCallback((next: Snapshot) => {
    const old = latest.current?.snapshot;
    if (
      old &&
      (old.revision > next.revision || (old.revision === next.revision && latest.current?.pending))
    )
      return;
    const entry = { snapshot: next, pending: true };
    latest.current = entry;
    // Keep the countdown anchored to this snapshot across tab changes.
    const receivedAt = performance.now();
    const apply = () => {
      if (latest.current !== entry) return;
      entry.pending = false;
      setState({ ...next, receivedAt });
    };
    // Commands can arrive both as events and as replies. Only animate a
    // structural change once, never a periodic clock refresh.
    if (!old || old.revision === next.revision || document.activeViewTransition) {
      apply();
    } else if (
      old.messages.length !== next.messages.length ||
      old.alarms.filter((s) => s.ringing !== null).length !==
        next.alarms.filter((s) => s.ringing !== null).length
    ) {
      changeView(apply, "notice");
    } else if (
      old.alarms.length !== next.alarms.length ||
      old.tools.tasks.length !== next.tools.tasks.length ||
      old.tools.countdowns.length !== next.tools.countdowns.length ||
      old.settings.zones.length !== next.settings.zones.length ||
      old.settings.english !== next.settings.english
    ) {
      changeView(apply);
    } else {
      apply();
    }
  }, []);
  const send: Send = useCallback(
    async (action: Action) => {
      try {
        accept(await invoke<Snapshot>("dispatch", { action }));
        if (action.type === "restore") setFeedback("Copia restaurada");
        if (action.type === "save" || action.type === "settings") setFeedback("Cambios guardados");
        return true;
      } catch (e) {
        setError(String(e));
        return false;
      }
    },
    [accept]
  );
  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    function refresh() {
      if (!disposed && !document.hidden) void send({ type: "snapshot" });
    }
    function visibilityChanged() {
      setVisible(!document.hidden);
      refresh();
    }
    const subscriptions = [
      listen<Snapshot>("state-changed", (e) => accept(e.payload)),
      listen<Page>("navigate", (e) => navigate(e.payload)),
      listen<string>("application-error", (e) => setError(e.payload)),
      listen<boolean>("visibility", (e) => {
        setVisible(e.payload);
        if (e.payload) refresh();
      }),
    ];
    void Promise.all(subscriptions)
      .then(refresh)
      .catch((e) => setError(String(e)));
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", visibilityChanged);
    return () => {
      disposed = true;
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", visibilityChanged);
      for (const subscription of subscriptions)
        void subscription.then((off) => off()).catch(console.error);
    };
  }, [send, accept, navigate]);
  return { state, feedback, send, page, navigate, visible, error, setError };
}
