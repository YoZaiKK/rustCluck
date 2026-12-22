use super::*;
use chrono::{Local, TimeZone, Utc};

fn now(ms: i64) -> Now {
    let utc = Local
        .with_ymd_and_hms(2026, 6, 15, 8, 0, 0)
        .unwrap()
        .timestamp_millis();
    Now {
        utc: utc + ms,
        elapsed: ms,
    }
}

fn store() -> Store {
    Store::open(Connection::open_in_memory().unwrap(), now(0)).unwrap()
}

fn alarm(days: u8) -> Alarm {
    Alarm {
        id: 0,
        label: "Prueba".into(),
        time: "08:01".into(),
        days,
        date: (days == 0).then(|| "2026-06-15".into()),
        enabled: true,
        sound: Sound::Digital,
        volume: 40,
        snooze: 5,
        notify: true,
    }
}

fn add(s: &mut Store, days: u8) {
    s.apply(Action::Save { alarm: alarm(days) }, now(0))
        .unwrap();
}

fn timer(s: &mut Store, action: TimerAction, time: i64) {
    s.apply(Action::Timer { action }, now(time)).unwrap();
}

#[test]
fn paused_restart_and_resume_preserve_remaining() {
    let mut s = store();
    timer(&mut s, TimerAction::Start, 0);
    timer(&mut s, TimerAction::Pause, 35_000);
    let mut s = Store::open(s.db, now(60_000)).unwrap();
    assert!(s.data.timer.paused);
    assert_eq!(s.data.timer.left(now(80_000)), 1_465_000);
    timer(&mut s, TimerAction::Resume, 100_000);
    assert_eq!(s.data.timer.left(now(110_000)), 1_455_000);
    timer(&mut s, TimerAction::Reset, 110_000);
    assert_eq!(s.data.timer.remaining, 1_500_000);
    assert_eq!(s.data.timer.end, None);
}

#[test]
fn wall_clock_jump_does_not_end_focus_early() {
    let mut s = store();
    timer(&mut s, TimerAction::Start, 0);
    let jump = Now {
        utc: now(9_000_000).utc,
        elapsed: 1000,
    };
    assert!(s.tick(jump, true).unwrap().is_empty());
    assert_eq!(s.data.timer.left(jump), 1_499_000);
    let s = Store::open(s.db, jump).unwrap();
    assert_eq!(s.data.timer.left(jump), 1_499_000);
}

#[test]
fn four_completed_sessions_offer_long_break_skips_do_not_count() {
    let mut s = store();
    timer(&mut s, TimerAction::Skip, 0);
    assert_eq!(s.data.timer.completed, 0);
    timer(&mut s, TimerAction::Skip, 0);
    for n in 1..=4 {
        timer(&mut s, TimerAction::Start, (n - 1) * 1_500_000);
        assert_eq!(
            s.tick(now(n * 1_500_000), false).unwrap(),
            vec![Notice::Finished(Phase::Focus)]
        );
        assert_eq!(
            s.data.timer.phase,
            if n == 4 { Phase::Long } else { Phase::Short }
        );
        timer(&mut s, TimerAction::Skip, n * 1_500_000);
    }
    assert_eq!(s.data.timer.completed, 4);
    timer(&mut s, TimerAction::Stop, 6_000_000);
    assert_eq!(s.data.timer.completed, 0);
}

#[test]
fn late_restart_emits_one_event_and_starts_fresh_break() {
    let mut s = store();
    let settings = Settings {
        auto_break: true,
        auto_focus: true,
        ..Settings::default()
    };
    s.apply(Action::Settings { settings }, now(0)).unwrap();
    timer(&mut s, TimerAction::Start, 0);
    let late = now(7_200_000);
    let mut s = Store::open(s.db, late).unwrap();
    assert_eq!(
        s.tick(late, true).unwrap(),
        vec![Notice::Finished(Phase::Focus)]
    );
    assert_eq!(s.data.timer.left(late), 300_000);
    assert!(s.tick(late, false).unwrap().is_empty());
    assert_eq!(
        s.tick(now(7_500_000), false).unwrap(),
        vec![Notice::Finished(Phase::Short)]
    );
    assert_eq!(s.data.timer.left(now(7_500_000)), 1_500_000);
}

#[test]
fn snooze_survives_restart_dismiss_disables_one_shot() {
    let mut s = store();
    add(&mut s, 0);
    assert_eq!(s.tick(now(60_000), false).unwrap(), vec![Notice::Alarm(1)]);
    s.apply(Action::Snooze { id: 1 }, now(61_000)).unwrap();
    assert!(s.apply(Action::Snooze { id: 1 }, now(61_000)).is_err());
    let mut s = Store::open(s.db, now(100_000)).unwrap();
    assert!(s.tick(now(360_999), false).unwrap().is_empty());
    assert_eq!(s.tick(now(361_000), false).unwrap(), vec![Notice::Alarm(1)]);
    s.apply(Action::Dismiss { id: 1 }, now(362_000)).unwrap();
    assert!(!s.data.alarms[0].alarm.enabled);
    assert_eq!(s.data.alarms[0].active, None);
}

#[test]
fn duplicate_due_is_not_redelivered_after_clock_rollback() {
    let mut s = store();
    add(&mut s, 127);
    assert_eq!(s.tick(now(60_000), false).unwrap(), vec![Notice::Alarm(1)]);
    s.apply(Action::Dismiss { id: 1 }, now(61_000)).unwrap();
    s.tick(now(0), true).unwrap();
    assert!(s.tick(now(60_000), false).unwrap().is_empty());
    assert_eq!(s.data.alarms[0].next, Some(now(86_460_000).utc));
}

