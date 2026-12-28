// Listens to the sound of one music app, and to no other program, to get three loudness numbers: low, mid and high. The sound only
// passes through memory, is never saved or sent anywhere, and this runs only while a visual is on screen.
use std::f32::consts::{FRAC_1_SQRT_2, PI};
use std::mem::{size_of, ManuallyDrop};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering::Relaxed};
use std::sync::{mpsc, Arc};
use std::thread::JoinHandle;
use windows::core::{implement, Error, IUnknown, Interface, Ref, Result, HRESULT};
use windows::Win32::Foundation::{CloseHandle, E_FAIL, HANDLE, WAIT_OBJECT_0};
use windows::Win32::Media::Audio::*;
use windows::Win32::System::Com::StructuredStorage::PROPVARIANT;
use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, BLOB, COINIT_MULTITHREADED};
use windows::Win32::System::Threading::{CreateEventW, SetEvent, WaitForSingleObject};
use windows::Win32::System::Variant::VT_BLOB;

const RATE: u32 = 48_000;
const HOP: usize = RATE as usize / 60; // the numbers are new 60 times a second
const FLOAT: u16 = 3; // WAVE_FORMAT_IEEE_FLOAT

#[derive(Default)]
struct Shared { levels: [AtomicU32; 3], stop: AtomicBool }

pub struct BandCapture { pub pid: u32, shared: Arc<Shared>, thread: Option<JoinHandle<()>> }

impl BandCapture {
    /// Hears everything this process and its children play, until it is dropped.
    pub fn start(pid: u32) -> Result<Self> {
        let (shared, (tx, rx)) = (Arc::new(Shared::default()), mpsc::channel());
        let s = shared.clone();
        let thread = std::thread::spawn(move || unsafe {
            let com = CoInitializeEx(None, COINIT_MULTITHREADED).is_ok();
            if let Err(e) = listen(pid, &s, &tx) { let _ = tx.send(Err(e)); }
            if com { CoUninitialize() }
        });
        rx.recv().unwrap_or(Err(E_FAIL.into()))?;
        Ok(Self { pid, shared, thread: Some(thread) })
    }

    /// Low, mid and high as smoothed RMS. None when Windows ended it.
    pub fn levels(&self) -> Option<[f32; 3]> {
        if self.thread.as_ref().is_none_or(|t| t.is_finished()) { return None }
        Some(std::array::from_fn(|i| f32::from_bits(self.shared.levels[i].load(Relaxed))))
    }
}

impl Drop for BandCapture {
    fn drop(&mut self) {
        self.shared.stop.store(true, Relaxed);
        if let Some(t) = self.thread.take() { let _ = t.join(); }
    }
}

struct Event(HANDLE);
impl Event { fn new() -> Result<Self> { Ok(Self(unsafe { CreateEventW(None, false, false, None)? })) } }
impl Drop for Event { fn drop(&mut self) { unsafe { let _ = CloseHandle(self.0); } } }

#[implement(IActivateAudioInterfaceCompletionHandler)]
struct Done(Arc<Event>);
impl IActivateAudioInterfaceCompletionHandler_Impl for Done_Impl {
    fn ActivateCompleted(&self, _: Ref<IActivateAudioInterfaceAsyncOperation>) -> Result<()> { unsafe { SetEvent(self.0 .0) } }
}

unsafe fn open(pid: u32) -> Result<IAudioClient> {
    let mut ask = Box::new(AUDIOCLIENT_ACTIVATION_PARAMS {
        ActivationType: AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK,
        Anonymous: AUDIOCLIENT_ACTIVATION_PARAMS_0 {
            ProcessLoopbackParams: AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS { TargetProcessId: pid, ProcessLoopbackMode: PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE },
        },
    });
    // dropping a PROPVARIANT frees what it points to, and this one points to `ask`
    let mut given = ManuallyDrop::new(PROPVARIANT::default());
    let inner = &mut *given.Anonymous.Anonymous;
    inner.vt = VT_BLOB;
    inner.Anonymous.blob = BLOB { cbSize: size_of::<AUDIOCLIENT_ACTIVATION_PARAMS>() as u32, pBlobData: &mut *ask as *mut _ as *mut u8 };

    let done = Arc::new(Event::new()?);
    let handler: IActivateAudioInterfaceCompletionHandler = Done(done.clone()).into();
    let asked = ActivateAudioInterfaceAsync(VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK, &IAudioClient::IID, Some(&*given), &handler)?;
    if WaitForSingleObject(done.0, 2000) != WAIT_OBJECT_0 { std::mem::forget(ask); return Err(E_FAIL.into()) } // Windows may still read it
    let (mut how, mut got) = (HRESULT(0), None::<IUnknown>);
    asked.GetActivateResult(&mut how, &mut got)?;
    how.ok()?;
    got.ok_or(Error::from(E_FAIL))?.cast()
}

