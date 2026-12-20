//! Linux speech EQ. Feed ordinary, seekable PCM to the system media element
//! instead of sending its output through WebKitGTK's second audio device.
use crate::{
    error::{AppError, Result},
    http_client::HttpClient,
    media_proxy::{byte_range, failure},
    models::Track,
    storage::background,
};
use axum::{
    body::Body,
    http::{header, Response, StatusCode},
};
use futures_util::{stream, StreamExt};
use std::{io::Cursor, path::PathBuf, sync::Arc};
use symphonia::core::{
    codecs::audio::{AudioCodecParameters, AudioDecoderOptions},
    formats::{probe::Hint, TrackType},
    io::MediaSourceStream,
    packet::Packet,
};
use tokio::{
    io::AsyncReadExt,
    sync::{mpsc, Mutex},
};

// Keep compressed audio only, with bounded work for malformed inputs. Large
// or unsupported chapters fall back to their normal protected MP3 route.
const MAX_INPUT: usize = 48 * 1024 * 1024;
const MAX_PACKETS: usize = 260_000;
const HEADER: u64 = 44;
const CHUNK: usize = 32 * 1024;

#[derive(Default)]
pub(crate) struct Cache {
    current: Mutex<Option<(String, Arc<Recording>)>>,
}

impl Cache {
    async fn load(
        &self,
        http: &HttpClient,
        track: &Track,
        local: Option<PathBuf>,
    ) -> Result<Arc<Recording>> {
        if track.size > MAX_INPUT as u64 {
            return Err(invalid());
        }
        // Serialize the initial fetch and WebKit's concurrent range probes.
        let mut current = self.current.lock().await;
        let key = format!("{}:{}:{}", local.is_some(), track.size, track.url);
        if let Some((id, rec)) = current.as_ref() {
            if *id == key {
                return Ok(rec.clone());
            }
        }
        let bytes = if let Some(path) = local {
            let file = tokio::fs::File::open(path).await?;
            let mut bytes = Vec::new();
            file.take(MAX_INPUT as u64 + 1)
                .read_to_end(&mut bytes)
                .await?;
            bytes
        } else {
            http.bytes(&track.url, false, MAX_INPUT).await?
        };
        if bytes.len() > MAX_INPUT || (track.size > 0 && bytes.len() as u64 != track.size) {
            return Err(invalid());
        }
        let rec = Arc::new(background(move || Recording::index(bytes)).await?);
        *current = Some((key, rec.clone()));
        Ok(rec)
    }

    pub async fn serve(
        &self,
        http: &HttpClient,
        track: &Track,
        local: Option<PathBuf>,
        range: Option<&str>,
        head: bool,
    ) -> Response<Body> {
        let network = local.is_none().then(|| http.network());
        let rec = match self.load(http, track, local).await {
            Ok(rec) => rec,
            Err(_) => {
                return failure(
                    StatusCode::UNPROCESSABLE_ENTITY,
                    "Speech processing unavailable",
                )
            }
        };
        let Some((start, len)) = byte_range(range, rec.size) else {
            let mut response = failure(StatusCode::RANGE_NOT_SATISFIABLE, "Unsupported range");
            response.headers_mut().insert(
                header::CONTENT_RANGE,
                format!("bytes */{}", rec.size).parse().unwrap(),
            );
            return response;
        };
        let mut response = Response::builder()
            .status(if range.is_some() {
                StatusCode::PARTIAL_CONTENT
            } else {
                StatusCode::OK
            })
            .header(header::CONTENT_TYPE, "audio/wav")
            .header(header::ACCEPT_RANGES, "bytes")
            .header(header::CONTENT_LENGTH, len)
            .header(header::CACHE_CONTROL, "no-store")
            .header("X-Content-Type-Options", "nosniff");
        if range.is_some() {
            response = response.header(
                header::CONTENT_RANGE,
                format!("bytes {start}-{}/{}", start + len - 1, rec.size),
            );
        }
        let body = if head {
            Body::empty()
        } else {
            // Keep the decoder off the async executor. Bounded backpressure
            // stops it promptly when the player seeks or closes this request.
            let (tx, rx) = mpsc::channel(4);
            tokio::task::spawn_blocking(move || {
                if rec
                    .render(start, len, |block| tx.blocking_send(Ok(block)).is_ok())
                    .is_err()
                {
                    let _ = tx
                        .blocking_send(Err(std::io::Error::other("Cannot decode this recording")));
                }
            });
            let chunks = stream::unfold(rx, |mut rx| async move {
                rx.recv().await.map(|value| (value, rx))
            });
            if let Some(token) = network {
                Body::from_stream(chunks.take_until(token.cancelled_owned()))
            } else {
                Body::from_stream(chunks)
            }
        };
        response.body(body).unwrap_or_else(|_| {
            failure(StatusCode::INTERNAL_SERVER_ERROR, "Invalid audio response")
        })
    }
}

