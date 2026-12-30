#[path = "backup.rs"]
mod backup;
use crate::engine::*;
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};

#[cfg(test)]
#[path = "storage_tests.rs"]
mod tests;

pub fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Data {
    #[serde(default)]
    pub tools: Tools,
    pub settings: Settings,
    pub timer: Timer,
    pub alarms: Vec<Schedule>,
}

#[derive(Debug, Default, Clone, Serialize, Deserialize, PartialEq)]
pub struct Tools {
    pub tasks: Vec<Task>,
    pub countdowns: Vec<Countdown>,
    pub sequence: i64,
}
impl Tools {
    fn next_id(&mut self) -> Result<i64> {
        self.sequence = self.sequence.checked_add(1).ok_or("Demasiados elementos")?;
        Ok(self.sequence)
    }

    pub fn recover(&mut self, now: Now) -> Result<()> {
        let mut ids = std::collections::HashSet::new();
        for id in self
            .tasks
            .iter()
            .map(|t| t.id)
            .chain(self.countdowns.iter().map(|t| t.id))
        {
            if id < 1 || id > self.sequence || !ids.insert(id) {
                return Err("Identificador inválido".into());
            }
        }
        for t in &self.tasks {
            t.validate()?
        }
        for c in &mut self.countdowns {
            c.recover(now)?
        }
        Ok(())
    }
}

#[derive(Deserialize, Debug)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Action {
    Snapshot,
    #[serde(skip)]
    ToggleTimer,
    Export,
    Restore {
        content: String,
    },
    Acknowledge {
        id: u64,
    },
    CreateCountdown {
        label: String,
        duration: i64,
    },
    Countdown {
        id: i64,
        action: TimerAction,
    },
    Task {
        task: Task,
    },
    SelectTask {
        id: Option<i64>,
    },
    SkipAlarm {
        id: i64,
    },
    Settings {
        settings: Settings,
    },
    Timer {
        action: TimerAction,
    },
    Save {
        alarm: Alarm,
    },
    Delete {
        id: i64,
    },
    Dismiss {
        id: i64,
    },
    Snooze {
        id: i64,
    },
    Preview {
        sound: Sound,
        volume: u8,
    },
    Silence,
    Test,
    Autostart {
        enabled: bool,
    },
    Top,
    Lock,
    Startup,
}

#[derive(Debug, PartialEq)]
pub enum Notice {
    Alarm(i64),
    Missed(i64),
    Finished(Phase),
    Countdown(String),
}

pub struct Store {
    db: Connection,
    pub data: Data,
}

fn json<T: Serialize>(t: &T) -> Result<String> {
    serde_json::to_string(t).map_err(err)
}