unsafe fn listen(pid: u32, s: &Shared, ready: &mpsc::Sender<Result<()>>) -> Result<()> {
    let client = open(pid)?;
    // there is no format to ask for here. Windows turns the sound into the one it is given
    let format = WAVEFORMATEX { wFormatTag: FLOAT, nChannels: 2, nSamplesPerSec: RATE, nAvgBytesPerSec: RATE * 8, nBlockAlign: 8, wBitsPerSample: 32, cbSize: 0 };
    let how = AUDCLNT_STREAMFLAGS_LOOPBACK | AUDCLNT_STREAMFLAGS_EVENTCALLBACK | AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM | AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY;
    client.Initialize(AUDCLNT_SHAREMODE_SHARED, how, 200_000, 0, &format, None)?; // 20 ms
    let more = Event::new()?;
    client.SetEventHandle(more.0)?;
    let sound: IAudioCaptureClient = client.GetService()?;
    client.Start()?;
    let _ = ready.send(Ok(()));
    let mut ear = Ear::new();
    while !s.stop.load(Relaxed) {
        // nothing comes while nothing plays, and then the numbers fall
        if WaitForSingleObject(more.0, 50) != WAIT_OBJECT_0 { ear.quiet(HOP * 3, s); continue }
        while sound.GetNextPacketSize()? > 0 {
            let (mut data, mut frames, mut flags) = (std::ptr::null_mut(), 0, 0);
            sound.GetBuffer(&mut data, &mut frames, &mut flags, None, None)?;
            if flags & AUDCLNT_BUFFERFLAGS_SILENT.0 as u32 != 0 || data.is_null() { ear.quiet(frames as usize, s) }
            else { ear.hear(std::slice::from_raw_parts(data as *const f32, frames as usize * 2), s) }
            sound.ReleaseBuffer(frames)?;
        }
    }
    client.Stop()
}

/// A second-order Butterworth filter that keeps what is above, or below, one pitch.
struct Filter { b0: f32, b1: f32, a1: f32, a2: f32, z1: f32, z2: f32 }
impl Filter {
    fn new(hz: f32, above: bool) -> Self {
        let (sin, cos) = (2.0 * PI * hz / RATE as f32).sin_cos();
        let alpha = sin * FRAC_1_SQRT_2;
        let a0 = 1.0 + alpha;
        let b1 = if above { -(1.0 + cos) } else { 1.0 - cos };
        Self { b0: b1.abs() / 2.0 / a0, b1: b1 / a0, a1: -2.0 * cos / a0, a2: (1.0 - alpha) / a0, z1: 0.0, z2: 0.0 }
    }
    fn run(&mut self, x: f32) -> f32 {
        let y = self.b0 * x + self.z1;
        self.z1 = self.b1 * x - self.a1 * y + self.z2;
        self.z2 = self.b0 * x - self.a2 * y;
        y
    }
}

struct Band { above: Filter, below: Filter, sum: f32, level: f32 }
struct Ear { bands: [Band; 3], n: usize, up: f32, down: f32 }
impl Ear {
    fn new() -> Self {
        let ease = |seconds: f32| 1.0 - (-(HOP as f32) / RATE as f32 / seconds).exp();
        let bands = [(30.0, 150.0), (150.0, 2000.0), (2000.0, 10000.0)].map(|(lo, hi)| Band { above: Filter::new(lo, true), below: Filter::new(hi, false), sum: 0.0, level: 0.0 });
        Self { bands, n: 0, up: ease(0.015), down: ease(0.18) }
    }
    fn hear(&mut self, stereo: &[f32], s: &Shared) { for f in stereo.chunks_exact(2) { self.take((f[0] + f[1]) * 0.5, s) } }
    fn quiet(&mut self, frames: usize, s: &Shared) { for _ in 0..frames { self.take(0.0, s) } }
    fn take(&mut self, x: f32, s: &Shared) {
        let x = if x.is_finite() { x } else { 0.0 };
        for b in &mut self.bands { let y = b.below.run(b.above.run(x)); b.sum += y * y }
        self.n += 1;
        if self.n < HOP { return }
        self.n = 0;
        for (b, out) in self.bands.iter_mut().zip(&s.levels) {
            let rms = (b.sum / HOP as f32).sqrt();
            b.sum = 0.0;
            b.level += (rms - b.level) * if rms > b.level { self.up } else { self.down };
            if b.level < 1e-6 { b.level = 0.0 }
            out.store(b.level.to_bits(), Relaxed);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn tone(hz: f32) -> [f32; 3] {
        let (mut ear, s) = (Ear::new(), Shared::default());
        let sound: Vec<f32> = (0..RATE).flat_map(|i| [(2.0 * PI * hz * i as f32 / RATE as f32).sin() * 0.5; 2]).collect();
        ear.hear(&sound, &s);
        let got = std::array::from_fn(|i| f32::from_bits(s.levels[i].load(Relaxed)));
        ear.quiet(RATE as usize * 4, &s);
        assert!(s.levels.iter().all(|l| f32::from_bits(l.load(Relaxed)) == 0.0), "falls to nothing");
        got
    }
    #[test] fn each_pitch_has_its_band() {
        for (i, hz) in [(0, 70.0), (1, 600.0), (2, 5000.0)] {
            let got = tone(hz);
            assert!((got[i] - 0.354).abs() < 0.05, "{hz} {got:?}");
            assert!((0..3).all(|j| j == i || got[j] < got[i] * 0.3), "{hz} {got:?}");
        }
    }
}
