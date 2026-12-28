// The programs that are running, by the name of their file.
use windows::core::PWSTR;
use windows::Win32::Foundation::CloseHandle;
use windows::Win32::System::Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS};
use windows::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION};

/// The number of each program this is true for, and of the one that started it.
fn running(mut want: impl FnMut(&str) -> bool) -> Vec<(u32, u32)> {
    let mut found = vec![];
    unsafe {
        let Ok(h) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else { return found };
        let mut e = PROCESSENTRY32W { dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
        let mut more = Process32FirstW(h, &mut e).is_ok();
        while more {
            let end = e.szExeFile.iter().position(|c| *c == 0).unwrap_or(e.szExeFile.len());
            let n = String::from_utf16_lossy(&e.szExeFile[..end]).to_lowercase();
            if want(&n) { found.push((e.th32ProcessID, e.th32ParentProcessID)) }
            more = Process32NextW(h, &mut e).is_ok();
        }
        let _ = CloseHandle(h);
    }
    found
}
pub fn pids(want: impl Fn(&str) -> bool) -> Vec<u32> { running(want).into_iter().map(|p| p.0).collect() }

/// Which of these are running. One look at everything takes 25 ms, so it is one look for all of them.
pub fn which(names: &[&str]) -> Vec<bool> {
    let mut found = vec![false; names.len()];
    running(|n| { if let Some(i) = names.iter().position(|m| *m == n) { found[i] = true } false });
    found
}

/// An app can be many programs of the same name, started by the first. Listening to that one is listening to all of them.
pub fn roots(name: &str) -> Vec<u32> {
    let all = running(|n| n == name);
    all.iter().filter(|p| !all.iter().any(|q| q.0 == p.1)).map(|p| p.0).collect()
}

/// Where a program is on the disk.
pub fn file(pid: u32) -> Option<String> {
    unsafe {
        let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let (mut path, mut len) = ([0u16; 1024], 1024);
        let done = QueryFullProcessImageNameW(h, PROCESS_NAME_WIN32, PWSTR(path.as_mut_ptr()), &mut len);
        let _ = CloseHandle(h);
        done.ok()?;
        Some(String::from_utf16_lossy(&path[..len as usize]))
    }
}

#[cfg(test)]
mod tests {
    #[test] fn one_look_finds_what_is_running() {
        let me = std::env::current_exe().unwrap().file_name().unwrap().to_string_lossy().to_lowercase();
        assert_eq!(super::which(&["not a program.exe", &me]), [false, true]);
    }
}
