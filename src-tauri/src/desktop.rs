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

pub fn show(app: &AppHandle) -> tauri::Result<()> {
    if let Some(w) = app.get_webview_window("main") {
        w.unminimize()?;
        let pos = w.outer_position()?;
        let size = w.outer_size()?;
        let (x, y) = (
            pos.x + (size.width / 2) as i32,
            pos.y + (size.height / 2) as i32,
        );
        if !w.available_monitors()?.iter().any(|m| {
            let p = m.position();
            x >= p.x
                && y >= p.y
                && x < p.x + m.size().width as i32
                && y < p.y + m.size().height as i32
        }) {
            w.center()?;
        }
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
    let (id, label) = if data.timer.end.is_some() {
        ("pause", "Pausar")
    } else if data.timer.paused {
        ("resume", "Continuar")
    } else {
        ("start", "Iniciar")
    };
    let pom = SubmenuBuilder::new(app, "Pomodoro")
        .text("pomodoro", "Ver sesión")
        .text(id, label)
        .text("skip", "Saltar fase")
        .text("reset", "Reiniciar")
        .text("stop", "Detener")
        .build()?;
    let check = |id: &str, label: &str, value| {
        CheckMenuItem::with_id(app, id, label, true, value, None::<&str>)
    };
    let mut menu = MenuBuilder::new(app)
        .text("toggle", "Mostrar / ocultar")
        .text("clock", "Reloj")
        .item(&pom)
        .text("alarms", "Alarmas");
    for s in data.alarms.iter().filter(|s| s.active.is_some()) {
        let id = s.alarm.id;
        let label = s.alarm.label.replace('&', "&&");
        if s.ringing.is_some() {
            menu = menu.text(format!("snooze:{id}"), format!("Posponer · {label}"));
        }
        menu = menu.text(format!("dismiss:{id}"), format!("Descartar · {label}"));
    }
    let menu = menu
        .separator()
        .item(&check("top", "Siempre visible", data.settings.top)?)
        .item(&check("startup", "Iniciar con el sistema", startup)?)
        .item(&check("lock", "Bloquear posición", data.settings.locked)?)
        .text("settings", "Preferencias")
        .text("about", "Acerca de rustclock")
        .separator()
        .text("quit", "Salir")
        .build()?;
    if let Some(tray) = app.tray_by_id("main") {
        tray.set_menu(Some(menu))?;
    }
    Ok(())
}
