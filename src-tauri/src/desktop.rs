use crate::{
    Bus,
    engine::*,
    storage::{Action, Data, err},
};
use tauri::{
    AppHandle, Emitter, Manager,
    menu::{CheckMenuItem, MenuBuilder, SubmenuBuilder},
    tray::{MouseButton, MouseButtonState, TrayIconEvent},
};

// Tauri reports monitor work areas and outer window bounds in physical pixels.
// Keep negative origins intact for monitors left of or above the primary one.
fn fit_axis(position: i32, length: u32, start: i32, available: u32) -> (i32, u32) {
    let length = length.min(available);
    let end = start.saturating_add_unsigned(available - length);
    (position.clamp(start, end), length)
}

fn fit_window(w: &tauri::WebviewWindow) -> tauri::Result<()> {
    if w.is_minimized()? || w.is_maximized()? || w.is_fullscreen()? {
        return Ok(());
    }
    let monitor = match w.current_monitor()? {
        Some(monitor) => monitor,
        None => match w.primary_monitor()? {
            Some(monitor) => monitor,
            None => return Ok(()),
        },
    };
    let area = monitor.work_area();
    let pos = w.outer_position()?;
    let size = w.outer_size()?;
    let (x, width) = fit_axis(pos.x, size.width, area.position.x, area.size.width);
    let (y, height) = fit_axis(pos.y, size.height, area.position.y, area.size.height);
    if (width, height) != (size.width, size.height) {
        w.set_size(tauri::PhysicalSize::new(width, height))?;
    }
    if (x, y) != (pos.x, pos.y) {
        w.set_position(tauri::PhysicalPosition::new(x, y))?;
    }
    Ok(())
}

pub fn watch_bounds(w: &tauri::WebviewWindow) -> std::io::Result<()> {
    use std::{
        sync::mpsc::{RecvTimeoutError, sync_channel},
        time::Duration,
    };
    // Let a drag finish crossing monitors before constraining the new bounds.
    let (tx, rx) = sync_channel(1);
    w.on_window_event(move |event| {
        if matches!(
            event,
            tauri::WindowEvent::Moved(_)
                | tauri::WindowEvent::Resized(_)
                | tauri::WindowEvent::ScaleFactorChanged { .. }
        ) {
            let _ = tx.try_send(());
        }
    });
    let window = w.clone();
    std::thread::Builder::new()
        .name("window-bounds".into())
        .spawn(move || {
            while rx.recv().is_ok() {
                loop {
                    match rx.recv_timeout(Duration::from_millis(300)) {
                        Ok(()) => continue,
                        Err(RecvTimeoutError::Disconnected) => return,
                        Err(RecvTimeoutError::Timeout) => {}
                    }
                    #[cfg(windows)]
                    {
                        use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
                            GetAsyncKeyState, VK_LBUTTON,
                        };
                        // SAFETY: VK_LBUTTON is a valid virtual key code. Only the pressed bit matters.
                        if unsafe { GetAsyncKeyState(i32::from(VK_LBUTTON)) } < 0 {
                            continue;
                        }
                    }
                    break;
                }
                if window.is_visible().unwrap_or(false)
                    && let Err(e) = fit_window(&window)
                {
                    error(window.app_handle(), e);
                }
            }
        })?;
    Ok(())
}

pub fn show(app: &AppHandle) -> tauri::Result<()> {
    if let Some(w) = app.get_webview_window("main") {
        w.set_ignore_cursor_events(false)?;
        w.unminimize()?;
        fit_window(&w)?;
        w.show()?;
        w.set_focus()?;
        app.emit("visibility", true)?;
    }
    Ok(())
}

pub fn toggle(app: &AppHandle) -> tauri::Result<()> {
    if let Some(w) = app.get_webview_window("main")
        && w.is_visible()?
        && !w.is_minimized()?
    {
        w.hide()?;
        return app.emit("visibility", false);
    }
    show(app)
}

pub fn error(app: &AppHandle, message: impl ToString) {
    let message = message.to_string();
    eprintln!("{message}");
    let _ = app.emit("application-error", message);
}

fn handle(app: &AppHandle, id: &str) -> Result<()> {
    let action = match id {
        "ignore" => {
            if let Some(w) = app.get_webview_window("main") {
                w.set_ignore_cursor_events(true).map_err(err)?;
            }
            return Ok(());
        }
        "interact" => return show(app).map_err(err),
        "quit" => {
            app.exit(0);
            return Ok(());
        }
        "toggle" => return toggle(app).map_err(err),
        "clock" | "pomodoro" | "alarms" | "settings" | "about" => {
            show(app).map_err(err)?;
            return app.emit("navigate", id).map_err(err);
        }
        "top" => Action::Top,
        "lock" => Action::Lock,
        "startup" => Action::Startup,
        "start" => Action::Timer {
            action: TimerAction::Start,
        },
        "pause" => Action::Timer {
            action: TimerAction::Pause,
        },
        "resume" => Action::Timer {
            action: TimerAction::Resume,
        },
        "reset" => Action::Timer {
            action: TimerAction::Reset,
        },
        "skip" => Action::Timer {
            action: TimerAction::Skip,
        },
        "stop" => Action::Timer {
            action: TimerAction::Stop,
        },
        _ => {
            let Some((kind, key)) = id.split_once(':') else {
                return Ok(());
            };
            let id = key.parse::<i64>().map_err(err)?;
            match kind {
                "dismiss" => Action::Dismiss { id },
                "snooze" => Action::Snooze { id },
                _ => return Ok(()),
            }
        }
    };
    app.state::<Bus>().0.send((action, None)).map_err(err)
}

