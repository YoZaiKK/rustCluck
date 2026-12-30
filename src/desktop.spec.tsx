import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import App from "./App";
import * as motion from "./motion";
import { defaults, type Snapshot } from "./desktop";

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
  messages: [],
  tools: { tasks: [], countdowns: [], sequence: 0 },
  autostart: false,
  alarms: [],
  settings: {
    ...defaults,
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
    task: null,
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

it("animates duplicate notices once and ignores superseded animation callbacks", async () => {
  render(<App />);
  await screen.findByRole("navigation");
  const queue: (() => void)[] = [];
  vi.spyOn(motion, "changeView").mockImplementation((update) => {
    queue.push(update);
  });
  const notice = { ...initial, revision: 2, messages: [{ id: 1, text: "Ready" }] };
  emit("state-changed", notice);
  emit("state-changed", { ...notice });
  expect(queue).toHaveLength(1);
  expect(screen.queryByRole("status")).toBeNull();
  act(queue[0]);
  expect(screen.getByRole("status")).toHaveTextContent("Ready");

  emit("state-changed", { ...initial, revision: 3 });
  emit("state-changed", { ...notice, revision: 4, messages: [{ id: 2, text: "Finished" }] });
  act(queue[2]);
  act(queue[1]);
  expect(screen.getByRole("status")).toHaveTextContent("Finished");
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

it("previews built-in sounds at the selected volume and saves without a file", async () => {
  invoke.mockResolvedValue({ ...initial, settings: { ...initial.settings, english: true } });
  render(<App />);
  await screen.findByRole("navigation");
  click("Alarms");
  click("+ New alarm");
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Tea" } });
  const select = screen.getByRole("combobox", { name: "Sound" });
  expect(select).toHaveValue("digital");
  fireEvent.change(screen.getByRole("slider"), { target: { value: "45" } });
  for (const name of ["Bell", "Chime", "Digital", "Gentle", "Sunrise", "Pulse", "Cascade"]) {
    const sound = name.toLowerCase();
    expect(screen.getByRole("option", { name })).toHaveValue(sound);
    fireEvent.change(select, { target: { value: sound } });
    await act(async () => click("Preview"));
    expect(invoke).toHaveBeenLastCalledWith("dispatch", {
      action: { type: "preview", sound, volume: 45 },
    });
  }
  await act(async () => click("Silence"));
  expect(invoke).toHaveBeenLastCalledWith("dispatch", { action: { type: "silence" } });
  await act(async () => click("Save alarm"));
  expect(invoke).toHaveBeenLastCalledWith("dispatch", {
    action: { type: "save", alarm: expect.objectContaining({ sound: "cascade", volume: 45 }) },
  });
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

it("preserves a new alarm draft across navigation and cancels with Escape", async () => {
  render(<App />);
  await screen.findByRole("navigation");
  fireEvent.keyDown(window, { ctrlKey: true, key: "n" });
  fireEvent.change(screen.getByLabelText("Nombre"), { target: { value: "Lectura" } });
  click("Reloj");
  click("Alarmas");
  expect(screen.getByLabelText("Nombre")).toHaveValue("Lectura");
  fireEvent.keyDown(window, { key: "Escape" });
  expect(screen.queryByLabelText("Nombre")).toBeNull();
});

it("applies a preset only when saving and keeps individual notices", async () => {
  invoke.mockResolvedValue({
    ...initial,
    messages: [
      { id: 3, text: "A" },
      { id: 4, text: "B" },
    ],
  });
  render(<App />);
  await screen.findByRole("navigation");
  await act(async () => fireEvent.click(screen.getAllByText("Aceptar")[1]));
  expect(invoke).toHaveBeenLastCalledWith("dispatch", { action: { type: "acknowledge", id: 4 } });
  click("Ajustes");
  invoke.mockClear();
  click("Profundo");
  expect(invoke).not.toHaveBeenCalled();
  click("Reloj");
  click("Ajustes");
  expect(screen.getByLabelText("Enfoque")).toHaveValue(50);
  await act(async () => click("Guardar cambios"));
  expect(invoke).toHaveBeenCalledWith("dispatch", {
    action: { type: "settings", settings: { ...initial.settings, focus: 50, short: 10, long: 30 } },
  });
});

it("starts an independent countdown with a quick duration", async () => {
  render(<App />);
  await screen.findByRole("navigation");
  click("Más");
  click("Temporizadores");
  click("10 min");
  await act(async () => click("Iniciar temporizador"));
  expect(invoke).toHaveBeenLastCalledWith("dispatch", {
    action: { type: "createCountdown", duration: 600000, label: "Temporizador" },
  });
});

it("duplicates an alarm with a new identity", async () => {
  const alarm = {
    id: 3,
    label: "Clase",
    days: 31,
    date: null,
    enabled: true,
    time: "10:00",
    snooze: 5,
    sound: "bell",
    volume: 50,
    notify: true,
  };
  invoke.mockResolvedValue({
    ...initial,
    alarms: [{ alarm, next: Date.now() + 60000, active: null, ringing: null, snoozed: null }],
  });
  render(<App />);
  await screen.findByRole("navigation");
  click("Alarmas");
  click("Duplicar");
  await act(async () => click("Guardar alarma"));
  expect(invoke).toHaveBeenLastCalledWith("dispatch", {
    action: { type: "save", alarm: { ...alarm, id: 0 } },
  });
});

it("renders English preferences, hides seconds and supports shortcuts outside text inputs", async () => {
  invoke.mockResolvedValue({
    ...initial,
    settings: { ...initial.settings, english: true, showDate: false, twelve: true, seconds: false },
  });
  render(<App />);
  await screen.findByRole("navigation");
  expect(screen.getByRole("timer")).toHaveTextContent(/^\d{1,2}:\d{2} [AP]M$/);
  expect(document.querySelector(".clock-widget__ring--seconds")).toBeNull();
  fireEvent.keyDown(window, { key: "4", ctrlKey: true });
  expect(screen.getByRole("heading", { name: "Preferences" })).toBeVisible();
  fireEvent.keyDown(screen.getByLabelText("Focus"), { key: "n", ctrlKey: true });
  expect(screen.queryByText("New alarm")).toBeNull();
  fireEvent.keyDown(window, { key: "2", ctrlKey: true });
  await act(async () => fireEvent.keyDown(window, { code: "Space" }));
  expect(invoke).toHaveBeenLastCalledWith("dispatch", {
    action: { type: "timer", action: "start" },
  });
});

it("keeps stopwatch elapsed time when switching views", async () => {
  vi.useFakeTimers();
  await act(async () => {
    render(<App />);
  });
  click("Más");
  click("Cronómetro");
  click("Iniciar");
  click("Reloj");
  act(() => vi.advanceTimersByTime(5300));
  click("Más");
  click("Cronómetro");
  click("Vuelta");
  click("Pausar");
  expect(screen.getByRole("timer")).toHaveTextContent("00:00:05.30");
  expect(screen.getByText(/Mejor/)).toHaveTextContent("00:00:05.30");
});

it.each([
  [false, "Reanudar", "Descanso largo · En pausa"],
  [true, "Resume", "Long break · Paused"],
] as const)("shows paused phase and resume action (English %s)", async (english, resume, phase) => {
  invoke.mockResolvedValue({
    ...initial,
    settings: { ...initial.settings, english },
    timer: { ...initial.timer, phase: "long", paused: true, remaining: 180 * 60000 },
  });
  render(<App />);
  await screen.findByRole("navigation");
  click("Pomodoro");
  expect(screen.getByRole("timer")).toHaveTextContent("180:00");
  expect(screen.getByText(phase)).toBeVisible();
  await act(async () => click(resume));
  expect(invoke).toHaveBeenLastCalledWith("dispatch", {
    action: { type: "timer", action: "resume" },
  });
});

it("keeps face previews static and independent from unsaved settings", async () => {
  vi.useFakeTimers();
  await act(async () => {
    render(<App />);
  });
  click("Ajustes");
  click("Profundo");
  invoke.mockClear();
  click("Esferas del reloj");
  expect(screen.getAllByRole("radio")).toHaveLength(4);
  expect(screen.queryByRole("timer")).toBeNull();
  expect(vi.getTimerCount()).toBe(0);
  fireEvent.click(screen.getByRole("radio", { name: "Órbita" }));
  click("Cancelar");
  expect(invoke).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Enfoque")).toHaveValue(50);
  click("Esferas del reloj");
  expect(screen.getByRole("radio", { name: "Clásico" })).toBeChecked();
  fireEvent.click(screen.getByRole("radio", { name: "Órbita" }));
  const settings = { ...initial.settings, faceId: "orbit" };
  invoke.mockResolvedValueOnce({ ...initial, revision: 2, settings });
  await act(async () => click("Aplicar esfera"));
  expect(invoke).toHaveBeenCalledWith("dispatch", { action: { type: "settings", settings } });
  expect(screen.getByRole("region", { name: "Reloj" })).toHaveAttribute("data-design", "orbit");
  click("Ajustes");
  expect(screen.getByLabelText("Enfoque")).toHaveValue(50);
  click("Ámbar");
  await act(async () => click("Guardar cambios"));
  expect(invoke).toHaveBeenLastCalledWith("dispatch", {
    action: {
      type: "settings",
      settings: {
        ...settings,
        focus: 50,
        short: 10,
        long: 30,
        facePalettes: { orbit: { accent: "#ffbc54", ink: "#fff3d7", secondColor: "#ff7a3c" } },
      },
    },
  });
});

it("keeps the library open if applying a design fails", async () => {
  render(<App />);
  await screen.findByRole("navigation");
  click("Más");
  click("Esferas del reloj");
  fireEvent.click(screen.getByRole("radio", { name: "Terminal" }));
  invoke.mockRejectedValueOnce(new Error("Save failed"));
  await act(async () => click("Aplicar esfera"));
  expect(screen.getByRole("alert")).toHaveTextContent("Save failed");
  expect(screen.getByRole("radio", { name: "Clásico" })).toHaveAttribute("aria-current", "true");
  expect(screen.getByRole("button", { name: "Aplicar esfera" })).toBeEnabled();
});
