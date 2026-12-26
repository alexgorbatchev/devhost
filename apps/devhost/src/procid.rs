use std::io;
#[cfg(target_os = "linux")]
use std::{fs, sync::OnceLock};

#[cfg(target_os = "linux")]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct LinuxStat {
    pub state: u8,
    pub parent_pid: i32,
    pub start_ticks: u64,
}

#[cfg(target_os = "linux")]
pub fn start_identity(pid: i32) -> io::Result<String> {
    if pid <= 0 {
        return Err(io::Error::new(
            io::ErrorKind::NotFound,
            format!("invalid pid {pid}"),
        ));
    }
    linux_stat_identity(&read_linux_stat(pid)?)
}

#[cfg(target_os = "linux")]
pub(crate) fn linux_stat_identity(stat: &LinuxStat) -> io::Result<String> {
    Ok(format!("{}:{}", boot_id()?, stat.start_ticks))
}

#[cfg(target_os = "macos")]
pub fn start_identity(pid: i32) -> io::Result<String> {
    let info = read_macos_info(pid)?;
    Ok(macos_info_identity(&info))
}

#[cfg(target_os = "macos")]
pub(crate) struct MacosInfo {
    pub parent_pid: i32,
    start_seconds: libc::time_t,
    start_microseconds: libc::suseconds_t,
    is_zombie: bool,
}

/// The parts of the kernel's 64-bit `struct kinfo_proc` (`sys/sysctl.h`) that
/// devhost reads. The `libc` crate does not define it for macOS.
#[cfg(target_os = "macos")]
#[repr(C)]
struct KinfoProc {
    start_time: libc::timeval,
    _before_status: [u8; 20],
    status: u8,
    _before_parent_pid: [u8; 523],
    parent_pid: i32,
    _rest: [u8; 84],
}

#[cfg(target_os = "macos")]
const _: () = {
    assert!(std::mem::offset_of!(KinfoProc, status) == 36);
    assert!(std::mem::offset_of!(KinfoProc, parent_pid) == 560);
    assert!(std::mem::size_of::<KinfoProc>() == 648);
};

#[cfg(target_os = "macos")]
pub(crate) fn macos_info_identity(info: &MacosInfo) -> String {
    format!("{}.{:06}", info.start_seconds, info.start_microseconds)
}

#[cfg(target_os = "macos")]
pub(crate) fn macos_parent_pid(pid: i32) -> io::Result<i32> {
    let mut info = std::mem::MaybeUninit::<libc::proc_bsdshortinfo>::uninit();
    let size = std::mem::size_of::<libc::proc_bsdshortinfo>();
    // Short BSD info exposes the parent PID even for a root-owned SSH ancestor.
    // SAFETY: the buffer has the size and alignment required by PROC_PIDT_SHORTBSDINFO.
    let read = unsafe {
        libc::proc_pidinfo(
            pid,
            libc::PROC_PIDT_SHORTBSDINFO,
            0,
            info.as_mut_ptr().cast(),
            size as i32,
        )
    };
    if read != size as i32 {
        let error = if read > 0 {
            io::Error::new(io::ErrorKind::InvalidData, "incomplete process information")
        } else {
            io::Error::last_os_error()
        };
        return Err(error);
    }
    // SAFETY: a full successful read initialized the complete buffer.
    Ok(unsafe { info.assume_init() }.pbsi_ppid as i32)
}

/// Reads a process record through `sysctl`, as `ps` does. `proc_pidinfo`
/// refuses the start time of another user's process.
#[cfg(target_os = "macos")]
pub(crate) fn read_macos_info(pid: i32) -> io::Result<MacosInfo> {
    if pid <= 0 {
        return Err(io::Error::new(
            io::ErrorKind::NotFound,
            "invalid process ID",
        ));
    }
    let mut name = [libc::CTL_KERN, libc::KERN_PROC, libc::KERN_PROC_PID, pid];
    let mut info = std::mem::MaybeUninit::<KinfoProc>::zeroed();
    let mut size = std::mem::size_of::<KinfoProc>();
    // SAFETY: `name` holds four entries, and `size` is the length of the writable `info` buffer.
    let result = unsafe {
        libc::sysctl(
            name.as_mut_ptr(),
            name.len() as libc::c_uint,
            info.as_mut_ptr().cast(),
            &mut size,
            std::ptr::null_mut(),
            0,
        )
    };
    if result != 0 {
        return Err(io::Error::last_os_error());
    }
    if size == 0 {
        return Err(io::Error::new(io::ErrorKind::NotFound, "no such process"));
    }
    if size != std::mem::size_of::<KinfoProc>() {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "incomplete process information",
        ));
    }
    // SAFETY: a full successful read initialized the complete buffer, and every field accepts any bits.
    let info = unsafe { info.assume_init() };
    Ok(MacosInfo {
        parent_pid: info.parent_pid,
        start_seconds: info.start_time.tv_sec,
        start_microseconds: info.start_time.tv_usec,
        is_zombie: info.status as u32 == libc::SZOMB,
    })
}