#[test]
fn simultaneous_alarms_timeout_and_dismiss_independently() {
    let mut s = store();
    add(&mut s, 0);
    add(&mut s, 31);
    assert_eq!(
        s.tick(now(60_000), false).unwrap(),
        vec![Notice::Alarm(1), Notice::Alarm(2)]
    );
    s.apply(Action::Dismiss { id: 1 }, now(70_000)).unwrap();
    assert!(s.data.alarms[1].ringing.is_some());
    assert_eq!(
        s.tick(now(240_000), false).unwrap(),
        vec![Notice::Missed(2)]
    );
    assert!(s.data.alarms[1].alarm.enabled);
    assert!(s.data.alarms[1].ringing.is_none());
}

#[test]
fn five_minute_grace_period_is_inclusive() {
    for (delay, expected) in [(300_000, Notice::Alarm(1)), (300_001, Notice::Missed(1))] {
        let mut s = store();
        add(&mut s, 0);
        assert_eq!(s.tick(now(60_000 + delay), true).unwrap(), vec![expected]);
        assert!(s.tick(now(60_000 + delay), true).unwrap().is_empty());
    }
}

#[test]
fn delayed_daily_alarm_uses_most_recent_occurrence() {
    let mut s = store();
    add(&mut s, 127);
    assert_eq!(
        s.tick(now(86_465_000), true).unwrap(),
        vec![Notice::Alarm(1)]
    );
    assert_eq!(s.data.alarms[0].active, Some(now(86_460_000).utc));
}

#[test]
fn disabling_and_deleting_clear_pending_work() {
    let mut s = store();
    add(&mut s, 0);
    add(&mut s, 127);
    let mut a = s.data.alarms[0].alarm.clone();
    a.enabled = false;
    s.apply(Action::Save { alarm: a }, now(0)).unwrap();
    s.apply(Action::Delete { id: 2 }, now(0)).unwrap();
    let mut s = Store::open(s.db, now(60_000)).unwrap();
    assert_eq!(s.data.alarms.len(), 1);
    assert!(s.tick(now(60_000), false).unwrap().is_empty());
}

#[test]
fn restart_resolves_one_shot_in_current_zone_before_applying_grace_period() {
    for (time, expected) in [(90_000, Notice::Alarm(1)), (420_000, Notice::Missed(1))] {
        let mut s = store();
        add(&mut s, 0);
        // The previous zone placed 08:01 one hour later than the current zone.
        let mut schedule = s.data.alarms[0].clone();
        schedule.next = Some(now(3_660_000).utc);
        s.db.execute(
            "UPDATE alarms SET value=? WHERE id=1",
            [json(&schedule).unwrap()],
        )
        .unwrap();
        let mut s = Store::open(s.db, now(time)).unwrap();
        assert_eq!(s.tick(now(time), true).unwrap(), vec![expected]);
        let mut s = Store::open(s.db, now(time)).unwrap();
        assert!(s.tick(now(time), true).unwrap().is_empty());
        assert_eq!(s.data.alarms[0].alarm.enabled, time == 90_000);
        assert_eq!(s.data.alarms[0].ringing.is_some(), time == 90_000);
    }
}

#[test]
fn resync_does_not_replace_a_snoozed_deadline() {
    let mut s = store();
    add(&mut s, 0);
    s.tick(now(60_000), false).unwrap();
    s.apply(Action::Snooze { id: 1 }, now(61_000)).unwrap();
    let mut s = Store::open(s.db, now(100_000)).unwrap();
    assert!(s.tick(now(100_000), true).unwrap().is_empty());
    assert_eq!(s.data.alarms[0].snoozed, Some(now(361_000).utc));
    assert_eq!(s.tick(now(361_000), true).unwrap(), vec![Notice::Alarm(1)]);
}

#[test]
fn dst_gap_and_fold_resolve_to_the_first_valid_instant() {
    let zone = chrono_tz::America::New_York;
    let mut a = alarm(127);
    a.time = "02:30".into();
    assert_eq!(
        a.on(&zone, "2026-03-08".parse().unwrap()),
        Some(
            Utc.with_ymd_and_hms(2026, 3, 8, 7, 0, 0)
                .unwrap()
                .timestamp_millis()
        )
    );
    a.time = "01:30".into();
    assert_eq!(
        a.on(&zone, "2026-11-01".parse().unwrap()),
        Some(
            Utc.with_ymd_and_hms(2026, 11, 1, 5, 30, 0)
                .unwrap()
                .timestamp_millis()
        )
    );
}

#[test]
fn invalid_data_is_rejected_and_failed_transactions_leave_state_unchanged() {
    let mut s = store();
    let original = s.data.clone();
    for invalid in [
        Alarm {
            days: 128,
            ..alarm(1)
        },
        Alarm {
            snooze: 0,
            ..alarm(1)
        },
        Alarm {
            time: "24:00".into(),
            ..alarm(1)
        },
    ] {
        assert!(s.apply(Action::Save { alarm: invalid }, now(0)).is_err());
    }
    let settings = Settings {
        cycles: 0,
        ..Settings::default()
    };
    assert!(s.apply(Action::Settings { settings }, now(0)).is_err());
    s.db.execute_batch("PRAGMA query_only=ON").unwrap();
    assert!(s.apply(Action::Top, now(0)).is_err());
    assert_eq!(s.data, original);
}

#[test]
fn future_schema_and_invalid_saved_state_are_rejected() {
    let s = store();
    s.db.execute("INSERT INTO settings VALUES(1,'bad data')", [])
        .unwrap();
    assert!(Store::open(s.db, now(0)).is_err());
    let s = store();
    s.db.execute_batch("PRAGMA user_version=99").unwrap();
    assert!(Store::open(s.db, now(0)).is_err());
}
