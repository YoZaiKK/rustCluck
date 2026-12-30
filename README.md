# rustclock

**rustclock 0.8.1** is a transparent Windows desktop clock with Pomodoro sessions, recurring alarms and time tracking. It works offline and keeps timers and alarms running in the system tray.

[Getting started](#getting-started) · [Shortcuts](#keyboard-shortcuts) · [Backups and upgrades](#backups-and-upgrades) · [Development](#development) · [Build and checks](#build-and-checks)

| Clock with date | Clock face library |
| --- | --- |
| ![Desktop clock showing the date](docs/screenshots/clock-0.8.png) | ![Classic, Quiet, Terminal and Orbit clock face previews](docs/screenshots/face-library.png) |

> [!IMPORTANT]
> **Upgrading from 0.5.0?** If you might want to downgrade, quit rustclock and [copy your database](#backups-and-upgrades) before opening 0.8.1. The older app cannot read the upgraded database.

## Getting started

1. **Reveal the controls.** Hover over the clock or press **Tab**. Drag the clock or the empty space around it to move the window. rustclock remembers its size and position.
2. **Choose a language.** The interface starts in Spanish. For English, open **Ajustes**, select **English** under **Idioma**, then choose **Guardar cambios**. Some diagnostic messages remain in Spanish.
3. **Pick a face.** Open **More → Clock faces** or **Settings → Clock faces**. Choose Classic, Quiet, Terminal or Orbit, then **Apply face**. In Spanish, use **Más → Esferas del reloj → Aplicar esfera**.
4. **Keep the clock running.** Closing the window hides it in the tray. Left-click the tray icon to bring it back. Right-click and select **Quit / Salir** to stop the app and its alerts.

### Customize the clock

Each face remembers its colors. In **Settings**, choose one of five palettes or set custom colors, then save your changes. You can also adjust clock size and background opacity, switch to 12-hour time, and toggle the date and seconds. The next alarm includes pending snoozes.

Compact mode scales the dial within the existing window and shows an active Pomodoro in place of the date. Use **Always on top** or **Lock position** in the tray menu to keep the clock in place.

### Track a focus session

1. In **More → Tasks**, enter a task, an optional project and an estimate in sessions. Choose **Add task**, then **Focus** on the task you want to track.
2. Open **Pomodoro** and press **Start**. You can switch views or hide the window. The task selected when focus finishes gets credit for that session.
3. Open **More → Statistics** to check your daily goal, streak and the last seven days of focus and break time. Sessions count toward the local date when they finish.

The default cycle uses 25 minutes of focus and a 5-minute break, with a 15-minute break after every fourth completed focus session. Choose a preset in **Settings** and save to change future sessions. Running and paused sessions keep their current duration.

**Skip phase** moves on without counting a completion. **Reset** returns the current phase to its full duration. **Stop** returns to focus and clears the cycle count.

### Set an alarm

Open **Alarms → + New alarm**. Choose a date for a one-time reminder, select weekdays, or use the date as the starting point for a monthly or interval schedule. A monthly alarm on the 31st skips shorter months.

- **Schedule** alarms with the quick time buttons, skip the next recurrence, or suspend a recurring alarm until a date. The list sorts by next occurrence and supports search, filters and duplication.
- **Preview** Bell, Chime, Digital (default), Gentle, Sunrise, Pulse or Cascade at the selected volume. The preview lasts two seconds. You can enable a 20-second fade-in for ringing.
- **Import audio** from a WebView2-compatible file up to 10 MB. rustclock stores up to the first five seconds locally as 16 kHz mono audio and loops the clip while ringing.
- **Snooze** a reminder or choose **Dismiss** to end it. Leave the snooze limit blank for unlimited snoozes or set it to zero to disable them. Editing a name or sound preserves a pending snooze.

**More → Alarm history** shows the latest 100 occurrences and their status. Older records for deleted alarms may show an ID in place of a name.

### Other time tools

| Open under More | What you can do |
| --- | --- |
| **Countdowns** | Run multiple timers independently. They recover on restart. Reset restores the original duration and leaves the timer paused. |
| **Stopwatch** | Record laps across views and while the window is hidden. Copy tab-separated splits and totals before resetting or quitting. |
| **World clock** | Save up to 12 time zones. A sun indicates local time between 06:00 and 18:00 and a moon marks the rest of the day. |

## Portrait monitors and narrow windows

| Clock | Paused Pomodoro | Settings |
| --- | --- | --- |
| ![Clock with two rows of navigation](docs/screenshots/portrait-clock.png) | ![Pomodoro controls inside the dial](docs/screenshots/portrait-pomodoro.png) | ![Scrollable settings panel](docs/screenshots/portrait-settings.png) |

The previews show 320 × 540 windows. The minimum size is **320 × 460**. In tall windows or below 600 logical pixels wide, navigation and the hide button move below the content. Below 430 pixels, navigation uses two rows. Scroll inside the settings or alarm panel for additional fields.

When you move or restore the window, rustclock fits it to the current monitor’s usable area, accounting for Windows display scaling and the taskbar. See the [alarm editor at 540 × 960](docs/screenshots/portrait-alarm-editor.png) and [language and startup settings](docs/screenshots/preferences-0.8.png).

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+1` through `Ctrl+4` | Open Clock, Pomodoro, Alarms or Settings, respectively. |
| `Ctrl+N` | Open the alarm editor. |
| `Esc` | Cancel alarm editing or return to the clock. |
| `Space` | Start, pause or resume a Pomodoro in the Pomodoro view. |
| `Ctrl+Shift+R` | Show or hide the window globally. |
| `Ctrl+Shift+P` | Start, pause or resume Pomodoro globally. |

Enable global shortcuts in **Settings**, save, then quit and restart rustclock. In the app, most shortcuts are inactive while editing a field. Space also respects the focused action button.

The tray menu includes timer and alarm controls. **Ignore clicks** lets clicks pass through the window. Select **Restore interaction** from the tray to regain control. To start quietly at login, enable both **Start at login** and **Start hidden at login** in **Settings**.

## Backups and upgrades

**Before upgrading from a schema 1 release**, quit rustclock from the tray and copy `%APPDATA%\com.guillermo.rustclock\rustclock.db` to a safe location. The app upgrades SQLite schema 1 to 2 in a transaction on first launch. Keep the original file if you might return to the older version.

- **Export** with **More → Backup → Download backup**. The plain JSON file includes settings, alarms and their audio, tasks, timer state, sessions and history. Keep it private.
- **Restore** with **Restore from file**. Check the filename and select **Confirm replacement**. This replaces existing records and clears unsaved drafts. Invalid imports roll back.

Windows startup registration, window geometry, stopwatch laps and unsaved forms are outside the backup.

### Background behavior and recovery

- The scheduler runs while rustclock is open, including in the tray. The app does not wake a sleeping computer.
- On restart the timer restores a paused session or checks its saved deadline. If a phase expired, it completes once. An automatic next phase starts with its full duration.
- Alarms use local time. A skipped daylight-saving time moves to the first valid minute. A repeated time rings once at the earlier instant.
- On wake or restart an alarm up to five minutes late can still ring. Older occurrences are marked missed. Ringing times out after three minutes.
- Settings, timer state, session history, alarms, and occurrences live in `%APPDATA%\com.guillermo.rustclock\rustclock.db`. The app bundles Montserrat Alternates and synthesizes its sounds locally.

<details>
<summary>Earlier interface screenshots (0.5.0)</summary>

The screenshots show the Windows app over a blue-green background. On your desktop, your wallpaper and open windows show through the transparent areas.

| Clock · Reloj | Focus timer · Pomodoro |
| :--- | :--- |
| ![The clock with circular time markers and the navigation buttons visible](docs/screenshots/clock-controls.png) | ![A running focus session with a countdown, progress ring, and pause, reset, skip, and stop controls](docs/screenshots/pomodoro.png) |
| Read local time in 24-hour format. The green markers show hours and minutes, and the red dot tracks seconds. | Press **Iniciar** to start a focus session. Switch back to the clock at any time. The countdown continues in the background. |

| Alarm list · Alarmas | Recurring alarm · Editar alarma |
| :--- | :--- |
| ![A weekday team meeting at 09:30 and a guitar class on Tuesdays and Thursdays at 18:15](docs/screenshots/alarms.png) | ![Weekdays selected for a 09:30 alarm with a chime and a five-minute snooze](docs/screenshots/alarm-editor.png) |
| Choose **+ Nueva alarma** to add a reminder. Uncheck **Activa** to disable one without deleting it. | Pick a date for a one-time alarm or select the weekdays it should repeat. Each alarm has its own sound, volume, snooze interval, and notification setting. |

| Alarm alert | Preferences · Ajustes |
| :--- | :--- |
| ![A stretch reminder over the clock with buttons to snooze for five minutes or dismiss](docs/screenshots/alarm-alert.png) | ![Pomodoro durations, automatic transitions, sound, and notification preferences](docs/screenshots/preferences.png) |
| Choose **Posponer** to snooze or **Descartar** to dismiss the current reminder. A repeating alarm stays scheduled for its next day. | Customize focus sessions, breaks, sounds, and notifications. Choose **Guardar cambios** to save. Startup at login takes effect immediately. |

</details>

## Development

The interface uses React 19, TypeScript, and Vite. Tauri 2 runs the Rust scheduler, handles Windows integration, and stores data locally in SQLite.

Install Node.js compatible with the Vite version in `package.json`, pnpm, and a current stable Rust toolchain with Cargo. Windows development also requires the MSVC C++ build tools and WebView2 runtime.

Run these commands from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm tauri dev
```

Tauri starts the Vite server at `http://localhost:1420` and opens the desktop window. The initial configured window size is 800 × 600.

To preview the frontend in a browser, start Vite on its own.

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
| `cargo fmt --manifest-path src-tauri/Cargo.toml --check` | Check Rust formatting. |
| `cargo test --locked --manifest-path src-tauri/Cargo.toml` | Test scheduling, validation, SQLite transactions, and recovery. |
| `cargo clippy --locked --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings` | Check the Rust code and tests for warnings. |

Tauri runs `pnpm build` before packaging. On Windows, the default build generates an MSI in `src-tauri/target/release/bundle/msi/` and a setup executable in `src-tauri/target/release/bundle/nsis/`. Choose either installer. The first build may download WiX and NSIS.

Use pnpm for frontend dependencies and commit changes to `pnpm-lock.yaml`. Cargo tracks Rust dependencies separately in `src-tauri/Cargo.lock`.

The [Windows workflow](.github/workflows/windows.yml) runs the frontend build and tests, Rust formatting, Clippy and Rust tests. Manual runs and tags matching `v*` also build unsigned MSI and NSIS installers. Download them from the workflow run’s **rustclock-windows** artifact. The workflow does not publish a release.

## Windows desktop test

The normal Vitest suite uses jsdom and mocked Tauri APIs. For a real window, install `tauri-driver` and an Edge WebDriver compatible with the installed WebView2 runtime. Set `TAURI_DRIVER` and `EDGE_DRIVER` to their executable paths or use the default locations below.

- `src-tauri/target/driver/bin/tauri-driver.exe`
- `src-tauri/target/driver/edge/msedgedriver.exe`

Run `pnpm test:desktop` from the repository root. It uses port 4444 and the separate application ID `com.guillermo.rustclock.e2e`. The test creates an alarm, reopens it to verify the selected built-in sound and deletes it. It also checks keyboard access, countdown progress across views, pause and resume, statistics, world clock, countdown controls, stopwatch laps, language switching, preferences, and the absence of Google Fonts requests.

If a running development instance locks `rustclock.exe`, use a separate build directory for the test. In PowerShell, run the following in a fresh terminal from the repository root.

```powershell
$env:CARGO_TARGET_DIR = Join-Path $PWD 'src-tauri/target/layout-tests'
pnpm test:desktop
```

Before release, manually check startup at login, tray actions, audio output, and notification delivery with the installed app.

The desktop test checks screen and form transitions, the Pomodoro ring, and panel resizing. Set `RUSTCLOCK_REDUCED_MOTION=1` to repeat it with reduced motion emulated in the test WebView. This leaves the Windows accessibility setting unchanged. The shared CSS timings are in [motion.css](src/motion.css).

The desktop test also measures the rendered views at 11 viewport sizes, including 320 × 460 and 1080 × 1920. Set `RUSTCLOCK_PORTRAIT=1` for narrow preview screenshots in `src-tauri/target/`. For physical display testing, drag between landscape and portrait monitors with different scaling, hide and restore from the tray, then restart with the second monitor disconnected.

## Project layout and customization

The [clock face plan](docs/clock-face-customization.md) describes the current library and the upcoming personal editor. See the [Create your clock implementation prompt](docs/create-your-clock-prompt.md) for the next milestone.

| Location | Contents |
| --- | --- |
| `src/App.tsx`, `src/desktop.ts` | Window controls, navigation, alerts, native commands, and state updates. |
| `src/App.css`, `src/panels.css`, `src/motion.*` | Responsive layouts, transitions, reduced motion and alerts. |
| `src/i18n.ts`, `src/schedule.ts` | Language selection, translations, alarm sorting and date formatting. |
| `src/components/` | Alarms, Pomodoro, settings, reports, time tools and backups. |
| `src/components/clock/` | Clock renderer, built-in face designs, library and palettes. |
| `src/components/closeButton/` | Close action, SVG icon, and button styles. |
| `src-tauri/src/lib.rs`, `desktop.rs` | Startup, scheduler thread, notifications, tray menu, and window lifecycle. |
| `src-tauri/src/engine.rs`, `storage.rs`, `audio.rs` | Timer and alarm rules, SQLite storage, and sound playback. |
| `src-tauri/src/backup.rs`, `report.rs`, `shortcuts.rs` | JSON export and restore, statistics, alarm history and Windows hotkeys. |
| `tests/desktop.mjs`, `tests/layout.mjs` | WebView2 interactions and viewport checks. |
| `src-tauri/tauri.conf.json` | Window settings, tray icon, build commands, and application bundle icons. |
| `src-tauri/capabilities/default.json` | Event subscriptions and native close and drag permissions. |
| `src-tauri/icons/` | Application and tray icon assets. |
| `public/favicon.ico` | Browser favicon, copied from the application ICO. |

Edit [designs.ts](src/components/clock/designs.ts) to change the built-in faces and their default palettes. The [clock styles](src/components/clock/clock.component.css) control the dial and markers. Keep the stage’s `--clock-size` consistent with the clock container dimensions.

The tray uses `app.trayIcon.iconPath` in `src-tauri/tauri.conf.json`, currently `icons/icon.ico`. Replace it with a valid ICO file and restart the desktop build to apply the change. The application bundle also references separate PNG and ICNS assets. Replacing the ICO alone does not update those files or the browser favicon in `public/favicon.ico`.
