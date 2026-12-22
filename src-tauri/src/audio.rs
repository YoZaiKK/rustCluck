use crate::engine::{Result, Sound};
use rodio::{OutputStream, OutputStreamBuilder, Sink, Source, buffer::SamplesBuffer};
use std::time::Duration;

// Original, locally synthesized two-note sounds. No codecs, network or audio assets.
fn tone(sound: Sound) -> SamplesBuffer {
    let notes = match sound {
        Sound::Bell => [659., 988.],
        Sound::Chime => [784., 1046.],
        Sound::Digital => [880., 880.],
        Sound::Gentle => [440., 554.],
    };
    let rate = 24000;
    let samples = (0..rate * 2)
        .map(|i| {
            let time = i as f32 / rate as f32;
            let index = usize::from(time >= 0.38);
            let t = time - index as f32 * 0.38;
            let envelope = (t * 90.).min(1.) * (-7. * t).exp();
            (std::f32::consts::TAU * notes[index] * t).sin() * envelope * 0.55
        })
        .collect::<Vec<_>>();
    SamplesBuffer::new(1, rate, samples)
}

#[derive(Default)]
pub struct Audio {
    output: Option<(OutputStream, Sink)>,
    active: Option<(i64, Sound, u8)>,
}

impl Audio {
    pub fn stop(&mut self) {
        self.output = None;
        self.active = None;
    }

    pub fn play(&mut self, sound: Sound, volume: u8, seconds: u64) -> Result<()> {
        self.stop();
        if volume == 0 {
            return Ok(());
        }
        let mut stream = OutputStreamBuilder::open_default_stream()
            .map_err(|_| "No se pudo abrir el dispositivo de audio")?;
        stream.log_on_drop(false);
        let sink = Sink::connect_new(stream.mixer());
        sink.set_volume(f32::from(volume.min(100)) / 100.);
        sink.append(
            tone(sound)
                .repeat_infinite()
                .take_duration(Duration::from_secs(seconds.min(180))),
        );
        self.output = Some((stream, sink));
        Ok(())
    }

    pub fn sync(&mut self, active: Option<(i64, Sound, u8)>, seconds: u64) -> Result<()> {
        if self.active != active {
            if let Some((_, sound, volume)) = active {
                // Report device failure once per occurrence without interrupting scheduling.
                let result = self.play(sound, volume, seconds);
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
