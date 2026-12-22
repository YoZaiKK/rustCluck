# rustclock

rustclock is a transparent desktop clock for Windows with a Pomodoro timer and recurring alarms. It works offline and keeps time while the window is hidden in the system tray. The interface is in Spanish.

## A tour of rustclock 0.5.0

Hover over the clock or press **Tab** to reveal the controls. Drag the clock or the empty area around it to move the window. rustclock remembers the window size and position.

The screenshots show the Windows app over a blue-green background. On your desktop, your wallpaper and open windows show through the transparent areas.

| Clock · Reloj | Focus timer · Pomodoro |
| :--- | :--- |
| ![The clock with circular time markers and the four navigation buttons visible](docs/screenshots/clock-controls.png) | ![A running focus session with a countdown, progress ring, and pause, reset, skip, and stop controls](docs/screenshots/pomodoro.png) |
| Read local time in 24-hour format. The green markers show hours and minutes, and the red dot tracks seconds. | Press **Iniciar** to start a focus session. Switch back to the clock at any time. The countdown continues in the background. |

| Alarm list · Alarmas | Recurring alarm · Editar alarma |
| :--- | :--- |
| ![A weekday team meeting at 09:30 and a guitar class on Tuesdays and Thursdays at 18:15](docs/screenshots/alarms.png) | ![Weekdays selected for a 09:30 alarm with a chime and a five-minute snooze](docs/screenshots/alarm-editor.png) |
| Choose **+ Nueva alarma** to add a reminder. Uncheck **Activa** to disable one without deleting it. | Pick a date for a one-time alarm or select the weekdays it should repeat. Each alarm has its own sound, volume, snooze interval, and notification setting. |

| Alarm alert | Preferences · Ajustes |
| :--- | :--- |
| ![A stretch reminder over the clock with buttons to snooze for five minutes or dismiss](docs/screenshots/alarm-alert.png) | ![Pomodoro durations, automatic transitions, sound, and notification preferences](docs/screenshots/preferences.png) |
| Choose **Posponer** to snooze or **Descartar** to dismiss the current reminder. A repeating alarm stays scheduled for its next day. | Customize focus sessions, breaks, sounds, and notifications. Choose **Guardar cambios** to save. Startup at login takes effect immediately. |

### Pomodoro controls

By default, a 25-minute focus session is followed by a 5-minute break. Every fourth completed session earns a 15-minute break. **Pausar** and **Continuar** pause and resume the timer. **Saltar fase** skips a phase without counting it as completed. **Reiniciar** resets the current phase, while **Detener** also clears the cycle count.

### System tray

**Closing the window keeps rustclock running in the tray.** Left-click the tray icon to show or hide it. Right-click for timer controls, alarm actions, preferences, and **Salir**. Launching rustclock a second time brings the existing window forward.

Use **Siempre visible** to keep the window on top or **Bloquear posición** to prevent accidental dragging. To start quietly at login, enable both **Iniciar con el sistema** and **Iniciar en la bandeja al entrar al sistema** in **Ajustes**.

### Background behavior and recovery

- The Rust scheduler keeps running when you switch views or hide the window. **Salir** stops alerts until the next launch. The app does not wake a sleeping computer.
- On restart the timer restores a paused session or checks its saved deadline. If a phase expired, it completes once. An automatic next phase starts with its full duration.
- Alarms use local time. A skipped daylight-saving time moves to the first valid minute. A repeated time rings once at the earlier instant.
- On wake or restart an alarm up to five minutes late can still ring. Older occurrences are marked missed. Ringing times out after three minutes.
- Settings, timer state, session history, alarms, and occurrences live in `%APPDATA%\com.guillermo.rustclock\rustclock.db`. The app bundles Montserrat Alternates and synthesizes its sounds locally.

## Development

The interface uses React 19, TypeScript, and Vite. Tauri 2 runs the Rust scheduler, handles Windows integration, and stores data locally in SQLite.

Install Node.js compatible with the Vite version in `package.json`, pnpm, and a current stable Rust toolchain with Cargo. Windows development also requires the MSVC C++ build tools and WebView2 runtime.

