import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import App from "./App";
import type { Snapshot } from "./desktop";

const { invoke, startDragging, listeners } = vi.hoisted(() => ({
  invoke: vi.fn(),
  startDragging: vi.fn(),
  listeners: new Map<string, (event: { payload: unknown }) => void>(),
}));

vi.mock("@tauri-apps/api/core", () => ({ invoke, isTauri: () => true }));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ startDragging }),
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (name: string, handler: (event: { payload: unknown }) => void) => {
    listeners.set(name, handler);
    return () => listeners.delete(name);
  },
}));

const initial: Snapshot = {
  revision: 1,
  message: null,
  autostart: false,
  alarms: [],
  settings: {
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
  },
  timer: {
    phase: "focus",
    completed: 0,
    duration: 1500000,
    remaining: 1500000,
    deadline: null,
    paused: false,
  },
};

function click(name: string) {
  fireEvent.click(screen.getByRole("button", { name }));
}

function emit(name: string, payload: unknown) {
  act(() => listeners.get(name)!({ payload }));
}

beforeEach(() => {
  invoke.mockReset().mockResolvedValue(initial);
  startDragging.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("counts time on other tabs and ignores older snapshots", async () => {
  vi.useFakeTimers();
  invoke.mockResolvedValue({
    ...initial,
    revision: 2,
    timer: { ...initial.timer, deadline: Date.now() + 1500000 },
  });
  await act(async () => {
    render(<App />);
  });
  click("Pomodoro");
  expect(screen.getByRole("timer")).toHaveTextContent("25:00");
  click("Reloj");
  act(() => vi.advanceTimersByTime(65000));
  emit("state-changed", initial);
  click("Pomodoro");
  expect(screen.getByRole("timer")).toHaveTextContent("23:55");
  act(() => vi.advanceTimersByTime(1000));
  expect(screen.getByRole("timer")).toHaveTextContent("23:54");
  await act(async () => click("Pausar"));
  expect(invoke).toHaveBeenLastCalledWith("dispatch", {
    action: { type: "timer", action: "pause" },
  });
});

it("stops rendering the clock in the tray and refreshes on restore", async () => {
  render(<App />);
  await screen.findByRole("navigation");
  emit("visibility", false);
  expect(screen.queryByRole("timer")).toBeNull();
  invoke.mockClear();
  emit("visibility", true);
  expect(await screen.findByRole("timer")).toBeVisible();
  expect(invoke).toHaveBeenCalledWith("dispatch", { action: { type: "snapshot" } });
});

it("honors the tray position lock and keeps unsaved preferences on a tray update", async () => {
  render(<App />);
  await screen.findByRole("navigation");
  fireEvent.mouseDown(screen.getByRole("timer"));
  expect(startDragging).toHaveBeenCalledTimes(1);
  emit("navigate", "settings");
  fireEvent.change(screen.getByLabelText("Enfoque"), { target: { value: "35" } });
  const settings = { ...initial.settings, locked: true };
  emit("state-changed", { ...initial, revision: 2, settings });
  expect(screen.getByLabelText("Bloquear posición")).toBeChecked();
  await act(async () => click("Guardar cambios"));
  expect(invoke).toHaveBeenLastCalledWith("dispatch", {
    action: { type: "settings", settings: { ...settings, focus: 35 } },
  });
  click("Reloj");
  fireEvent.mouseDown(screen.getByRole("timer"));
  expect(startDragging).toHaveBeenCalledTimes(1);
});

it("keeps a rejected alarm draft open and saves selected weekdays without a date", async () => {
  render(<App />);
  await screen.findByRole("navigation");
  click("Alarmas");
  click("+ Nueva alarma");
  fireEvent.change(screen.getByLabelText("Nombre"), { target: { value: " Café " } });
  fireEvent.change(screen.getByLabelText("Repetición"), { target: { value: "31" } });
  click("Mi");
  invoke.mockRejectedValueOnce("No se pudo guardar");
  click("Guardar alarma");
  expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo guardar");
  click("Cerrar aviso");
  expect(screen.getByLabelText("Nombre")).toHaveValue(" Café ");
  await act(async () => click("Guardar alarma"));
  expect(invoke).toHaveBeenLastCalledWith("dispatch", {
    action: {
      type: "save",
      alarm: expect.objectContaining({ label: "Café", days: 27, date: null }),
    },
  });
  expect(screen.queryByLabelText("Nombre")).toBeNull();
});

it("routes snooze and dismiss to the ringing alarm even outside the alarms view", async () => {
  const ringing = {
    alarm: { id: 7, label: "Café", time: "08:00", snooze: 10 },
    ringing: Date.now(),
  };
  invoke.mockResolvedValue({ ...initial, alarms: [ringing] });
  render(<App />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Café");
  await act(async () => click("Posponer 10 min"));
  expect(invoke).toHaveBeenLastCalledWith("dispatch", { action: { type: "snooze", id: 7 } });
  invoke.mockResolvedValue(initial);
  await act(async () => click("Descartar"));
  expect(invoke).toHaveBeenLastCalledWith("dispatch", { action: { type: "dismiss", id: 7 } });
  expect(screen.queryByRole("alert")).toBeNull();
});
