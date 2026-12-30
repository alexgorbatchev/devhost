//! On macOS the shared supervisor and the managed Caddy must not descend from the command that started them: a
//! program that runs devhost can record every process descending from that command and kill the survivors when it
//! ends, matching each by PID and start time. These tests start both through the real CLI the way such a program
//! does, record the command's descendants the same way, kill them all, and check that the stack still serves.
#![cfg(target_os = "macos")]

use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    io::{Read, Write},
    net::TcpStream,
    os::unix::fs::PermissionsExt,
    path::{Path, PathBuf},
    process::{Child, Command, Output, Stdio},
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
    thread,
    time::{Duration, Instant},
};

use devhost::{daemon::read_live_daemon, procid};

#[path = "support/ports.rs"]
mod fixture_ports;

fn free_port() -> u16 {
    fixture_ports::reserve_listener()
        .local_addr()
        .unwrap()
        .port()
}

fn devhost_binary() -> PathBuf {
    std::env::var_os("DEVHOST_STACK_TEST_BINARY")
        .unwrap_or_else(|| env!("CARGO_BIN_EXE_devhost").into())
        .into()
}

/// Every process that descended from `root` at any moment until `root` exits, with its start identity, recorded by
/// polling the process table like a program that kills a command's leftovers does.
fn record_descendants(mut root: Child) -> (Output, BTreeMap<i32, String>) {
    let root_pid = root.id() as i32;
    let done = Arc::new(AtomicBool::new(false));
    let tracker = {
        let done = done.clone();
        thread::spawn(move || {
            let mut seen = BTreeMap::new();
            while !done.load(Ordering::SeqCst) {
                let table = Command::new("/bin/ps")
                    .args(["-A", "-o", "pid=,ppid="])
                    .output()
                    .unwrap();
                let parents: BTreeMap<i32, i32> = String::from_utf8_lossy(&table.stdout)
                    .lines()
                    .filter_map(|line| {
                        let mut fields = line.split_whitespace();
                        Some((fields.next()?.parse().ok()?, fields.next()?.parse().ok()?))
                    })
                    .collect();
                let mut tree = BTreeSet::from([root_pid]);
                tree.extend(seen.keys().copied());
                loop {
                    let before = tree.len();
                    for (pid, parent) in &parents {
                        if tree.contains(parent) {
                            tree.insert(*pid);
                        }
                    }
                    if tree.len() == before {
                        break;
                    }
                }
                for pid in tree {
                    if pid != root_pid
                        && parents.contains_key(&pid)
                        && !seen.contains_key(&pid)
                        && let Ok(identity) = procid::start_identity(pid)
                    {
                        seen.insert(pid, identity);
                    }
                }
            }
            seen
        })
    };
    let mut stdout = String::new();
    let mut stderr = String::new();
    root.stdout
        .take()
        .unwrap()
        .read_to_string(&mut stdout)
        .unwrap();
    root.stderr
        .take()
        .unwrap()
        .read_to_string(&mut stderr)
        .unwrap();
    let status = root.wait().unwrap();
    done.store(true, Ordering::SeqCst);
    let seen = tracker.join().unwrap();
    (
        Output {
            status,
            stdout: stdout.into_bytes(),
            stderr: stderr.into_bytes(),
        },
        seen,
    )
}

/// Kill each recorded process that is still the same process, as the program that ran the command does when it ends.
fn kill_survivors(recorded: &BTreeMap<i32, String>) {
    for (pid, identity) in recorded {
        if procid::is_record_owner_alive(*pid, identity) {
            // SAFETY: kill takes a PID and a signal number.
            unsafe {
                libc::kill(*pid, libc::SIGKILL);
            }
        }
    }
}

fn wait_until(timeout: Duration, mut check: impl FnMut() -> bool) -> bool {
    let deadline = Instant::now() + timeout;
    while Instant::now() < deadline {
        if check() {
            return true;
        }
        thread::sleep(Duration::from_millis(50));
    }
    check()
}

fn http_get_host(port: u16, host: &str) -> String {
    let Ok(mut stream) = TcpStream::connect(("127.0.0.1", port)) else {
        return String::new();
    };
    let _ = stream.set_read_timeout(Some(Duration::from_secs(3)));
    let request = format!("GET / HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\n\r\n");
    if stream.write_all(request.as_bytes()).is_err() {
        return String::new();
    }
    let mut body = String::new();
    let _ = stream.read_to_string(&mut body);
    body
}