#[cfg(not(any(target_os = "linux", target_os = "macos")))]
pub fn start_identity(_pid: i32) -> io::Result<String> {
    Err(io::Error::new(
        io::ErrorKind::Unsupported,
        "process start identity is not implemented for this platform",
    ))
}

#[cfg(target_os = "linux")]
fn boot_id() -> io::Result<&'static str> {
    static BOOT_ID: OnceLock<Option<String>> = OnceLock::new();
    BOOT_ID
        .get_or_init(|| {
            fs::read_to_string("/proc/sys/kernel/random/boot_id")
                .ok()
                .map(|text| text.trim().to_owned())
        })
        .as_deref()
        .ok_or_else(|| io::Error::other("read /proc/sys/kernel/random/boot_id"))
}

#[cfg(target_os = "linux")]
pub(crate) fn read_linux_stat(pid: i32) -> io::Result<LinuxStat> {
    let path = format!("/proc/{pid}/stat");
    let bytes = fs::read(&path)?;
    parse_linux_stat_bytes(&path, &bytes)
}

#[cfg(target_os = "linux")]
fn parse_linux_stat_bytes(path: &str, bytes: &[u8]) -> io::Result<LinuxStat> {
    // The kernel truncates comm by bytes, including in the middle of UTF-8.
    // Only the fields after the final ')' are ASCII numeric process data.
    let rest = bytes
        .iter()
        .rposition(|byte| *byte == b')')
        .and_then(|close| bytes.get(close + 2..))
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidData, format!("parse {path}")))?;
    let rest = std::str::from_utf8(rest)
        .map_err(|error| io::Error::new(io::ErrorKind::InvalidData, error))?;
    let fields: Vec<&str> = rest.split_whitespace().collect();
    if fields.len() <= 19 {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            format!("parse {path}: too few fields"),
        ));
    }
    let state = fields[0].as_bytes().first().copied().unwrap_or(b'?');
    let parent_pid = fields[1]
        .parse::<i32>()
        .map_err(|error| io::Error::new(io::ErrorKind::InvalidData, error))?;
    let start_ticks = fields[19]
        .parse::<u64>()
        .map_err(|error| io::Error::new(io::ErrorKind::InvalidData, error))?;
    Ok(LinuxStat {
        state,
        parent_pid,
        start_ticks,
    })
}

#[cfg(target_os = "linux")]
pub fn is_process_alive(pid: i32) -> bool {
    if pid <= 0 {
        return false;
    }
    match read_linux_stat(pid) {
        Ok(stat) => stat.state != b'Z' && stat.state != b'X' && stat.state != b'x',
        Err(error) if error.kind() == io::ErrorKind::NotFound => false,
        Err(_) => true,
    }
}

#[cfg(target_os = "macos")]
pub fn is_process_alive(pid: i32) -> bool {
    if pid <= 0 {
        return false;
    }
    // SAFETY: signal zero probes existence without delivering a signal.
    if unsafe { libc::kill(pid, 0) } != 0
        && io::Error::last_os_error().raw_os_error() != Some(libc::EPERM)
    {
        return false;
    }
    match read_macos_info(pid) {
        Ok(info) => !info.is_zombie,
        Err(error) if error.kind() == io::ErrorKind::NotFound => false,
        // Preserve a successful existence probe when inspection is restricted.
        Err(_) => true,
    }
}

#[cfg(not(any(target_os = "linux", target_os = "macos")))]
pub fn is_process_alive(pid: i32) -> bool {
    pid > 0 && pid == std::process::id() as i32
}