impl Store {
    pub fn open(mut db: Connection, now: Now) -> Result<Self> {
        let version: i64 = db
            .query_row("PRAGMA user_version", [], |r| r.get(0))
            .map_err(err)?;
        match version {
            0 => {
                let tx = db.transaction().map_err(err)?;
                tx.execute_batch("CREATE TABLE settings(id INTEGER PRIMARY KEY CHECK(id=1), value TEXT NOT NULL);
                CREATE TABLE pomodoro_state(id INTEGER PRIMARY KEY CHECK(id=1), value TEXT NOT NULL);
                CREATE TABLE pomodoro_sessions(finished INTEGER NOT NULL, duration INTEGER NOT NULL, phase TEXT NOT NULL);
                CREATE TABLE alarms(id INTEGER PRIMARY KEY AUTOINCREMENT, value TEXT NOT NULL);
                CREATE TABLE alarm_occurrences(alarm INTEGER NOT NULL, due INTEGER NOT NULL, status TEXT NOT NULL,
                    handled INTEGER NOT NULL, PRIMARY KEY(alarm,due));
                PRAGMA user_version=1;").map_err(err)?;
                tx.commit().map_err(err)?;
            }
            1 | 2 => (),
            _ => {
                return Err(
                    "La base de datos requiere una versión más reciente de rustclock".into(),
                );
            }
        }
        if version < 2 {
            let tx = db.transaction().map_err(err)?;
            tx.execute_batch("ALTER TABLE alarm_occurrences ADD COLUMN label TEXT;
                UPDATE alarm_occurrences SET label=(SELECT json_extract(value,'$.alarm.label') FROM alarms WHERE id=alarm);
                ALTER TABLE pomodoro_sessions ADD COLUMN task INTEGER;
                CREATE TABLE tools(id INTEGER PRIMARY KEY CHECK(id=1), value TEXT NOT NULL);
                CREATE INDEX sessions_finished ON pomodoro_sessions(finished);
                CREATE INDEX occurrences_due ON alarm_occurrences(due);
                PRAGMA user_version=2;").map_err(err)?;
            tx.commit().map_err(err)?;
        }
        let read = |sql: &str| {
            db.query_row(sql, [], |r| r.get::<_, String>(0))
                .optional()
                .map_err(err)
        };
        let mut tools: Tools = read("SELECT value FROM tools")?
            .map(|s| serde_json::from_str(&s))
            .transpose()
            .map_err(err)?
            .unwrap_or_default();
        tools.recover(now)?;
        let settings: Settings = read("SELECT value FROM settings")?
            .map(|s| serde_json::from_str(&s))
            .transpose()
            .map_err(err)?
            .unwrap_or_default();
        settings.validate()?;
        let mut timer = Timer::default();
        if let Some(record) = read("SELECT value FROM pomodoro_state")? {
            timer = serde_json::from_str(&record).map_err(err)?;
            timer.recover(now)?;
        } else {
            timer.ready(&settings);
        }
        let mut alarms = Vec::new();
        {
            let mut stmt = db
                .prepare("SELECT id,value FROM alarms ORDER BY id")
                .map_err(err)?;
            let rows = stmt
                .query_map([], |row| {
                    Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?))
                })
                .map_err(err)?;
            for row in rows {
                let (id, value) = row.map_err(err)?;
                let s: Schedule = serde_json::from_str(&value).map_err(err)?;
                s.alarm.validate()?;
                if s.alarm.id != id
                    || s.active.is_some() != (s.ringing.is_some() || s.snoozed.is_some())
                {
                    return Err("Datos de alarma inválidos".into());
                }
                alarms.push(s);
            }
        }
        Ok(Self {
            db,
            data: Data {
                tools,
                settings,
                timer,
                alarms,
            },
        })
    }

