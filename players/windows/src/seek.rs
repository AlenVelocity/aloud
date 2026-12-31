// Moving to another place in the song. Windows has a call for this, and other players do as it says. But Apple Music says it can't be used
// (IsPlaybackPositionEnabled is false), answers "done" to it anyway, and stays where it is. Its own position
// slider does work, also while its window is minimised, so that one is set through UI Automation.
// The slider only knows whole seconds and drops the rest, so in Apple Music the place is always a whole second.
// This runs on its own thread, because a player may be slow to answer.
use crate::{is_apple_exe, now, pids, session_song, status, Status, Woke};
use std::sync::mpsc::{Receiver, Sender};
use std::time::Duration;
use windows::core::{Interface, Result, BOOL, BSTR};
use windows::Media::Control::GlobalSystemMediaTransportControlsSession as Session;
use windows::Win32::Foundation::{HWND, LPARAM};
use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED};
use windows::Win32::System::Variant::VARIANT;
use windows::Win32::UI::Accessibility::*;
use windows::Win32::UI::WindowsAndMessaging::{EnumWindows, GetWindowThreadProcessId, IsWindowVisible};

pub struct Job { pub turn: u64, pub apple: bool, pub at: f64, pub name: Option<String>, pub dur: Option<f64>, pub session: Session }

pub fn work(jobs: Receiver<Job>, tell: Sender<Woke>) {
    unsafe { let _ = CoInitializeEx(None, COINIT_MULTITHREADED); }
    // Apple Music is left alone until somebody seeks. Without a song there is no slider to find
    let (mut ui, mut kept) = (None, None);
    while let Ok(mut job) = jobs.recv() {
        // only the last of several matters. the ones before it have been answered already
        while let Ok(j) = jobs.try_recv() { job = j }
        if !job.apple {
            if tell.send(Woke::Sought { turn: job.turn, at: job.at, when: ask(&job) }).is_err() { return }
            continue
        }
        if let Some(dur) = same(&job) { job.at = if job.at.round() < dur { job.at.round() } else { job.at.floor() } }
        if ui.is_none() { ui = start().ok() }
        let done = ui.as_ref().and_then(|u| slide(u, &mut kept, &job)).or_else(|| ask(&job));
        if tell.send(Woke::Sought { turn: job.turn, at: job.at, when: done }).is_err() { return }
    }
}

fn start() -> Result<IUIAutomation> {
    unsafe {
        let u: IUIAutomation = CoCreateInstance(&CUIAutomation8, None, CLSCTX_INPROC_SERVER)?;
        // an Apple Music that hangs must not hang this. And setting the slider would also give Apple Music the keyboard, which
        // brings the taskbar over an Aloud in full screen, unless it is told not to
        if let Ok(u) = u.cast::<IUIAutomation2>() { let _ = u.SetConnectionTimeout(1500); let _ = u.SetTransactionTimeout(1500); let _ = u.SetAutoSetFocus(false); }
        Ok(u)
    }
}

/// Still the song that was meant, and one that can be moved in. Gives its length.
fn same(job: &Job) -> Option<f64> {
    let (name, dur) = session_song(&job.session).ok()?;
    if !matches!(status(&job.session), Some(Status::Playing | Status::Paused)) || dur <= 0.0 { return None }
    if job.name.as_ref().is_some_and(|n| *n != name) || job.dur.is_some_and(|d| (d - dur).abs() > 1.5) { return None }
    (job.at >= 0.0 && job.at < dur).then_some(dur)
}