fn invalid() -> AppError {
    AppError::new("audio", "This chapter cannot be processed for speech.")
}

struct Recording {
    params: AudioCodecParameters,
    packets: Vec<Packet>,
    offsets: Vec<u64>,
    size: u64,
    rate: u32,
    channels: usize,
}

impl Recording {
    fn index(bytes: Vec<u8>) -> Result<Self> {
        let src = MediaSourceStream::new(Box::new(Cursor::new(bytes)), Default::default());
        let mut hint = Hint::new();
        hint.with_extension("mp3");
        let mut reader = symphonia::default::get_probe()
            .probe(&hint, src, Default::default(), Default::default())
            .map_err(|_| invalid())?;
        let track = reader.default_track(TrackType::Audio).ok_or_else(invalid)?;
        let id = track.id;
        let params = track
            .codec_params
            .as_ref()
            .and_then(|p| p.audio())
            .cloned()
            .ok_or_else(invalid)?;
        let rate = params.sample_rate.ok_or_else(invalid)?;
        let channels = params.channels.as_ref().ok_or_else(invalid)?.count();
        if !(8000..=48000).contains(&rate) || !(1..=2).contains(&channels) {
            return Err(invalid());
        }
        let mut packets = Vec::new();
        let mut offsets = Vec::new();
        let mut size = HEADER;
        while let Some(packet) = reader.next_packet().map_err(|_| invalid())? {
            if packet.track_id != id {
                continue;
            }
            if packets.len() >= MAX_PACKETS || packet.data.len() < 4 {
                return Err(invalid());
            }
            offsets.push(size);
            // Decode untrimmed packets. A Layer III frame is two granules
            // for MPEG-1, one for MPEG-2/2.5. Ignore encoder padding metadata
            // here, including ID3/LAME files that report bogus end trimming.
            let frames = if packet.data[1] & 0x18 == 0x18 {
                1152
            } else {
                576
            };
            size += frames * 2 * channels as u64;
            packets.push(packet);
        }
        if packets.is_empty() || size > u32::MAX as u64 {
            return Err(invalid());
        }
        let rec = Self {
            params,
            packets,
            offsets,
            size,
            rate,
            channels,
        };
        // Reject invalid audio before sending even a partial WAV header.
        rec.render(HEADER, (size - HEADER).min(4096), |_| true)?;
        Ok(rec)
    }

    fn render(&self, start: u64, len: u64, mut send: impl FnMut(Vec<u8>) -> bool) -> Result<()> {
        let end = start + len;
        let mut block = Vec::with_capacity(CHUNK);
        if start < HEADER {
            let header = wav_header(self.rate, self.channels as u16, self.size as u32);
            block.extend_from_slice(&header[start as usize..end.min(HEADER) as usize]);
            if end <= HEADER {
                send(block);
                return Ok(());
            }
        }
        let mut decoder = symphonia::default::get_codecs()
            .make_audio_decoder(&self.params, &AudioDecoderOptions::default().gapless(false))
            .map_err(|_| invalid())?;
        let mut filters = vec![Voice::new(self.rate); self.channels];
        let mut samples = Vec::<f32>::new();
        // Pre-roll for the Layer III bit reservoir and the two IIR filters.
        let first = self
            .offsets
            .partition_point(|&n| n <= start)
            .saturating_sub(1);
        for i in first.saturating_sub(24)..self.packets.len() {
            let offset = self.offsets[i];
            if offset >= end {
                break;
            }
            let packet = &self.packets[i];
            let decoded = match decoder.decode(packet) {
                Ok(buf) => buf,
                Err(_) if i < first => continue,
                Err(_) => return Err(invalid()),
            };
            if decoded.spec().rate() != self.rate
                || decoded.spec().channels().count() != self.channels
                || decoded.samples_interleaved() as u64 * 2
                    != self.offsets.get(i + 1).copied().unwrap_or(self.size) - offset
            {
                return Err(invalid());
            }
            samples.resize(decoded.samples_interleaved(), 0.);
            decoded.copy_to_slice_interleaved(&mut samples);
            for (j, &value) in samples.iter().enumerate() {
                let sample = filters[j % self.channels].apply(value);
                let pos = offset + 2 * j as u64;
                let bytes = ((sample * 32768.) as i16).to_le_bytes();
                if (start..end).contains(&pos) {
                    block.push(bytes[0]);
                }
                if (start..end).contains(&(pos + 1)) {
                    block.push(bytes[1]);
                }
            }
            if block.len() >= CHUNK
                && !send(std::mem::replace(&mut block, Vec::with_capacity(CHUNK)))
            {
                return Ok(());
            }
        }
        if !block.is_empty() {
            send(block);
        }
        Ok(())
    }
}

