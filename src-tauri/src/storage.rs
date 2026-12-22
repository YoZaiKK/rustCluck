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
    pub settings: Settings,
    pub timer: Timer,
    pub alarms: Vec<Schedule>,
}

#[derive(Deserialize, Debug)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Action {
    Snapshot,
    Settings { settings: Settings },
    Timer { action: TimerAction },
    Save { alarm: Alarm },
    Delete { id: i64 },
    Dismiss { id: i64 },
    Snooze { id: i64 },
    Preview { sound: Sound, volume: u8 },
    Silence,
    Test,
    Autostart { enabled: bool },
    Top,
    Lock,
    Startup,
}

#[derive(Debug, PartialEq)]
pub enum Notice {
    Alarm(i64),
    Missed(i64),
    Finished(Phase),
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
            1 => (),
            _ => {
                return Err(
                    "La base de datos requiere una versión más reciente de rustclock".into(),
                );
            }
        }
        let read = |sql: &str| {
            db.query_row(sql, [], |r| r.get::<_, String>(0))
                .optional()
                .map_err(err)
        };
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
            Action::Top => data.settings.top = !data.settings.top,
            Action::Lock => data.settings.locked = !data.settings.locked,
            Action::Timer { action } => data.timer.act(action, &data.settings, now)?,
            Action::Save { alarm } => {
                let mut schedule = Schedule::new(alarm, now.utc)?;
                let id = schedule.alarm.id;
                if id == 0 {
                    tx.execute("INSERT INTO alarms(value) VALUES('')", [])
                        .map_err(err)?;
                    schedule.alarm.id = tx.last_insert_rowid();
                    data.alarms.push(schedule);
                } else {
                    let old = find(&mut data, id)?;
                    finish(&tx, old, "cancelled", now.utc)?;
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
        if data.timer.end.is_some() {
            let left = data.timer.left(now);
            if left == 0 {
                let phase = data.timer.phase;
                tx.execute(
                    "INSERT INTO pomodoro_sessions VALUES(?,?,?)",
                    params![now.utc, data.timer.duration, json(&phase)?],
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
                if s.alarm.days == 0 {
                    // Changing zones can move a local deadline into the past.
                    // Let the normal grace period decide whether it should ring.
                    s.next = s.alarm.one_shot_due();
                } else if s.next.is_none_or(|t| t > now.utc) {
                    s.next = s.alarm.next(now.utc);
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
                if s.alarm.days != 0
                    && let Some(recent) = s.alarm.next(now.utc - 300_001)
                    && recent <= now.utc
                    && recent > due
                {
                    tx.execute(
                        "INSERT OR IGNORE INTO alarm_occurrences VALUES(?,?,'missed',?)",
                        params![id, due, now.utc],
                    )
                    .map_err(err)?;
                    due = recent;
                }
                s.next = s.alarm.next(now.utc);
                let inserted = tx
                    .execute(
                        "INSERT OR IGNORE INTO alarm_occurrences VALUES(?,?,'ringing',?)",
                        params![id, due, now.utc],
                    )
                    .map_err(err)?;
                if inserted == 0 {
                    if s.alarm.days == 0 {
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