fn plists(directory: &Path) -> Vec<String> {
    fs::read_dir(directory)
        .map(|entries| {
            entries
                .flatten()
                .filter_map(|entry| entry.file_name().into_string().ok())
                .filter(|name| name.ends_with(".plist"))
                .collect()
        })
        .unwrap_or_default()
}

fn launchd_has(label: &str) -> bool {
    // SAFETY: getuid takes no arguments and cannot fail.
    let uid = unsafe { libc::getuid() };
    ["gui", "user"].iter().any(|domain| {
        Command::new("/bin/launchctl")
            .args(["print", &format!("{domain}/{uid}/{label}")])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .is_ok_and(|status| status.success())
    })
}

struct Fixture {
    _root: tempfile::TempDir,
    root: PathBuf,
    state_dir: PathBuf,
    config_dir: PathBuf,
    home_dir: PathBuf,
    tools_dir: PathBuf,
    http_port: u16,
}

impl Fixture {
    fn new() -> Self {
        let root_dir = tempfile::tempdir().unwrap();
        let root = root_dir.path().to_path_buf();
        let state_dir = root.join("state");
        let config_dir = root.join("config");
        let home_dir = root.join("home");
        let tools_dir = root.join("tools");
        for dir in [&config_dir, &home_dir, &tools_dir] {
            fs::create_dir_all(dir).unwrap();
        }
        let http_port = free_port();
        fs::write(
            config_dir.join("config.toml"),
            format!(
                "[caddy]\nadminAddress = \"127.0.0.1:{}\"\nbindHost = \"127.0.0.1\"\nhttp = true\nhttpPort = {http_port}\nhttpsPort = {}\n",
                free_port(),
                free_port()
            ),
        )
        .unwrap();
        Self {
            _root: root_dir,
            root,
            state_dir,
            config_dir,
            home_dir,
            tools_dir,
            http_port,
        }
    }

    /// The CLI with this fixture's state and configuration, and a PATH whose first directory only this command has.
    fn devhost(&self, args: &[&str], cwd: &Path) -> Command {
        let mut command = Command::new(devhost_binary());
        let path = format!(
            "{}:{}",
            self.tools_dir.display(),
            std::env::var("PATH").unwrap_or_default()
        );
        command
            .args(args)
            .current_dir(cwd)
            .env("DEVHOST_STATE_DIR", &self.state_dir)
            .env("DEVHOST_CONFIG_DIR", &self.config_dir)
            .env("HOME", &self.home_dir)
            .env("PATH", path)
            .env("AGENT", "1")
            .env_remove("BASH_ENV")
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        command
    }

    fn run(&self, args: &[&str]) -> Output {
        self.devhost(args, &self.root).output().unwrap()
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = self.run(&[
            "stop",
            "--manifest",
            &self.root.join("project/devhost.toml").to_string_lossy(),
        ]);
        let _ = self.run(&["caddy", "stop"]);
        if let Some(daemon) = read_live_daemon(&self.state_dir) {
            // SAFETY: kill takes a PID and a signal number.
            unsafe {
                libc::kill(daemon.pid, libc::SIGTERM);
            }
        }
        for directory in [
            self.state_dir.join("launchd"),
            self.state_dir.join("caddy/launchd"),
        ] {
            for plist in plists(&directory) {
                let label = plist.trim_end_matches(".plist");
                // SAFETY: getuid takes no arguments and cannot fail.
                let uid = unsafe { libc::getuid() };
                for domain in ["gui", "user"] {
                    let _ = Command::new("/bin/launchctl")
                        .args(["bootout", &format!("{domain}/{uid}/{label}")])
                        .stderr(Stdio::null())
                        .status();
                }
            }
        }
    }
}