    pub fn apply(&mut self, action: Action, now: Now) -> Result<()> {
        let mut data = self.data.clone();
        let tx = self.db.transaction().map_err(err)?;
        match action {
            Action::Settings { settings } => {
                settings.validate()?;
                data.settings = settings;
                if data.timer.end.is_none() && !data.timer.paused {
                    data.timer.ready(&data.settings);
                }
            }
            Action::SelectTask { id } => {
                if id.is_some_and(|id| !data.tools.tasks.iter().any(|t| t.id == id && !t.done)) {
                    return Err("Tarea no disponible".into());
                }
                data.timer.task = id;
            }
            Action::Task { mut task } => {
                task.validate()?;
                if task.id == 0 {
                    task.id = data.tools.next_id()?;
                    data.tools.tasks.push(task);
                } else {
                    if task.done && data.timer.task == Some(task.id) {
                        data.timer.task = None;
                    }
                    let old = data
                        .tools
                        .tasks
                        .iter_mut()
                        .find(|t| t.id == task.id)
                        .ok_or("Tarea no encontrada")?;
                    *old = task;
                }
            }
            Action::CreateCountdown { label, duration } => {
                let mut c = Countdown {
                    id: data.tools.next_id()?,
                    label,
                    duration,
                    remaining: duration,
                    deadline: None,
                    end: None,
                };
                c.recover(now)?;
                c.start(now);
                data.tools.countdowns.push(c);
            }
            Action::Countdown { id, action } => {
                let c = data
                    .tools
                    .countdowns
                    .iter_mut()
                    .find(|c| c.id == id)
                    .ok_or("Temporizador no encontrado")?;
                match action {
                    TimerAction::Pause if c.end.is_some() => c.stop(c.left(now)),
                    TimerAction::Resume if c.end.is_none() && c.remaining > 0 => c.start(now),
                    TimerAction::Reset => c.stop(c.duration),
                    TimerAction::Stop => data.tools.countdowns.retain(|c| c.id != id),
                    _ => return Err("Acción inválida".into()),
                }
            }
            Action::SkipAlarm { id } => {
                let s = find(&mut data, id)?;
                if !s.alarm.recurring() || s.active.is_some() {
                    return Err("No se puede omitir".into());
                }
                let due = s.next.ok_or("Alarma desactivada")?;
                tx.execute(
                    "INSERT OR IGNORE INTO alarm_occurrences VALUES(?,?,'skipped',?,?)",
                    params![id, due, now.utc, s.alarm.label],
                )
                .map_err(err)?;
                s.next = s.alarm.next(due);
            }
            Action::Top => data.settings.top = !data.settings.top,
            Action::Lock => data.settings.locked = !data.settings.locked,
            Action::Timer { action } => data.timer.act(action, &data.settings, now)?,
            Action::Save { alarm } => {
                let id = alarm.id;
                let mut schedule = if id != 0 {
                    let old = find(&mut data, id)?;
                    let a = &old.alarm;
                    if a.same_schedule(&alarm) {
                        alarm.validate()?;
                        Schedule {
                            alarm,
                            ..old.clone()
                        }
                    } else {
                        finish(&tx, old, "cancelled", now.utc)?;
                        Schedule::new(alarm, now.utc)?
                    }
                } else {
                    Schedule::new(alarm, now.utc)?
                };
                if id == 0 {
                    tx.execute("INSERT INTO alarms(value) VALUES('')", [])
                        .map_err(err)?;
                    schedule.alarm.id = tx.last_insert_rowid();
                    data.alarms.push(schedule);
                } else {
                    let old = find(&mut data, id)?;
                    *old = schedule;
                }
            }
            Action::Delete { id } => {
                finish(&tx, find(&mut data, id)?, "cancelled", now.utc)?;
                tx.execute("DELETE FROM alarms WHERE id=?", [id])
                    .map_err(err)?;
                data.alarms.retain(|s| s.alarm.id != id);
            }
            Action::Snooze { id } | Action::Dismiss { id } => {
                let s = find(&mut data, id)?;
                if s.active.is_none() {
                    return Err("La alarma ya no está activa".into());
                }
                if matches!(action, Action::Snooze { .. }) {
                    if s.ringing.is_none() {
                        return Err("La alarma ya se pospuso".into());
                    }
                    finish(&tx, s, "snoozed", now.utc)?;
                    if s.alarm.max_snoozes.is_some_and(|max| s.snoozes >= max) {
                        return Err("Límite de repeticiones alcanzado".into());
                    }
                    s.snooze(now.utc);
                } else {
                    finish(&tx, s, "dismissed", now.utc)?;
                    s.dismiss();
                }
            }
            _ => return Err("Acción no disponible".into()),
        }
        save(&tx, &self.data, &data)?;
        tx.commit().map_err(err)?;
        self.data = data;
        Ok(())
    }

