mod audio;
mod desktop;
mod engine;
mod storage;

use audio::Audio;
use engine::*;
use serde::Serialize;
use std::{
    sync::mpsc::{self, Receiver, RecvTimeoutError, Sender},
    time::Duration,
};
use storage::{Action, Data, Notice, Store, err};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_window_state::StateFlags;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Snapshot {
    #[serde(flatten)]
    data: Data,
    autostart: bool,
    revision: u64,
    message: Option<String>,
}

type Request = (Action, Option<Sender<Result<Snapshot>>>);
struct Bus(Sender<Request>);

#[tauri::command]
async fn dispatch(action: Action, bus: tauri::State<'_, Bus>) -> Result<Snapshot> {
    let (tx, rx) = mpsc::channel();
    bus.0.send((action, Some(tx))).map_err(err)?;
    tauri::async_runtime::spawn_blocking(move || {
        rx.recv_timeout(Duration::from_secs(15)).map_err(err)?
    })
    .await
    .map_err(err)?
}

fn notify(app: &AppHandle, message: &str) -> Result<()> {
    app.notification()
        .builder()
        .title("rustclock")
        .body(message)
        .show()
        .map_err(err)
}

struct Worker {
    app: AppHandle,
    store: Store,
    audio: Audio,
    revision: u64,
    startup: bool,
    message: Option<String>,
}

impl Worker {
    fn snapshot(&self) -> Snapshot {
        let mut data = self.store.data.clone();
        data.timer.remaining = data.timer.left(Now::read());
        Snapshot {
            data,
            autostart: self.startup,
            revision: self.revision,
            message: self.message.clone(),
        }
    }

    fn publish(&mut self) {
        self.revision += 1;
        if let Err(e) = desktop::refresh(&self.app, &self.store.data, self.startup) {
            desktop::error(&self.app, e);
        }
        if let Err(e) = self.app.emit("state-changed", self.snapshot()) {
            desktop::error(&self.app, e);
        }
    }

    fn sync_audio(&mut self, now: Now) {
        let data = &self.store.data;
        let active = data
            .alarms
            .iter()
            .filter(|s| s.ringing.is_some() && s.alarm.volume > 0 && !data.settings.muted)
            .min_by_key(|s| s.ringing);
        let key = active.map(|s| (s.alarm.id, s.alarm.sound, s.alarm.volume));
        let seconds = active.and_then(|s| s.ringing).map_or(0, |t| {
            ((t + 180_000 - now.utc).clamp(0, 180_000) as u64).div_ceil(1000)
        });
        if let Err(e) = self.audio.sync(key, seconds) {
            desktop::error(&self.app, e);
        }
    }

    fn update(&mut self, action: Action, now: Now) -> Result<()> {
        match action {
            Action::Snapshot => {
                match self.app.autolaunch().is_enabled() {
                    Ok(value) => self.startup = value,
                    Err(e) => desktop::error(&self.app, e),
                }
                return Ok(());
            }
            Action::Startup | Action::Autostart { .. } => {
                let manager = self.app.autolaunch();
                let enabled = if let Action::Autostart { enabled } = action {
                    enabled
                } else {
                    !manager.is_enabled().map_err(err)?
                };
                if enabled {
                    manager.enable()
                } else {
                    manager.disable()
                }
                .map_err(err)?;
                self.startup = manager.is_enabled().map_err(err)?;
            }
            Action::Preview { sound, volume } => {
                if self.store.data.alarms.iter().any(|s| s.ringing.is_some()) {
                    return Err("Hay una alarma activa".into());
                }
                if self.store.data.settings.muted {
                    return Err("El sonido está silenciado".into());
                }
                return self.audio.play(sound, volume, 2);
            }
            Action::Silence => {
                self.message = None;
                if !self.store.data.alarms.iter().any(|s| s.ringing.is_some()) {
                    self.audio.stop();
                }
            }
            Action::Test => return notify(&self.app, "Las notificaciones están activas"),
            action => {
                let old = self.store.data.settings.clone();
                self.store.apply(action, now)?;
                let settings = &self.store.data.settings;
                if settings.muted {
                    self.audio.stop();
                }
                if settings.top != old.top
                    && let Some(w) = self.app.get_webview_window("main")
                    && let Err(e) = w.set_always_on_top(settings.top)
                {
                    self.store.apply(Action::Settings { settings: old }, now)?;
                    return Err(err(e));
                }
                self.sync_audio(now);
            }
        }
        self.publish();
        Ok(())
    }

