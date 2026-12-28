// What Windows itself calls an app, its icon, and how to open it: the same things the Start menu shows.
use crate::apps::{self, music, plain_name, MUSIC};
use std::collections::HashMap;
use std::sync::Mutex;
use windows::core::{Result, HSTRING};
use windows::Win32::Foundation::SIZE;
use windows::Win32::Graphics::Gdi::{DeleteObject, GetDC, GetDIBits, ReleaseDC, BITMAPINFO, BITMAPINFOHEADER, DIB_RGB_COLORS};
use windows::Win32::System::Com::CoTaskMemFree;
use windows::Win32::UI::Shell::{IShellItem, IShellItemImageFactory, SHCreateItemFromParsingName, SIGDN_NORMALDISPLAY, SIIGBF_ICONONLY};

/// Icons are drawn at up to 32 pixels, on screens with up to two of theirs for one of those.
pub const ICON: usize = 64;

fn place(id: &str) -> HSTRING { format!("shell:AppsFolder\\{id}").into() }

/// Whether the Start menu has an app with this id.
pub fn knows(id: &str) -> bool { !id.is_empty() && unsafe { SHCreateItemFromParsingName::<_, _, IShellItem>(&place(id), None) }.is_ok() }

pub fn open(id: &str) { let _ = std::process::Command::new("explorer.exe").arg(place(id).to_string()).spawn(); }

/// Asked once for each app, because looking it up can take a while.
pub fn name(id: &str) -> String {
    static KEPT: Mutex<Option<HashMap<String, String>>> = Mutex::new(None);
    if let Some(i) = music(id) { return MUSIC[i].name.into() }
    let mut kept = KEPT.lock().unwrap();
    kept.get_or_insert_default().entry(id.into()).or_insert_with(|| start_name(id).ok().filter(|n| !n.trim().is_empty()).unwrap_or_else(|| plain_name(id))).clone()
}
/// Whether what it plays is a song. See apps.rs.
pub fn for_music(id: &str) -> bool { music(id).is_some() || apps::for_music(id, &name(id)) }
fn start_name(id: &str) -> Result<String> {
    unsafe {
        let item: IShellItem = SHCreateItemFromParsingName(&place(id), None)?;
        let text = item.GetDisplayName(SIGDN_NORMALDISPLAY)?;
        let name = text.to_string().unwrap_or_default();
        CoTaskMemFree(Some(text.0 as _));
        Ok(name)
    }
}

/// Its icon as rows of blue, green, red and alpha, from the top. For a program the Start menu doesn't have, `file` is where it is.
pub fn icon(id: &str, file: Option<String>) -> Option<Vec<u8>> { picture(&place(id)).or_else(|_| picture(&file.unwrap_or_default().into())).ok() }
fn picture(what: &HSTRING) -> Result<Vec<u8>> {
    unsafe {
        let item: IShellItemImageFactory = SHCreateItemFromParsingName(what, None)?;
        let bitmap = item.GetImage(SIZE { cx: ICON as i32, cy: ICON as i32 }, SIIGBF_ICONONLY)?;
        let mut out = vec![0u8; ICON * ICON * 4];
        let head = BITMAPINFOHEADER { biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32, biWidth: ICON as i32, biHeight: -(ICON as i32), biPlanes: 1, biBitCount: 32, ..Default::default() };
        let mut info = BITMAPINFO { bmiHeader: head, ..Default::default() };
        let screen = GetDC(None);
        let rows = GetDIBits(screen, bitmap, 0, ICON as u32, Some(out.as_mut_ptr() as _), &mut info, DIB_RGB_COLORS);
        ReleaseDC(None, screen);
        let _ = DeleteObject(bitmap.into());
        if rows as usize == ICON { Ok(out) } else { Err(windows::core::Error::from_thread()) }
    }
}
