use chrono::{Datelike, Local, NaiveDate, NaiveTime, TimeZone, Utc};
use serde::{Deserialize, Serialize};

pub type Result<T> = std::result::Result<T, String>;

#[derive(Clone, Copy, Debug)]
pub struct Now {
    pub utc: i64,
    pub elapsed: i64,
}

impl Now {
    pub fn read() -> Self {
        #[cfg(windows)]
        let elapsed = {
            let mut ticks = 0;
            // SAFETY: QueryInterruptTime writes a single u64 to this valid stack pointer.
            // The biased count includes time spent suspended, independent of wall-clock changes.
            unsafe {
                windows_sys::Win32::System::WindowsProgramming::QueryInterruptTime(&mut ticks)
            };
            (ticks / 10_000) as i64
        };
        #[cfg(not(windows))]
        let elapsed = {
            static START: std::sync::OnceLock<std::time::Instant> = std::sync::OnceLock::new();
            START
                .get_or_init(std::time::Instant::now)
                .elapsed()
                .as_millis() as i64
        };
        Self {
            utc: Utc::now().timestamp_millis(),
            elapsed,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FacePalette {
    pub accent: String,
    pub ink: String,
    pub second_color: String,
}

fn valid_color(c: &str) -> bool {
    c.len() == 7 && c.starts_with('#') && c[1..].bytes().all(|b| b.is_ascii_hexdigit())
}

fn valid_face_id(id: &str) -> bool {
    (1..=64).contains(&id.len())
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(default, rename_all = "camelCase")]
pub struct Settings {
    pub face_id: String,
    pub face_palettes: std::collections::BTreeMap<String, FacePalette>,
    pub goal: u8,
    pub show_date: bool,
    pub seconds: bool,
    pub twelve: bool,
    pub accent: String,
    pub ink: String,
    pub second_color: String,
    pub scale: u8,
    pub opacity: u8,
    pub zones: Vec<String>,
    pub compact: bool,
    pub shortcuts: bool,
    pub english: bool,
    pub top: bool,
    pub locked: bool,
    pub start_hidden: bool,
    pub notifications: bool,
    pub muted: bool,
    pub volume: u8,
    pub focus: u16,
    pub short: u16,
    pub long: u16,
    pub cycles: u8,
    pub auto_break: bool,
    pub auto_focus: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            face_id: "classic".into(),
            face_palettes: Default::default(),
            goal: 8,
            show_date: true,
            seconds: true,
            twelve: false,
            accent: "#2fa46a".into(),
            ink: "#ffffff".into(),
            second_color: "#fb2c36".into(),
            scale: 100,
            opacity: 100,
            zones: vec![],
            compact: false,
            shortcuts: false,
            english: false,
            top: false,
            locked: false,
            start_hidden: false,
            notifications: true,
            muted: false,
            volume: 70,
            focus: 25,
            short: 5,
            long: 15,
            cycles: 4,
            auto_break: false,
            auto_focus: false,
        }
    }
}

impl Settings {
    pub fn validate(&self) -> Result<()> {
        if !valid_face_id(&self.face_id)
            || self.face_palettes.len() > 100
            || self.face_palettes.iter().any(|(id, p)| {
                !valid_face_id(id)
                    || !valid_color(&p.accent)
                    || !valid_color(&p.ink)
                    || !valid_color(&p.second_color)
            })
        {
            return Err("Esfera o paleta inválida".into());
        }
        if !(1..=100).contains(&self.goal)
            || !(55..=100).contains(&self.scale)
            || self.opacity > 100
            || self.zones.len() > 12
            || self.zones.iter().any(|z| z.len() > 80)
            || [&self.accent, &self.ink, &self.second_color]
                .iter()
                .any(|c| !valid_color(c))
            || self.volume > 100
            || !(1..=12).contains(&self.cycles)
            || [self.focus, self.short, self.long]
                .iter()
                .any(|v| !(1..=180).contains(v))
        {
            return Err("Duración, ciclos o volumen fuera de rango".into());
        }
        Ok(())
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Phase {
    #[default]
    Focus,
    Short,
    Long,
}

#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TimerAction {
    Start,
    Pause,
    Resume,
    Reset,
    Skip,
    Stop,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Timer {
    #[serde(default)]
    pub task: Option<i64>,
    pub phase: Phase,
    pub completed: u32,
    pub duration: i64,
    pub remaining: i64,
    pub deadline: Option<i64>,
    pub paused: bool,
    #[serde(skip)]
    pub end: Option<i64>,
}

impl Timer {
    pub fn ready(&mut self, settings: &Settings) {
        let minutes = match self.phase {
            Phase::Focus => settings.focus,
            Phase::Short => settings.short,
            Phase::Long => settings.long,
        };
        self.duration = i64::from(minutes) * 60_000;
        self.remaining = self.duration;
        self.deadline = None;
        self.end = None;
        self.paused = false;
    }

    pub fn recover(&mut self, now: Now) -> Result<()> {
        if !(60_000..=10_800_000).contains(&self.duration)
            || !(0..=self.duration).contains(&self.remaining)
            || (self.paused && self.deadline.is_some())
        {
            return Err("Estado de Pomodoro inválido".into());
        }
        if let Some(deadline) = self.deadline {
            self.remaining = deadline.saturating_sub(now.utc).clamp(0, self.duration);
            self.start(now);
        }
        Ok(())
    }

    fn start(&mut self, now: Now) {
        self.paused = false;
        self.deadline = Some(now.utc + self.remaining);
        self.end = Some(now.elapsed + self.remaining);
    }

    pub fn left(&self, now: Now) -> i64 {
        self.end
            .map_or(self.remaining, |end| (end - now.elapsed).max(0))
    }

    pub fn act(&mut self, action: TimerAction, settings: &Settings, now: Now) -> Result<()> {
        match action {
            TimerAction::Start if self.end.is_none() && !self.paused => self.start(now),
            TimerAction::Resume if self.paused => self.start(now),
            TimerAction::Pause if self.end.is_some() => {
                self.remaining = self.left(now);
                self.end = None;
                self.deadline = None;
                self.paused = true;
            }
            TimerAction::Reset => self.ready(settings),
            TimerAction::Stop => {
                *self = Self::default();
                self.ready(settings);
            }
            TimerAction::Skip => self.advance(settings, now, false),
            _ => return Err("La sesión ya cambió de estado".into()),
        }
        Ok(())
    }

    pub fn advance(&mut self, settings: &Settings, now: Now, finished: bool) {
        let focus = self.phase == Phase::Focus;
        self.phase = if focus {
            if finished {
                self.completed = self.completed.saturating_add(1);
            }
            if finished && self.completed.is_multiple_of(settings.cycles.into()) {
                Phase::Long
            } else {
                Phase::Short
            }
        } else {
            Phase::Focus
        };
        self.ready(settings);
        if finished
            && (if focus {
                settings.auto_break
            } else {
                settings.auto_focus
            })
        {
            self.start(now);
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Sound {
    Bell,
    Chime,
    Digital,
    Gentle,
    Sunrise,
    Pulse,
    Cascade,
    Custom(String),
}

#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Alarm {
    pub id: i64,
    pub label: String,
    pub time: String,
    pub date: Option<String>,
    pub days: u8, // Monday is bit zero. A zero mask uses the date field.
    #[serde(default)]
    pub interval: u16,
    #[serde(default)]
    pub monthly: bool,
    #[serde(default)]
    pub resume_date: Option<String>,
    #[serde(default)]
    pub max_snoozes: Option<u8>,
    #[serde(default)]
    pub fade: bool,
    pub enabled: bool,
    pub sound: Sound,
    pub volume: u8,
    pub snooze: u8,
    pub notify: bool,
}

impl Alarm {
    pub fn recurring(&self) -> bool {
        self.days != 0 || self.interval != 0 || self.monthly
    }
    pub fn same_schedule(&self, b: &Self) -> bool {
        self.days == b.days
            && self.enabled == b.enabled
            && self.date == b.date
            && self.time == b.time
            && self.interval == b.interval
            && self.monthly == b.monthly
            && self.resume_date == b.resume_date
    }
    pub fn validate(&self) -> Result<()> {
        if let Sound::Custom(s) = &self.sound {
            crate::audio::samples(s)?;
        }
        if self.label.trim().is_empty()
            || self.label.chars().count() > 80
            || self.label.chars().any(char::is_control)
            || self.volume > 100
            || !(1..=60).contains(&self.snooze)
            || self.interval > 365
            || (self.interval > 0 && self.monthly)
            || (self.days != 0 && (self.monthly || self.interval > 0))
            || self.resume_date.as_ref().is_some_and(|s| {
                !self.recurring() || s.len() != 10 || s.parse::<NaiveDate>().is_err()
            })
            || self.days > 127
            || self.time.len() != 5
            || NaiveTime::parse_from_str(&self.time, "%H:%M").is_err()
            || match (self.days, self.date.as_deref()) {
                (0, Some(s)) => s.len() != 10 || s.parse::<NaiveDate>().is_err(),
                (0, None) | (_, Some(_)) => true,
                (_, None) => false,
            }
        {
            return Err("Revisa el nombre, la fecha, la hora y los días de la alarma".into());
        }
        Ok(())
    }

    // Resolve a fold once at its earlier instant. Walk a gap to its first valid minute.
    pub fn on<T: TimeZone>(&self, zone: &T, date: NaiveDate) -> Option<i64> {
        if self.days == 0 {
            let anchor = self.date.as_ref()?.parse::<NaiveDate>().ok()?;
            let since = (date - anchor).num_days();
            if since < 0
                || (self.monthly && anchor.day() != date.day())
                || (self.interval > 0 && since % i64::from(self.interval) != 0)
                || (!self.recurring() && since != 0)
            {
                return None;
            }
        } else if self.days & (1 << date.weekday().num_days_from_monday()) == 0 {
            return None;
        }
        let local = date.and_time(NaiveTime::parse_from_str(&self.time, "%H:%M").ok()?);
        (0..=1440).find_map(|delta| {
            let candidate = local.checked_add_signed(chrono::Duration::minutes(delta))?;
            zone.from_local_datetime(&candidate)
                .earliest()
                .map(|t| t.timestamp_millis())
        })
    }

    pub fn one_shot_due(&self) -> Option<i64> {
        self.on(&Local, self.date.as_ref()?.parse().ok()?)
    }

    pub fn next(&self, after: i64) -> Option<i64> {
        if !self.enabled {
            return None;
        }
        if !self.recurring() {
            return self.one_shot_due().filter(|t| *t > after);
        }
        let mut date = Local.timestamp_millis_opt(after).single()?.date_naive();
        for bound in [&self.date, &self.resume_date].into_iter().flatten() {
            date = date.max(bound.parse().ok()?);
        }
        let limit = if self.monthly {
            62
        } else {
            u64::from(self.interval.max(7))
        };
        (0..=limit)
            .filter_map(|d| self.on(&Local, date.checked_add_days(chrono::Days::new(d))?))
            .find(|t| *t > after)
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Schedule {
    #[serde(default)]
    pub snoozes: u8,
    pub alarm: Alarm,
    pub next: Option<i64>,
    pub active: Option<i64>,
    pub snoozed: Option<i64>,
    pub ringing: Option<i64>,
}

impl Schedule {
    pub fn new(alarm: Alarm, now: i64) -> Result<Self> {
        alarm.validate()?;
        let next = alarm.next(now);
        if alarm.enabled && next.is_none() {
            return Err("Elige una fecha y hora futuras".into());
        }
        Ok(Self {
            alarm,
            snoozes: 0,
            next,
            active: None,
            snoozed: None,
            ringing: None,
        })
    }

    pub fn dismiss(&mut self) {
        self.snoozed = None;
        self.ringing = None;
        self.active = None;
        self.snoozes = 0;
        if !self.alarm.recurring() {
            self.alarm.enabled = false;
        }
    }

    pub fn snooze(&mut self, now: i64) {
        self.ringing = None;
        self.snoozes = self.snoozes.saturating_add(1);
        self.snoozed = Some(now + i64::from(self.alarm.snooze) * 60_000);
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Countdown {
    pub id: i64,
    pub label: String,
    pub duration: i64,
    pub remaining: i64,
    pub deadline: Option<i64>,
    #[serde(skip)]
    pub end: Option<i64>,
}

impl Countdown {
    pub fn recover(&mut self, now: Now) -> Result<()> {
        if !(1000..=86_400_000).contains(&self.duration)
            || !(0..=self.duration).contains(&self.remaining)
            || self.label.chars().count() > 80
            || self.id <= 0
        {
            return Err("Temporizador inválido".into());
        }
        if let Some(deadline) = self.deadline {
            self.remaining = deadline.saturating_sub(now.utc).clamp(0, self.duration);
            self.start(now);
        }
        Ok(())
    }
    pub fn left(&self, now: Now) -> i64 {
        self.end
            .map_or(self.remaining, |end| (end - now.elapsed).max(0))
    }
    pub fn start(&mut self, now: Now) {
        self.deadline = Some(now.utc + self.remaining);
        self.end = Some(now.elapsed + self.remaining);
    }
    pub fn stop(&mut self, left: i64) {
        self.deadline = None;
        self.end = None;
        self.remaining = left;
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Task {
    pub id: i64,
    pub label: String,
    pub project: String,
    pub estimate: u8,
    pub done: bool,
}
impl Task {
    pub fn validate(&self) -> Result<()> {
        if self.label.trim().is_empty()
            || self.label.chars().count() > 80
            || self.project.chars().count() > 80
            || !(1..=99).contains(&self.estimate)
        {
            return Err("Tarea inválida".into());
        }
        Ok(())
    }
}