#[test]
fn the_supervisor_and_caddy_outlive_the_command_that_started_them() {
    let fixture = Fixture::new();

    // Caddy: started by `devhost caddy start`, then every process that descended from that command is killed.
    let (caddy_start, caddy_descendants) = record_descendants(
        fixture
            .devhost(&["caddy", "start"], &fixture.root)
            .spawn()
            .unwrap(),
    );
    assert!(
        caddy_start.status.success(),
        "{}",
        String::from_utf8_lossy(&caddy_start.stderr)
    );
    let caddy_pid: i32 = fs::read_to_string(fixture.state_dir.join("caddy/caddy.pid"))
        .unwrap()
        .trim()
        .parse()
        .unwrap();
    assert!(
        !caddy_descendants.contains_key(&caddy_pid),
        "managed Caddy (PID {caddy_pid}) descends from `devhost caddy start`"
    );
    kill_survivors(&caddy_descendants);
    assert!(procid::is_process_alive(caddy_pid));
    assert_eq!(
        plists(&fixture.state_dir.join("caddy/launchd")),
        Vec::<String>::new()
    );

    // A service found only on the starting command's PATH, reading a variable only that command has.
    let project = fixture.root.join("project");
    fs::create_dir_all(&project).unwrap();
    let seen_env = fixture.root.join("service-env.txt");
    let tool = fixture.tools_dir.join("devhost-probe-server");
    fs::write(
        &tool,
        format!(
            "#!/bin/sh\nprintf '%s\\n%s\\n' \"$DEVHOST_PROBE_VALUE\" \"$PATH\" > {seen:?}\nexec /usr/bin/python3 -m http.server \"$PORT\" --bind 127.0.0.1\n",
            seen = seen_env.to_str().unwrap()
        ),
    )
    .unwrap();
    fs::set_permissions(&tool, fs::Permissions::from_mode(0o755)).unwrap();
    fs::write(
        project.join("devhost.toml"),
        "name = \"outlives\"\n[worktrees]\nenabled = false\n[services.web]\ncommand = [\"devhost-probe-server\"]\nport = \"auto\"\nhost = \"outlives\"\nprimary = true\n",
    )
    .unwrap();

    let mut start = fixture.devhost(&["start", "--detach", "--idle-timeout", "5m"], &project);
    start.env("DEVHOST_PROBE_VALUE", "carried");
    let (started, descendants) = record_descendants(start.spawn().unwrap());
    let stdout = String::from_utf8_lossy(&started.stdout);
    assert!(
        started.status.success(),
        "{stdout}\n{}",
        String::from_utf8_lossy(&started.stderr)
    );
    assert!(stdout.contains("· Started."), "{stdout}");

    let daemon = read_live_daemon(&fixture.state_dir).expect("live supervisor");
    assert!(
        !descendants.contains_key(&daemon.pid),
        "the supervisor (PID {}) descends from `devhost start --detach`",
        daemon.pid
    );
    let jobs = plists(&fixture.state_dir.join("launchd"));
    assert_eq!(jobs.len(), 1, "{jobs:?}");
    let label = jobs[0].trim_end_matches(".plist").to_owned();
    assert!(launchd_has(&label));

    let service_env = fs::read_to_string(&seen_env).unwrap();
    let mut lines = service_env.lines();
    assert_eq!(lines.next(), Some("carried"), "{service_env}");
    assert!(
        lines.next().is_some_and(|path| path
            .split(':')
            .any(|dir| Path::new(dir) == fixture.tools_dir)),
        "{service_env}"
    );

    kill_survivors(&descendants);
    thread::sleep(Duration::from_millis(500));
    assert!(procid::is_record_owner_alive(
        daemon.pid,
        &daemon.start_identity
    ));
    let info = fixture
        .devhost(&["stack", "info"], &project)
        .output()
        .unwrap();
    assert!(
        info.status.success(),
        "{}{}",
        String::from_utf8_lossy(&info.stdout),
        String::from_utf8_lossy(&info.stderr)
    );
    assert!(
        wait_until(Duration::from_secs(10), || {
            http_get_host(fixture.http_port, "outlives.localhost").starts_with("HTTP/1.1 200")
        }),
        "the stack stopped serving"
    );

    // Stopping the last stack ends the supervisor, which removes its job.
    let stopped = fixture.devhost(&["stop"], &project).output().unwrap();
    assert!(
        stopped.status.success(),
        "{}",
        String::from_utf8_lossy(&stopped.stderr)
    );
    assert!(
        wait_until(Duration::from_secs(20), || {
            !procid::is_record_owner_alive(daemon.pid, &daemon.start_identity)
        }),
        "the supervisor did not exit"
    );
    assert!(
        wait_until(Duration::from_secs(10), || !launchd_has(&label)),
        "launchd still has job {label}"
    );
    assert_eq!(
        plists(&fixture.state_dir.join("launchd")),
        Vec::<String>::new()
    );
}