pub fn is_record_owner_alive(pid: i32, recorded_identity: &str) -> bool {
    if !is_process_alive(pid) {
        return false;
    }
    if recorded_identity.is_empty() {
        return true;
    }
    match start_identity(pid) {
        Ok(current) => current == recorded_identity,
        Err(error) if error.kind() == io::ErrorKind::NotFound => false,
        Err(_) => true,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(target_os = "linux")]
    fn parse_linux_stat(path: &str, text: &str) -> io::Result<LinuxStat> {
        parse_linux_stat_bytes(path, text.as_bytes())
    }

    #[test]
    #[cfg(target_os = "linux")]
    fn kernel_name_bytes_do_not_hide_process_identity() {
        let mut bytes = b"123 (partial-".to_vec();
        bytes.push(0xe2);
        bytes.extend_from_slice(b") S 7 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 42");
        let stat = parse_linux_stat_bytes("fixture", &bytes).unwrap();
        assert_eq!(stat.parent_pid, 7);
        assert_eq!(stat.start_ticks, 42);
    }

    #[test]
    fn child_identity_survives_inspection_and_exited_children_are_not_live() {
        struct Child(std::process::Child);
        impl Drop for Child {
            fn drop(&mut self) {
                let _ = self.0.kill();
                let _ = self.0.wait();
            }
        }
        let mut child = Child(
            std::process::Command::new("sleep")
                .arg("300")
                .spawn()
                .unwrap(),
        );
        let pid = child.0.id() as i32;
        let identity = start_identity(pid).unwrap();
        assert!(is_record_owner_alive(pid, &identity));
        child.0.kill().unwrap();
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(3);
        while is_process_alive(pid) {
            assert!(
                std::time::Instant::now() < deadline,
                "exited child still reported live"
            );
            std::thread::sleep(std::time::Duration::from_millis(5));
        }
        assert!(!is_record_owner_alive(pid, &identity));
    }

    /// Records written with `proc_pidinfo` start times must keep matching.
    #[test]
    #[cfg(target_os = "macos")]
    fn sysctl_reads_other_users_processes_and_the_recorded_start_times() {
        let pid = std::process::id() as i32;
        let mut recorded = std::mem::MaybeUninit::<libc::proc_bsdinfo>::uninit();
        let size = std::mem::size_of::<libc::proc_bsdinfo>() as i32;
        // SAFETY: the buffer has the size and alignment required by PROC_PIDTBSDINFO.
        let read = unsafe {
            libc::proc_pidinfo(
                pid,
                libc::PROC_PIDTBSDINFO,
                0,
                recorded.as_mut_ptr().cast(),
                size,
            )
        };
        assert_eq!(read, size);
        // SAFETY: a full successful read initialized the complete buffer.
        let recorded = unsafe { recorded.assume_init() };
        assert_eq!(
            start_identity(pid).unwrap(),
            format!(
                "{}.{:06}",
                recorded.pbi_start_tvsec, recorded.pbi_start_tvusec
            )
        );
        assert_eq!(
            read_macos_info(pid).unwrap().parent_pid,
            recorded.pbi_ppid as i32
        );
        // launchd runs as root.
        assert_eq!(read_macos_info(1).unwrap().parent_pid, 0);
        assert!(is_record_owner_alive(1, &start_identity(1).unwrap()));
    }

    #[test]
    fn current_process_is_alive_and_has_stable_identity() {
        let pid = std::process::id() as i32;
        assert!(is_process_alive(pid));
        assert!(!is_process_alive(0));
        assert!(!is_process_alive(i32::MAX));
        assert!(is_record_owner_alive(pid, ""));
        assert!(!is_record_owner_alive(i32::MAX, ""));

        #[cfg(any(target_os = "linux", target_os = "macos"))]
        {
            let identity = start_identity(pid).unwrap();
            assert_eq!(start_identity(pid).unwrap(), identity);
            assert!(start_identity(0).is_err());
            assert!(is_record_owner_alive(pid, &identity));
            assert!(!is_record_owner_alive(pid, "wrong-process"));
            assert!(!is_record_owner_alive(i32::MAX, &identity));
        }

        #[cfg(target_os = "linux")]
        {
            assert!(start_identity(0).is_err());
            let identity = start_identity(pid).unwrap();
            assert!(is_record_owner_alive(pid, &identity));
            assert!(!is_record_owner_alive(pid, "wrong-boot:0"));
            assert!(!is_record_owner_alive(i32::MAX, &identity));
            assert!(parse_linux_stat("p", "123 no-parens").is_err());
            assert!(parse_linux_stat("p", "123 (cmd) S 1").is_err());
            assert!(
                parse_linux_stat(
                    "p",
                    "123 (cmd) S bad 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 42"
                )
                .is_err()
            );
            assert!(
                parse_linux_stat(
                    "p",
                    "123 (cmd) S 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 bad"
                )
                .is_err()
            );
            let parsed = parse_linux_stat(
                "p",
                "123 (cmd (x)) Z 7 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 42",
            )
            .unwrap();
            assert_eq!(parsed.state, b'Z');
            assert_eq!(parsed.parent_pid, 7);
            assert_eq!(parsed.start_ticks, 42);
        }
    }
}
