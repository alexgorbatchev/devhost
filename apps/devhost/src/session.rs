//! Keeps shared processes running after the session that started them ends.
//!
//! systemd stops every process in a unit's control group with the unit, whatever process session or group they
//! belong to. A terminal window, an editor or an agent can run in such a unit, so a supervisor started there would
//! end with it, together with the stacks every other project started.

#[cfg(target_os = "linux")]
mod linux {
    use std::{
        fs, io,
        process::{Command, Stdio},
        thread,
        time::{Duration, Instant, SystemTime, UNIX_EPOCH},
    };

    const UNIT_PREFIX: &str = "devhost-";
    const ATTEMPTS: usize = 3;
    const RETRY_DELAY: Duration = Duration::from_millis(100);
    const MOVE_TIMEOUT: Duration = Duration::from_secs(3);
    const MOVE_POLL_INTERVAL: Duration = Duration::from_millis(5);

    /// Whether the unit in `cgroup`, the text of `/proc/<pid>/cgroup`, belongs to the user's service manager and can
    /// therefore end while that manager keeps running. A login session does not: its processes outlive a logout by
    /// default, but the user's service manager may not.
    pub(super) fn ends_with_session(cgroup: &str, uid: u32) -> bool {
        let manager = format!("/user@{uid}.service/");
        cgroup
            .lines()
            .filter_map(|line| {
                let mut fields = line.splitn(3, ':').skip(1);
                let controllers = fields.next()?;
                let path = fields.next()?;
                matches!(controllers, "" | "name=systemd").then_some(path)
            })
            .filter_map(|path| path.split_once(&manager))
            .any(|(_, units)| {
                !units
                    .split('/')
                    .any(|unit| unit.starts_with(UNIT_PREFIX) && unit.ends_with(".scope"))
            })
    }

    fn in_ending_unit(pid: i32, uid: u32) -> bool {
        fs::read_to_string(format!("/proc/{pid}/cgroup"))
            .is_ok_and(|cgroup| ends_with_session(&cgroup, uid))
    }

    pub(super) fn outlive_session(pid: i32, role: &str) -> Result<(), String> {
        // SAFETY: getuid takes no arguments and cannot fail.
        let uid = unsafe { libc::getuid() };
        if !in_ending_unit(pid, uid) {
            return Ok(());
        }
        let mut failure = String::new();
        for attempt in 0..ATTEMPTS {
            if attempt > 0 {
                thread::sleep(RETRY_DELAY);
            }
            match move_to_own_scope(pid, role, uid) {
                Ok(()) => return wait_for_move(pid, uid),
                Err(error) if error.kind() == io::ErrorKind::NotFound => {
                    return Err("busctl is not installed".to_owned());
                }
                Err(error) => failure = error.to_string(),
            }
        }
        Err(failure)
    }

    /// systemd accepts the request before it moves the process, so asking again at once would start a second scope.
    fn wait_for_move(pid: i32, uid: u32) -> Result<(), String> {
        let deadline = Instant::now() + MOVE_TIMEOUT;
        while in_ending_unit(pid, uid) {
            if Instant::now() >= deadline {
                return Err("systemd did not move the process".to_owned());
            }
            thread::sleep(MOVE_POLL_INTERVAL);
        }
        Ok(())
    }

    fn move_to_own_scope(pid: i32, role: &str, uid: u32) -> io::Result<()> {
        let started = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis();
        let unit = format!("{UNIT_PREFIX}{role}-{pid}-{started}.scope");
        let output = Command::new("busctl")
            .env("XDG_RUNTIME_DIR", format!("/run/user/{uid}"))
            .env(
                "DBUS_SESSION_BUS_ADDRESS",
                format!("unix:path=/run/user/{uid}/bus"),
            )
            .args([
                "--user",
                "--quiet",
                "--timeout=2",
                "call",
                "org.freedesktop.systemd1",
                "/org/freedesktop/systemd1",
                "org.freedesktop.systemd1.Manager",
                "StartTransientUnit",
                "ssa(sv)a(sa(sv))",
                &unit,
                "fail",
                "4",
            ])
            .args(["Description", "s", &format!("devhost shared {role}")])
            .args(["PIDs", "au", "1", &pid.to_string()])
            .args(["CollectMode", "s", "inactive-or-failed"])
            // One service running out of memory must not stop every stack.
            .args(["OOMPolicy", "s", "continue"])
            .arg("0")
            .stdin(Stdio::null())
            .output()?;
        if output.status.success() {
            Ok(())
        } else {
            Err(io::Error::other(
                String::from_utf8_lossy(&output.stderr).trim().to_owned(),
            ))
        }
    }

    #[cfg(test)]
    mod tests {
        use super::ends_with_session;

        #[test]
        fn only_units_of_the_users_service_manager_end_with_a_session() {
            let user = "/user.slice/user-1000.slice";
            for (cgroup, expected) in [
                (
                    format!("0::{user}/user@1000.service/app.slice/agent.scope\n"),
                    true,
                ),
                (
                    format!("0::{user}/user@1000.service/app.slice/editor.service\n"),
                    true,
                ),
                (
                    format!("1:name=systemd:{user}/user@1000.service/term.scope\n0::/\n"),
                    true,
                ),
                (
                    format!("4:memory:{user}/user@1000.service/term.scope\n0::/\n"),
                    false,
                ),
                (
                    format!("0::{user}/user@1000.service/app.slice/devhost-supervisor-7-1.scope\n"),
                    false,
                ),
                (format!("0::{user}/session-12.scope\n"), false),
                ("0::/system.slice/runner.service\n".to_owned(), false),
                ("0::/\n".to_owned(), false),
                (String::new(), false),
            ] {
                assert_eq!(ends_with_session(&cgroup, 1000), expected, "{cgroup:?}");
            }
        }

        #[test]
        fn a_process_that_is_gone_needs_no_scope() {
            assert_eq!(super::outlive_session(i32::MAX, "supervisor"), Ok(()));
        }
    }
}

/// Move `pid` into a systemd scope of its own when it runs in a unit that can end before it. `role` names the scope.
pub(crate) fn outlive_session(pid: i32, role: &str) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    return linux::outlive_session(pid, role);
    #[cfg(not(target_os = "linux"))]
    {
        let _ = (pid, role);
        Ok(())
    }
}
