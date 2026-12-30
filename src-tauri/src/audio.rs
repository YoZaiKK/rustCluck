use crate::engine::{Result, Sound};
use base64::{Engine, engine::general_purpose::STANDARD};
use rodio::{OutputStream, OutputStreamBuilder, Sink, Source, buffer::SamplesBuffer};
use std::time::Duration;

// The WebView resamples locally to unsigned 8-bit mono at 16 kHz.
pub fn samples(encoded: &str) -> Result<Vec<u8>> {
    if encoded.len() > 106668 {
        return Err("Audio demasiado largo".into());
    }
    let bytes = STANDARD.decode(encoded).map_err(|_| "Audio inválido")?;
    if !(1600..=80000).contains(&bytes.len()) {
        return Err("Duración de audio inválida".into());
    }
    Ok(bytes)
}

const RATE: u32 = 24_000;

fn tone(sound: &Sound) -> Result<SamplesBuffer> {
    // Frequencies in Hz, seconds between notes, and decay rate.
    let (notes, spacing, decay): (&[f32], f32, f32) = match sound {
        Sound::Custom(encoded) => {
            let values = samples(encoded)?
                .into_iter()
                .map(|v| (f32::from(v) - 128.) / 128.)
                .collect::<Vec<_>>();
            return Ok(SamplesBuffer::new(1, 16000, values));
        }
        Sound::Bell => (&[659., 988.], 0.38, 7.),
        Sound::Chime => (&[784., 1046.], 0.38, 7.),
        Sound::Digital => (&[880., 880.], 0.38, 7.),
        Sound::Gentle => (&[440., 554.], 0.38, 7.),
        Sound::Sunrise => (&[392., 494., 587., 784.], 0.42, 4.),
        Sound::Pulse => (&[1046., 1046., 1046., 1046.], 0.18, 16.),
        Sound::Cascade => (&[1175., 988., 784., 587., 392.], 0.24, 8.),
    };
    let samples = (0..RATE * 2)
        .map(|i| {
            let time = i as f32 / RATE as f32;
            let index = ((time / spacing) as usize).min(notes.len() - 1);
            let t = time - index as f32 * spacing;
            // Ease out at each note boundary and at the loop seam to avoid clicks.
            let end = if index + 1 == notes.len() {
                2.
            } else {
                (index + 1) as f32 * spacing
            };
            let envelope = (t * 90.).min(1.) * (-decay * t).exp() * ((end - time) * 100.).min(1.);
            (std::f32::consts::TAU * notes[index] * t).sin() * envelope * 0.55
        })
        .collect::<Vec<_>>();
    Ok(SamplesBuffer::new(1, RATE, samples))
}

#[derive(Default)]
pub struct Audio {
    output: Option<(OutputStream, Sink)>,
    active: Option<(i64, Sound, u8, bool)>,
}

impl Audio {
    pub fn stop(&mut self) {
        self.output = None;
        self.active = None;
    }

    pub fn play(&mut self, sound: Sound, volume: u8, seconds: u64) -> Result<()> {
        self.play_tone(&sound, volume, seconds, false)
    }
    fn play_tone(&mut self, sound: &Sound, volume: u8, seconds: u64, fade: bool) -> Result<()> {
        self.stop();
        if volume == 0 {
            return Ok(());
        }
        let mut stream = OutputStreamBuilder::open_default_stream()
            .map_err(|_| "No se pudo abrir el dispositivo de audio")?;
        stream.log_on_drop(false);
        let sink = Sink::connect_new(stream.mixer());
        Self::enqueue(&sink, sound, volume, seconds, fade)?;
        self.output = Some((stream, sink));
        Ok(())
    }

    fn enqueue(sink: &Sink, sound: &Sound, volume: u8, seconds: u64, fade: bool) -> Result<()> {
        sink.set_volume(f32::from(volume.min(100)) / 100.);
        let source = tone(sound)?
            .repeat_infinite()
            .take_duration(Duration::from_secs(seconds.min(180)));
        if fade {
            sink.append(source.fade_in(Duration::from_secs(20)));
        } else {
            sink.append(source);
        }
        Ok(())
    }

    pub fn sync(&mut self, active: Option<(i64, Sound, u8, bool)>, seconds: u64) -> Result<()> {
        if self.active != active {
            if let Some((_, sound, volume, fade)) = &active {
                // Report device failure once per occurrence without interrupting scheduling.
                let result = self.play_tone(sound, *volume, seconds, *fade);
                self.active = active;
                result?;
            } else {
                self.stop();
            }
        } else if self.output.as_ref().is_some_and(|(_, sink)| sink.empty()) {
            self.output = None;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn built_in_sounds_render_distinct_two_second_loops_without_files() {
        let mut loops = Vec::new();
        for name in [
            "bell", "chime", "digital", "gentle", "sunrise", "pulse", "cascade",
        ] {
            let sound: Sound = serde_json::from_value(name.into()).unwrap();
            let source = tone(&sound).unwrap();
            assert_eq!(source.total_duration(), Some(Duration::from_secs(2)));
            let samples: Vec<_> = source.collect();
            assert!(samples.iter().all(|v| v.abs() <= 1.));
            assert!(samples.iter().any(|v| v.abs() > 0.2));
            assert!(!loops.contains(&samples), "duplicate tone: {name}");
            loops.push(samples);
        }
    }

    #[test]
    fn preview_plays_immediately_and_alarm_fade_ramps_up_across_loops() {
        let (sink, mut output) = Sink::new();
        Audio::enqueue(&sink, &Sound::Digital, 70, 2, false).unwrap();
        let peak = |samples: &mut dyn Iterator<Item = f32>| {
            samples.take(2400).map(f32::abs).fold(0., f32::max)
        };
        let initial = peak(&mut output);
        assert!(initial > 0.2);
        output.nth(RATE as usize * 2 - 2400).unwrap();
        assert!(sink.empty());

        let (sink, mut output) = Sink::new();
        Audio::enqueue(&sink, &Sound::Digital, 70, 30, true).unwrap();
        assert!(peak(&mut output) < initial * 0.01);
        output.nth(RATE as usize * 20 - 2400 - 1).unwrap();
        assert!(peak(&mut output) > initial * 0.95);
    }
}