    fn deliver(&mut self, notice: Notice) {
        let d = &self.store.data;
        let (text, send) = match notice {
            Notice::Finished(phase) => {
                let focus = phase == Phase::Focus;
                if !d.settings.muted
                    && !d.alarms.iter().any(|s| s.ringing.is_some())
                    && let Err(e) = self.audio.play(
                        if focus { Sound::Bell } else { Sound::Chime },
                        d.settings.volume,
                        2,
                    )
                {
                    desktop::error(&self.app, e);
                }
                let text = if focus {
                    "Sesión completada. Es hora de descansar."
                } else {
                    "Descanso terminado. ¿Listo para concentrarte?"
                };
                self.message = Some(text.into());
                (text.into(), true)
            }
            Notice::Alarm(id) | Notice::Missed(id) => {
                let Some(s) = d.alarms.iter().find(|s| s.alarm.id == id) else {
                    return;
                };
                let missed = matches!(notice, Notice::Missed(_));
                let title = if missed { "Alarma perdida" } else { "Alarma" };
                let text = format!("{title} · {} · {}", s.alarm.time, s.alarm.label);
                if missed {
                    self.message = Some(text.clone());
                } else if let Err(e) = desktop::show(&self.app) {
                    desktop::error(&self.app, e);
                }
                (text, s.alarm.notify)
            }
        };
        if send
            && d.settings.notifications
            && let Err(e) = notify(&self.app, &text)
        {
            desktop::error(&self.app, e);
        }
    }

    fn run(mut self, rx: Receiver<Request>) {
        let mut last = Now::read();
        let mut offset = chrono::Local::now().offset().local_minus_utc();
        let mut request: Option<Request> = None;
        let mut first = true;
        loop {
            let now = Now::read();
            let zone = chrono::Local::now().offset().local_minus_utc();
            let resync = zone != offset
                || (now.utc - last.utc - now.elapsed + last.elapsed).abs() > 1000
                || now.elapsed - last.elapsed > 6000;
            last = now;
            offset = zone;
            let mut delay = 5000;
            let data = &self.store.data;
            if data.timer.end.is_some() {
                delay = delay.min(data.timer.left(now));
            }
            for s in &data.alarms {
                if let Some(due) = s
                    .ringing
                    .map(|t| t.saturating_add(180_000))
                    .or(s.snoozed)
                    .or(s.next)
                {
                    delay = delay.min(due.saturating_sub(now.utc));
                }
            }
            if first || delay <= 0 || resync {
                match self.store.tick(now, first || resync) {
                    Ok(notices) => {
                        self.sync_audio(now);
                        for notice in notices {
                            self.deliver(notice);
                        }
                        self.publish();
                        delay = 1;
                    }
                    Err(e) => {
                        desktop::error(&self.app, e);
                        delay = 5000;
                    }
                }
                first = false;
            }
            if let Some((action, reply)) = request.take() {
                let result = self.update(action, now);
                if result.is_err() {
                    self.publish();
                }
                if let Some(tx) = reply {
                    let _ = tx.send(result.map(|_| self.snapshot()));
                } else if let Err(e) = result {
                    desktop::error(&self.app, e);
                }
                continue;
            }
            self.sync_audio(now);
            request = match rx.recv_timeout(Duration::from_millis(delay as u64)) {
                Ok(req) => Some(req),
                Err(RecvTimeoutError::Timeout) => None,
                Err(RecvTimeoutError::Disconnected) => break,
            };
        }
    }
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Err(e) = desktop::show(app) {
                desktop::error(app, e);
            }
        }))
        .plugin(
            tauri_plugin_autostart::Builder::new()
                .arg("--autostart")
                .build(),
        )
        .plugin(tauri_plugin_notification::init())
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(StateFlags::POSITION | StateFlags::SIZE)
                .build(),
        )
        .invoke_handler(tauri::generate_handler![dispatch])
        .setup(|app| {
            let path = app.path().app_data_dir()?;
            std::fs::create_dir_all(&path)?;
            let db = rusqlite::Connection::open(path.join("rustclock.db"))?;
            let store = Store::open(db, Now::read())?;
            let (tx, rx) = mpsc::channel();
            app.manage(Bus(tx));
            desktop::attach(app.handle())?;
            let startup = app.autolaunch().is_enabled().unwrap_or(false);
            desktop::refresh(app.handle(), &store.data, startup)?;
            let w = app
                .get_webview_window("main")
                .ok_or("Ventana no disponible")?;
            w.set_always_on_top(store.data.settings.top)?;
            if !store.data.settings.start_hidden
                || !std::env::args().any(|arg| arg == "--autostart")
                || store.data.alarms.iter().any(|s| s.ringing.is_some())
            {
                desktop::show(app.handle())?;
            }
            let handle = app.handle().clone();
            std::thread::Builder::new()
                .name("scheduler".into())
                .spawn(move || {
                    Worker {
                        app: handle,
                        store,
                        audio: Audio::default(),
                        revision: 0,
                        startup,
                        message: None,
                    }
                    .run(rx)
                })?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                if let Err(e) = window.hide() {
                    desktop::error(window.app_handle(), e);
                } else {
                    let _ = window.emit("visibility", false);
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("No se pudo iniciar rustclock");
}