fn wav_header(rate: u32, channels: u16, size: u32) -> [u8; 44] {
    let mut header = [0; 44];
    header[..4].copy_from_slice(b"RIFF");
    header[4..8].copy_from_slice(&(size - 8).to_le_bytes());
    header[8..16].copy_from_slice(b"WAVEfmt ");
    header[16..20].copy_from_slice(&16u32.to_le_bytes());
    header[20..22].copy_from_slice(&1u16.to_le_bytes());
    header[22..24].copy_from_slice(&channels.to_le_bytes());
    header[24..28].copy_from_slice(&rate.to_le_bytes());
    header[28..32].copy_from_slice(&(rate * channels as u32 * 2).to_le_bytes());
    header[32..34].copy_from_slice(&(channels * 2).to_le_bytes());
    header[34..36].copy_from_slice(&16u16.to_le_bytes());
    header[36..40].copy_from_slice(b"data");
    header[40..].copy_from_slice(&(size - 44).to_le_bytes());
    header
}

// W3C Audio EQ Cookbook, high-pass and peaking EQ, normalized by a0.
// Each channel owns its history so stereo narration stays separated.
#[derive(Clone)]
struct Section {
    b: [f64; 3],
    a: [f64; 2],
    z: [f64; 2],
}
impl Section {
    fn new(b: [f64; 3], a: [f64; 3]) -> Self {
        Self {
            b: b.map(|n| n / a[0]),
            a: [a[1] / a[0], a[2] / a[0]],
            z: [0.; 2],
        }
    }
    fn apply(&mut self, x: f64) -> f64 {
        let y = self.b[0] * x + self.z[0];
        self.z[0] = self.b[1] * x - self.a[0] * y + self.z[1];
        self.z[1] = self.b[2] * x - self.a[1] * y;
        y
    }
}
#[derive(Clone)]
struct Voice {
    bass: Section,
    presence: Section,
}
impl Voice {
    fn new(rate: u32) -> Self {
        let freq = |hz: f64| (std::f64::consts::TAU * hz / rate as f64).sin_cos();
        let (sin, cos) = freq(80.);
        let alpha = sin / (2. * 0.65);
        let b = (1. + cos) / 2.;
        let bass = Section::new([b, -2. * b, b], [1. + alpha, -2. * cos, 1. - alpha]);
        let (sin, cos) = freq(2700.);
        let gain = 10f64.powf(3. / 40.);
        let alpha = sin / (2. * 0.8);
        let presence = Section::new(
            [1. + alpha * gain, -2. * cos, 1. - alpha * gain],
            [1. + alpha / gain, -2. * cos, 1. - alpha / gain],
        );
        Self { bass, presence }
    }
    fn apply(&mut self, x: f32) -> f32 {
        self.presence.apply(self.bass.apply(f64::from(x))) as f32
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::to_bytes;

    fn level(hz: f32) -> f32 {
        let mut eq = Voice::new(22050);
        let mut energy = 0.0;
        for i in 0..22050 {
            let x = (std::f32::consts::TAU * i as f32 * hz / 22050.0).sin();
            energy += eq.apply(x).powi(2);
        }
        (energy / 11025.0).sqrt()
    }

    #[test]
    fn clarity_filters_rumble_and_boosts_speech() {
        assert!(level(20.) < 0.10);
        assert!((0.95..1.10).contains(&level(500.)));
        assert!((1.39..1.43).contains(&level(2700.)));
    }

    #[test]
    fn rejects_invalid_audio() {
        assert!(Recording::index(vec![0; 4096]).is_err());
    }

    #[test]
    fn mpeg2_mono_seeks_use_576_samples_per_frame() {
        // 64 kbps mono at 22.05 kHz, the format of the affected narration.
        let mut frame = vec![0; 208];
        frame[..4].copy_from_slice(&[0xff, 0xf3, 0x80, 0xc0]);
        let rec = Recording::index(frame.repeat(96)).unwrap();
        assert_eq!((rec.rate, rec.channels), (22050, 1));
        assert_eq!(rec.size, HEADER + 96 * 576 * 2);
        let mut len = 0;
        rec.render(HEADER + 22050 * 2, 22050 * 2, |block| {
            len += block.len();
            true
        })
        .unwrap();
        assert_eq!(len, 22050 * 2);
    }

    #[tokio::test]
    async fn speech_wav_lengths_and_unaligned_ranges_match() {
        // Valid MPEG-1 Layer III silence frames (128 kbps, 44.1 kHz, stereo).
        let mut frame = vec![0; 417];
        frame[..4].copy_from_slice(&[0xff, 0xfb, 0x90, 0x00]);
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("sample.mp3");
        tokio::fs::write(&path, frame.repeat(80)).await.unwrap();
        let http = HttpClient::for_tests();
        let cache = Cache::default();
        let track = Track::default();
        let get = |range, head| cache.serve(&http, &track, Some(path.clone()), range, head);
        let head = get(None, true).await;
        assert_eq!(head.status(), StatusCode::OK);
        let len = head.headers()[header::CONTENT_LENGTH]
            .to_str()
            .unwrap()
            .parse::<usize>()
            .unwrap();
        assert_eq!(len, 44 + 80 * 1152 * 4);
        assert!(to_bytes(head.into_body(), 1).await.unwrap().is_empty());
        let body = get(None, false).await;
        let all = to_bytes(body.into_body(), len).await.unwrap();
        assert_eq!(all.len(), len);
        assert_eq!(&all[..4], b"RIFF");
        assert_eq!(&all[8..12], b"WAVE");
        assert_eq!(
            u32::from_le_bytes(all[40..44].try_into().unwrap()) as usize,
            len - 44
        );
        for (start, end) in [
            (0, 1),
            (35, 50),
            (44, 109),
            (200001, 240192),
            (len - 5, len - 1),
        ] {
            let range = format!("bytes={start}-{end}");
            let partial = cache
                .serve(&http, &track, Some(path.clone()), Some(&range), false)
                .await;
            assert_eq!(partial.status(), StatusCode::PARTIAL_CONTENT);
            assert_eq!(
                partial.headers()[header::CONTENT_RANGE],
                format!("bytes {start}-{end}/{len}")
            );
            let part = to_bytes(partial.into_body(), len).await.unwrap();
            assert_eq!(part.as_ref(), &all[start..=end]);
        }
        assert_eq!(
            get(Some("bytes=800000-"), false).await.status(),
            StatusCode::RANGE_NOT_SATISFIABLE
        );
    }

    #[test]
    #[ignore = "point OPENSHELF_TEST_MP3 at a speech recording for the local decoder check"]
    fn speech_survives_a_seek_into_a_recording() {
        let recording = Recording::index(
            std::fs::read(std::env::var_os("OPENSHELF_TEST_MP3").unwrap()).unwrap(),
        )
        .unwrap();
        let bps = u64::from(recording.rate) * recording.channels as u64 * 2;
        // Decode through the final packet to catch mid-chapter and end padding
        // failures without retaining the expanded chapter in memory.
        let mut total = 0;
        recording
            .render(0, recording.size, |block| {
                total += block.len() as u64;
                true
            })
            .unwrap();
        assert_eq!(total, recording.size);
        for seconds in [0, 22, 43] {
            let mut data = Vec::new();
            recording
                .render(HEADER + bps * seconds, bps * 2, |block| {
                    data.extend(block);
                    true
                })
                .unwrap();
            assert_eq!(data.len() as u64, bps * 2);
            let peak = data
                .chunks_exact(2)
                .map(|s| i16::from_le_bytes([s[0], s[1]]).unsigned_abs())
                .max()
                .unwrap();
            assert!(peak > 100);
        }
    }
}