    pub fn tick(&mut self, now: Now, resync: bool) -> Result<Vec<Notice>> {
        let mut data = self.data.clone();
        let mut notices = Vec::new();
        let tx = self.db.transaction().map_err(err)?;
        for c in &mut data.tools.countdowns {
            if c.end.is_some() {
                let left = c.left(now);
                if left == 0 {
                    c.stop(0);
                    notices.push(Notice::Countdown(c.label.clone()));
                } else if resync {
                    c.deadline = Some(now.utc + left);
                }
            }
        }
        if data.timer.end.is_some() {
            let left = data.timer.left(now);
            if left == 0 {
                let phase = data.timer.phase;
                tx.execute(
                    "INSERT INTO pomodoro_sessions VALUES(?,?,?,?)",
                    params![now.utc, data.timer.duration, json(&phase)?, data.timer.task],
                )
                .map_err(err)?;
                notices.push(Notice::Finished(phase));
                data.timer.advance(&data.settings, now, true);
            } else if resync {
                data.timer.deadline = Some(now.utc + left);
            }
        }
        for s in &mut data.alarms {
            if !s.alarm.enabled {
                continue;
            }
            let id = s.alarm.id;
            if resync && s.active.is_none() {
                if !s.alarm.recurring() {
                    // Changing zones can move a local deadline into the past.
                    // Let the normal grace period decide whether it should ring.
                    s.next = s.alarm.one_shot_due();
                } else if s.next.is_none_or(|t| t > now.utc) {
                    s.next = s.alarm.next(now.utc);
                    while let Some(next) = s.next {
                        let skipped:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM alarm_occurrences WHERE alarm=? AND due=? AND status='skipped')",params![id,next],|r|r.get(0)).map_err(err)?;
                        if !skipped {
                            break;
                        }
                        s.next = s.alarm.next(next);
                    }
                }
            }
            if s.ringing
                .is_some_and(|start| now.utc.saturating_sub(start) >= 180_000)
            {
                finish(&tx, s, "timeout", now.utc)?;
                s.dismiss();
                notices.push(Notice::Missed(id));
                continue;
            }
            let Some(mut due) = s.snoozed.or(s.next).filter(|t| *t <= now.utc) else {
                continue;
            };
            if s.snoozed.take().is_none() {
                // After a long absence, deliver today's occurrence if it falls inside the grace period.
                if s.alarm.recurring()
                    && let Some(recent) = s.alarm.next(now.utc - 300_001)
                    && recent <= now.utc
                    && recent > due
                {
                    tx.execute(
                        "INSERT OR IGNORE INTO alarm_occurrences VALUES(?,?,'missed',?,?)",
                        params![id, due, now.utc, s.alarm.label],
                    )
                    .map_err(err)?;
                    due = recent;
                }
                s.next = s.alarm.next(now.utc);
                let inserted = tx
                    .execute(
                        "INSERT OR IGNORE INTO alarm_occurrences VALUES(?,?,'ringing',?,?)",
                        params![id, due, now.utc, s.alarm.label],
                    )
                    .map_err(err)?;
                if inserted == 0 {
                    if !s.alarm.recurring() {
                        s.dismiss();
                    }
                    continue;
                }
                s.active = Some(due);
            }
            if now.utc.saturating_sub(due) > 300_000 {
                finish(&tx, s, "missed", now.utc)?;
                s.dismiss();
                notices.push(Notice::Missed(id));
            } else {
                finish(&tx, s, "ringing", now.utc)?;
                s.ringing = Some(now.utc);
                notices.push(Notice::Alarm(id));
            }
        }
        save(&tx, &self.data, &data)?;
        tx.commit().map_err(err)?;
        self.data = data;
        Ok(notices)
    }
}

fn find(data: &mut Data, id: i64) -> Result<&mut Schedule> {
    data.alarms
        .iter_mut()
        .find(|s| s.alarm.id == id)
        .ok_or("Alarma no encontrada".into())
}

fn finish(tx: &Connection, s: &Schedule, status: &str, now: i64) -> Result<()> {
    if let Some(due) = s.active {
        tx.execute(
            "UPDATE alarm_occurrences SET status=?,handled=? WHERE alarm=? AND due=?",
            params![status, now, s.alarm.id, due],
        )
        .map_err(err)?;
    }
    Ok(())
}

fn save(tx: &Connection, old: &Data, new: &Data) -> Result<()> {
    if old.tools != new.tools {
        tx.execute(
            "INSERT OR REPLACE INTO tools VALUES(1,?)",
            [json(&new.tools)?],
        )
        .map_err(err)?;
    }
    if old.settings != new.settings {
        tx.execute(
            "INSERT OR REPLACE INTO settings VALUES(1,?)",
            [json(&new.settings)?],
        )
        .map_err(err)?;
    }
    if old.timer != new.timer {
        tx.execute(
            "INSERT OR REPLACE INTO pomodoro_state VALUES(1,?)",
            [json(&new.timer)?],
        )
        .map_err(err)?;
    }
    for s in &new.alarms {
        if !old.alarms.contains(s) {
            tx.execute(
                "UPDATE alarms SET value=? WHERE id=?",
                params![json(s)?, s.alarm.id],
            )
            .map_err(err)?;
        }
    }
    Ok(())
}
