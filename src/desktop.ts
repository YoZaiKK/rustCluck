import { useCallback, useEffect, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export type Page = "clock" | "pomodoro" | "alarms" | "settings" | "about";
export type Sound = "bell" | "chime" | "digital" | "gentle";
export type Alarm = {
  id: number;
  label: string;
  time: string;
  date: string | null;
  days: number;
  enabled: boolean;
  sound: Sound;
  volume: number;
  snooze: number;
  notify: boolean;
};
export type Schedule = {
  alarm: Alarm;
  next: number | null;
  active: number | null;
  snoozed: number | null;
  ringing: number | null;
};
export type Settings = {
  top: boolean;
  locked: boolean;
  startHidden: boolean;
  muted: boolean;
  notifications: boolean;
  volume: number;
  focus: number;
  short: number;
  long: number;
  cycles: number;
  autoFocus: boolean;
  autoBreak: boolean;
};
export type Timer = {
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
  message: string | null;
};
type Action =
  | { type: "snapshot" | "silence" | "test" }
  | { type: "timer"; action: "start" | "resume" | "pause" | "stop" | "reset" | "skip" }
  | { type: "save"; alarm: Alarm }
  | { type: "snooze" | "dismiss" | "delete"; id: number }
  | { type: "autostart"; enabled: boolean }
  | { type: "preview"; sound: Sound; volume: number }
  | { type: "settings"; settings: Settings };
export type Send = (action: Action) => Promise<boolean>;

export function useDesktop() {
  const [page, navigate] = useState<Page>("clock");
  const [state, setState] = useState<Snapshot & { receivedAt: number }>();
  const [error, setError] = useState("");
  const [visible, setVisible] = useState(!document.hidden);
  const accept = useCallback((next: Snapshot) => {
    // Keep the countdown anchored to this snapshot across tab changes.
    const receivedAt = performance.now();
    setState((old) => (old && old.revision > next.revision ? old : { ...next, receivedAt }));
  }, []);
  const send: Send = useCallback(
    async (action: Action) => {
      try {
        accept(await invoke<Snapshot>("dispatch", { action }));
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
  }, [send, accept]);
  return { state, send, page, navigate, visible, error, setError };
}
