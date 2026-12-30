use super::*;
use chrono::DateTime;

#[derive(Serialize, Deserialize)]
struct Backup {
    version: u8,
    data: Data,
    sessions: Vec<(i64, i64, Phase, Option<i64>)>,
    occurrences: Vec<(i64, i64, String, i64, Option<String>)>,
}

impl Store {
    pub fn export(&self) -> Result<String> {
        let mut sessions = vec![];
        let mut stmt = self
            .db
            .prepare("SELECT finished,duration,phase,task FROM pomodoro_sessions")
            .map_err(err)?;
        let mut rows = stmt.query([]).map_err(err)?;
        while let Some(r) = rows.next().map_err(err)? {
            sessions.push((
                r.get(0).map_err(err)?,
                r.get(1).map_err(err)?,
                serde_json::from_str(&r.get::<_, String>(2).map_err(err)?).map_err(err)?,
                r.get(3).map_err(err)?,
            ));
        }
        let mut stmt = self
            .db
            .prepare("SELECT alarm,due,status,handled,label FROM alarm_occurrences")
            .map_err(err)?;
        let occurrences = stmt
            .query_map([], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))
            })
            .map_err(err)?
            .collect::<rusqlite::Result<_>>()
            .map_err(err)?;
        json(&Backup {
            version: 1,
            data: self.data.clone(),
            sessions,
            occurrences,
        })
    }

    pub fn restore(&mut self, content: &str, now: Now) -> Result<()> {
        let Backup {
            version,
            mut data,
            sessions,
            occurrences,
        } = serde_json::from_str(content).map_err(err)?;
        let invalid = "Copia inválida o incompatible";
        if version != 1 {
            return Err(invalid.into());
        }
        data.settings.validate()?;
        data.tools.recover(now)?;
        data.timer.recover(now)?;
        let valid_task =
            |id: Option<i64>| id.is_none_or(|id| data.tools.tasks.iter().any(|t| t.id == id));
        if !valid_task(data.timer.task) {
            return Err(invalid.into());
        }
        let tx = self.db.transaction().map_err(err)?;
        tx.execute_batch(
            "DELETE FROM alarms; DELETE FROM pomodoro_sessions; DELETE FROM alarm_occurrences;",
        )
        .map_err(err)?;
        for (finished, duration, phase, task) in sessions {
            if !(60000..=10800000).contains(&duration)
                || DateTime::from_timestamp_millis(finished).is_none()
                || !valid_task(task)
            {
                return Err(invalid.into());
            }
            tx.execute(
                "INSERT INTO pomodoro_sessions VALUES(?,?,?,?)",
                params![finished, duration, json(&phase)?, task],
            )
            .map_err(err)?;
        }
        let mut max_id = 0;
        for (id, due, status, handled, label) in occurrences {
            if !(1..=9007199254740991).contains(&id)
                || !matches!(
                    status.as_str(),
                    "skipped"
                        | "cancelled"
                        | "missed"
                        | "snoozed"
                        | "ringing"
                        | "dismissed"
                        | "timeout"
                )
                || DateTime::from_timestamp_millis(due).is_none()
                || DateTime::from_timestamp_millis(handled).is_none()
            {
                return Err(invalid.into());
            }
            max_id = max_id.max(id);
            tx.execute(
                "INSERT INTO alarm_occurrences VALUES(?,?,?,?,?)",
                params![id, due, status, handled, label],
            )
            .map_err(err)?;
        }
        for s in &data.alarms {
            s.alarm.validate()?;
            if s.alarm.id < 1
                || s.alarm.id > 9007199254740991
                || s.active.is_some() != (s.ringing.is_some() || s.snoozed.is_some())
                || (s.ringing.is_some() && s.snoozed.is_some())
                || (!s.alarm.enabled && (s.active.is_some() || s.next.is_some()))
                || [s.next, s.active, s.ringing, s.snoozed]
                    .into_iter()
                    .flatten()
                    .any(|t| DateTime::from_timestamp_millis(t).is_none())
            {
                return Err(invalid.into());
            }
            if let Some(due) = s.active {
                let found:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM alarm_occurrences WHERE alarm=? AND due=? AND status=?)",
                    params![s.alarm.id,due,if s.ringing.is_some(){"ringing"}else{"snoozed"}],|r|r.get(0)).map_err(err)?;
                if !found {
                    return Err(invalid.into());
                }
            }
            tx.execute(
                "INSERT INTO alarms VALUES(?,?)",
                params![s.alarm.id, json(s)?],
            )
            .map_err(err)?;
        }
        // Reserve deleted alarm IDs that are still referenced by history.
        if max_id > 0 {
            tx.execute("INSERT INTO sqlite_sequence(name,seq) SELECT 'alarms',0 WHERE NOT EXISTS(SELECT 1 FROM sqlite_sequence WHERE name='alarms')",[]).map_err(err)?;
            tx.execute(
                "UPDATE sqlite_sequence SET seq=max(seq,?) WHERE name='alarms'",
                [max_id],
            )
            .map_err(err)?;
        }
        tx.execute(
            "INSERT OR REPLACE INTO settings VALUES(1,?)",
            [json(&data.settings)?],
        )
        .map_err(err)?;
        tx.execute(
            "INSERT OR REPLACE INTO tools VALUES(1,?)",
            [json(&data.tools)?],
        )
        .map_err(err)?;
        tx.execute(
            "INSERT OR REPLACE INTO pomodoro_state VALUES(1,?)",
            [json(&data.timer)?],
        )
        .map_err(err)?;
        tx.commit().map_err(err)?;
        self.data = data;
        Ok(())
    }
}