/// The slider that says where the song is, by its name, in Apple Music's own window. Never go into a list there: it puts all its
/// rows together again for every row that is looked at, and with a long one Apple Music froze. The bar with the slider comes before
/// the page and its lists, so the first list ends the search. Whether the slider fits the song is checked before it is set.
fn slider(u: &IUIAutomation) -> Option<IUIAutomationRangeValuePattern> {
    unsafe {
        let id = u.CreatePropertyCondition(UIA_AutomationIdPropertyId, &VARIANT::from(BSTR::from("LCDScrubber"))).ok()?;
        let kind = u.CreatePropertyCondition(UIA_ControlTypePropertyId, &VARIANT::from(UIA_SliderControlTypeId.0)).ok()?;
        let both = u.CreateAndCondition(&id, &kind).ok()?;
        let list = u.CreatePropertyCondition(UIA_ControlTypePropertyId, &VARIANT::from(UIA_ListControlTypeId.0)).ok()?;
        let either = u.CreateOrCondition(&both, &list).ok()?;
        for w in open_windows(&pids(is_apple_exe)) {
            let Ok(e) = u.ElementFromHandle(w).and_then(|w| w.FindFirst(TreeScope_Descendants, &either)) else { continue };
            if e.CurrentControlType().ok()? != UIA_SliderControlTypeId { continue }
            if !e.CurrentIsEnabled().ok()?.as_bool() { return None }
            return e.GetCurrentPatternAs(UIA_RangeValuePatternId).ok()
        }
        None
    }
}

/// The windows of these programs, minimised ones too. UI Automation can look for them as well, but it asks every window on the
/// desktop whose it is, and that was slow.
fn open_windows(pids: &[u32]) -> Vec<HWND> {
    unsafe extern "system" fn each(w: HWND, all: LPARAM) -> BOOL {
        unsafe { (*(all.0 as *mut Vec<HWND>)).push(w) }
        true.into()
    }
    let mut all: Vec<HWND> = vec![];
    unsafe {
        let _ = EnumWindows(Some(each), LPARAM(&raw mut all as isize));
        all.retain(|w| { let mut pid = 0; GetWindowThreadProcessId(*w, Some(&mut pid)); pids.contains(&pid) && IsWindowVisible(*w).as_bool() });
    }
    all
}

/// Gives back the moment it was set, once Apple Music is seen to be there.
fn slide(u: &IUIAutomation, kept: &mut Option<IUIAutomationRangeValuePattern>, job: &Job) -> Option<f64> {
    unsafe {
        same(job)?;
        // the first time, or Apple Music may have been closed and opened since
        if !kept.as_ref().is_some_and(|s| s.CurrentMaximum().is_ok_and(|m| m > 0.0)) { *kept = slider(u) }
        let s = kept.as_ref()?;
        let (from, to) = (s.CurrentMinimum().ok()?, s.CurrentMaximum().ok()?);
        // finding it takes a moment. look again right before touching it
        let dur = same(job)?;
        if s.CurrentIsReadOnly().ok()?.as_bool() || from != 0.0 || (to - dur).abs() > 1.5 || job.at > to { return None }
        s.SetValue(job.at).ok()?;
        let set = now();
        arrived(job, set, || s.CurrentValue().ok())
    }
}

/// The way Windows means it to be done. Apple Music is asked too, for the day it allows it.
fn ask(job: &Job) -> Option<f64> {
    same(job)?;
    if !job.session.GetPlaybackInfo().ok()?.Controls().ok()?.IsPlaybackPositionEnabled().ok()? { return None }
    if !job.session.TryChangePlaybackPositionAsync((job.at * 1e7) as i64).ok()?.join().ok()? { return None }
    arrived(job, now(), || Some(job.session.GetTimelineProperties().ok()?.Position().ok()?.Duration as f64 / 1e7))
}

// for a tenth of a second after it is set, the old place shows once more. so it has to stay
fn arrived(job: &Job, set: f64, read: impl Fn() -> Option<f64>) -> Option<f64> {
    let mut stayed = 0;
    // Apple Music's slider moves at once. another player may have to load that part before it says anything
    while now() - set < if job.apple { 1.5 } else { 3.0 } {
        std::thread::sleep(Duration::from_millis(50));
        let (v, gone) = (read()?, now() - set);
        stayed = if v > job.at - 1.1 && v < job.at + gone + 1.1 { stayed + 1 } else { 0 };
        if stayed >= 4 && gone > 0.25 { return same(job).map(|_| set) }
    }
    None
}