From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm tauri dev
```

Tauri starts the Vite server at `http://localhost:1420` and opens the desktop window. The initial configured window size is 800 × 600.

For frontend-only development:

```sh
pnpm dev
```

Open `http://localhost:1420` in a browser to preview the clock. The other views, window controls, and scheduler require the Tauri desktop runtime.

## Build and checks

| Command | Purpose |
| --- | --- |
| `pnpm build` | Check TypeScript and build the frontend into `dist/`. |
| `pnpm preview` | Serve the built frontend locally. |
| `pnpm tauri build` | Build the desktop executable and platform bundles. |
| `pnpm test` | Run component tests in watch mode. |
| `pnpm test:run` | Run the full frontend test suite once. |
| `pnpm test:desktop` | Build and exercise a separate Windows test app through WebView2. |
| `cargo test --locked --manifest-path src-tauri/Cargo.toml` | Test scheduling, validation, SQLite transactions, and recovery. |
| `cargo clippy --locked --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings` | Check the Rust code and tests for warnings. |

Tauri runs `pnpm build` before packaging. On Windows, the default build generates an MSI in `src-tauri/target/release/bundle/msi/` and a setup executable in `src-tauri/target/release/bundle/nsis/`. Choose either installer. The first build may download WiX and NSIS.

Use pnpm for frontend dependencies and commit changes to `pnpm-lock.yaml`. It is the only frontend lockfile; the Rust dependencies remain locked separately in `src-tauri/Cargo.lock`. For a reproducible installation, run `pnpm install --frozen-lockfile`.

## Windows desktop test

The normal Vitest suite uses jsdom and mocked Tauri APIs. For a real window, install `tauri-driver` and an Edge WebDriver compatible with the installed WebView2 runtime. Set `TAURI_DRIVER` and `EDGE_DRIVER` to their executable paths or use the default locations below.

- `src-tauri/target/driver/bin/tauri-driver.exe`
- `src-tauri/target/driver/edge/msedgedriver.exe`

Run `pnpm test:desktop` from the repository root. It uses port 4444 and the separate application ID `com.guillermo.rustclock.e2e`. The test checks keyboard access, countdown progress across views, pause and resume, alarm creation and deletion, preferences, and the absence of Google Fonts requests.

Before release, manually check startup at login, tray actions, audio output, and notification delivery with the installed app.

## Project layout and customization

| Location | Contents |
| --- | --- |
| `src/App.tsx`, `src/desktop.ts` | Window controls, navigation, alerts, native commands, and state updates. |
| `src/App.css`, `src/panels.css` | Clock positioning, transitions, interactive panels, and alerts. |
| `src/components/` | Alarm editor, Pomodoro countdown, and preferences. |
| `src/components/clock/` | Time updates, circular indicators, typography, and indicator colors. |
| `src/components/closeButton/` | Close action, SVG icon, and button styles. |
| `src-tauri/src/lib.rs`, `desktop.rs` | Startup, scheduler thread, notifications, tray menu, and window lifecycle. |
| `src-tauri/src/engine.rs`, `storage.rs`, `audio.rs` | Timer and alarm rules, SQLite storage, and sound playback. |
| `src-tauri/tauri.conf.json` | Window settings, tray icon, build commands, and application bundle icons. |
| `src-tauri/capabilities/default.json` | Event subscriptions and native close and drag permissions. |
| `src-tauri/icons/` | Application and tray icon assets. |
| `public/favicon.ico` | Browser favicon, copied from the application ICO. |

Change the clock radius, marker sizes, active colors, and number styling in the clock component's CSS. The clock size, button spacing, and animation duration are defined in `src/App.css`; keep the stage's `--clock-size` consistent with the clock container dimensions.

The tray uses `app.trayIcon.iconPath` in `src-tauri/tauri.conf.json`, currently `icons/icon.ico`. Replace it with a valid ICO file and restart the desktop build to apply the change. The application bundle also references separate PNG and ICNS assets. Replacing the ICO alone does not update those files or the browser favicon in `public/favicon.ico`.
