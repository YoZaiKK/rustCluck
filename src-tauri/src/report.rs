use crate::{engine::*, storage::err};
use chrono::{Local, TimeZone};
use rusqlite::{Connection, OpenFlags};
use serde::Serialize;
use std::collections::BTreeMap;
use tauri::Manager;

#[derive(Serialize, Default)]
struct Day {
    date: String,
    sessions: u64,
    focus: i64,
    rest: i64,
}
#[derive(Serialize)]
struct Entry {
    due: i64,
    label: String,
    status: String,
}
#[derive(Serialize)]
pub struct Report {
    days: Vec<Day>,
    streak: u64,
    history: Vec<Entry>,
    tasks: BTreeMap<i64, u64>,
}

#[tauri::command]
pub async fn report(app: tauri::AppHandle) -> Result<Report> {
    let path = app.path().app_data_dir().map_err(err)?.join("rustclock.db");
    tauri::async_runtime::spawn_blocking(move || {
        let mut db =
            Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(err)?;
        let tx = db.transaction().map_err(err)?;
        read(&tx, Now::read())
    })
    .await
    .map_err(err)?
}

pub fn read(db: &Connection, now: Now) -> Result<Report> {
    let local = |ms| {
        Local
            .timestamp_millis_opt(ms)
            .single()
            .map(|dt| dt.date_naive())
            .ok_or("Fecha inválida")
    };
    let today = local(now.utc)?;
    let mut days = BTreeMap::new();
    let mut tasks = BTreeMap::new();
    let mut stmt = db
        .prepare("SELECT finished,duration,phase,task FROM pomodoro_sessions WHERE finished<=?")
        .map_err(err)?;
    let mut rows = stmt.query([now.utc]).map_err(err)?;
    while let Some(r) = rows.next().map_err(err)? {
        let date = local(r.get(0).map_err(err)?)?;
        let duration: i64 = r.get(1).map_err(err)?;
        let phase: Phase =
            serde_json::from_str(&r.get::<_, String>(2).map_err(err)?).map_err(err)?;
        let day = days.entry(date).or_insert_with(Day::default);
        if phase == Phase::Focus {
            day.sessions += 1;
            day.focus += duration;
            if let Some(id) = r.get::<_, Option<i64>>(3).map_err(err)? {
                *tasks.entry(id).or_default() += 1;
            }
        } else {
            day.rest += duration;
        }
    }
    let mut streak = 0;
    let mut date = today;
    if days.get(&date).is_none_or(|d| d.sessions == 0) {
        date -= chrono::Duration::days(1);
    }
    while days.get(&date).is_some_and(|d| d.sessions > 0) {
        streak += 1;
        date -= chrono::Duration::days(1);
    }
    let days = (0..7)
        .rev()
        .map(|n| {
            let date = today - chrono::Days::new(n);
            Day {
                date: date.to_string(),
                ..days.remove(&date).unwrap_or_default()
            }
        })
        .collect();
    let mut stmt=db.prepare("SELECT due,coalesce(label,'Alarma #'||alarm),status FROM alarm_occurrences ORDER BY due DESC LIMIT 100").map_err(err)?;
    let history = stmt
        .query_map([], |r| {
            Ok(Entry {
                due: r.get(0)?,
                label: r.get(1)?,
                status: r.get(2)?,
            })
        })
        .map_err(err)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(err)?;
    Ok(Report {
        days,
        streak,
        history,
        tasks,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn local_days_and_breaks() {
        let now = Now::read();
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch("CREATE TABLE pomodoro_sessions(finished,duration,phase,task); CREATE TABLE alarm_occurrences(due,label,status,alarm);").unwrap();
        assert_eq!(read(&db, now).unwrap().days.len(), 7);
        let midnight = Local::now()
            .date_naive()
            .and_hms_opt(0, 0, 0)
            .unwrap()
            .and_local_timezone(Local)
            .earliest()
            .unwrap()
            .timestamp_millis();
        for (at, phase) in [
            (midnight - 1, Phase::Focus),
            (midnight, Phase::Short),
            (midnight, Phase::Focus),
        ] {
            db.execute(
                "INSERT INTO pomodoro_sessions VALUES(?,60000,?,1)",
                rusqlite::params![at, serde_json::to_string(&phase).unwrap()],
            )
            .unwrap();
        }
        let r = read(&db, now).unwrap();
        assert_eq!(r.streak, 2);
        assert_eq!(r.tasks[&1], 2);
        assert_eq!(r.days[6].sessions, 1);
        assert_eq!(r.days[6].rest, 60000);
        assert_eq!(r.days[5].focus, 60000);
    }
}