pub fn attach(app: &AppHandle) -> Result<()> {
    let tray = app
        .tray_by_id("main")
        .ok_or("No se encontró el icono de bandeja")?;
    tray.set_show_menu_on_left_click(false).map_err(err)?;
    tray.on_tray_icon_event(|tray, event| {
        if matches!(
            event,
            TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            }
        ) && let Err(e) = toggle(tray.app_handle())
        {
            error(tray.app_handle(), e);
        }
    });
    tray.on_menu_event(|app, event| {
        if let Err(e) = handle(app, event.id.as_ref()) {
            error(app, e)
        }
    });
    Ok(())
}

pub fn refresh(app: &AppHandle, data: &Data, startup: bool) -> tauri::Result<()> {
    let tr = |es: &'static str, en: &'static str| if data.settings.english { en } else { es };
    let (id, label) = if data.timer.end.is_some() {
        ("pause", tr("Pausar", "Pause"))
    } else if data.timer.paused {
        ("resume", tr("Reanudar", "Resume"))
    } else {
        ("start", tr("Iniciar", "Start"))
    };
    let pom = SubmenuBuilder::new(app, "Pomodoro")
        .text("pomodoro", tr("Ver sesión", "View session"))
        .text(id, label)
        .text("skip", tr("Saltar fase", "Skip phase"))
        .text("reset", tr("Reiniciar", "Reset"))
        .text("stop", tr("Detener", "Stop"))
        .build()?;
    let check = |id: &str, label: &str, value| {
        CheckMenuItem::with_id(app, id, label, true, value, None::<&str>)
    };
    let mut menu = MenuBuilder::new(app)
        .text("toggle", tr("Mostrar / ocultar", "Show / hide"))
        .text("clock", tr("Reloj", "Clock"))
        .item(&pom)
        .text("alarms", tr("Alarmas", "Alarms"));
    for s in data.alarms.iter().filter(|s| s.active.is_some()) {
        let id = s.alarm.id;
        let label = s.alarm.label.replace('&', "&&");
        if s.ringing.is_some() && s.alarm.max_snoozes.is_none_or(|n| s.snoozes < n) {
            menu = menu.text(
                format!("snooze:{id}"),
                format!("{} · {label}", tr("Posponer", "Snooze")),
            );
        }
        menu = menu.text(
            format!("dismiss:{id}"),
            format!("{} · {label}", tr("Descartar", "Dismiss")),
        );
    }
    let menu = menu
        .separator()
        .item(&check(
            "top",
            tr("Siempre visible", "Always on top"),
            data.settings.top,
        )?)
        .item(&check(
            "startup",
            tr("Iniciar con el sistema", "Start at login"),
            startup,
        )?)
        .item(&check(
            "lock",
            tr("Bloquear posición", "Lock position"),
            data.settings.locked,
        )?)
        .text("ignore", tr("Ignorar clics", "Ignore clicks"))
        .text(
            "interact",
            tr("Restaurar interacción", "Restore interaction"),
        )
        .text("settings", tr("Preferencias", "Preferences"))
        .text("about", tr("Acerca de rustclock", "About rustclock"))
        .separator()
        .text("quit", tr("Salir", "Quit"))
        .build()?;
    if let Some(tray) = app.tray_by_id("main") {
        tray.set_menu(Some(menu))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::fit_axis;

    #[test]
    fn fits_scaled_window_on_portrait_monitor_with_negative_origin() {
        // A logical 800px window at 150% is wider than a 1080px monitor.
        assert_eq!(fit_axis(-1160, 1200, -1080, 1080), (-1080, 1080));
        assert_eq!(fit_axis(-700, 800, -1080, 1080), (-800, 800));
        assert_eq!(fit_axis(-1050, 800, -1080, 1080), (-1050, 800));
    }

    #[test]
    fn excludes_taskbar_and_recovers_disconnected_monitor_position() {
        assert_eq!(fit_axis(1350, 600, 0, 1880), (1280, 600));
        assert_eq!(fit_axis(-1300, 600, 48, 1872), (48, 600));
        assert_eq!(fit_axis(2200, 600, 0, 1040), (440, 600));
    }
}
