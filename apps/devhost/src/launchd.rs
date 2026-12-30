//! Starts shared processes as launchd jobs on macOS.
//!
//! A program that runs devhost can record every process descending from it and kill the survivors when it ends,
//! matching each by PID and start time. A new session, a new process group or a parent PID of 1 does not hide a
//! process from that, so the shared supervisor and the managed Caddy are created by launchd instead: they never
//! descend from the command that asked for them.
//!
//! Each job is transient. It has a unique label, a property list under the directory of the process it starts, no
//! restart policy, and `AbandonProcessGroup`, so its processes outlive the job.

use std::{
    env,
    ffi::OsStr,
    fmt::Write as _,
    fs::{self, DirBuilder},
    os::unix::fs::DirBuilderExt,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    thread,
    time::{Duration, Instant},
};

const LAUNCHCTL: &str = "/bin/launchctl";
const LABEL_PREFIX: &str = "local.devhost.";
/// Variables launchd sets for each job itself.
const LAUNCHD_OWNED_VARIABLES: [&str; 3] = ["XPC_SERVICE_NAME", "XPC_FLAGS", "LaunchInstanceID"];
const POLL_INTERVAL: Duration = Duration::from_millis(20);

/// What launchd reports about a job.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum JobState {
    /// The job's process runs, or launchd is about to spawn it (PID 0).
    Running(i32),
    /// The job is loaded but its process ended, with the exit code when launchd recorded one.
    Exited(Option<i32>),
    /// launchd has no such job.
    Missing,
}

/// A loaded job and the property list it was loaded from.
#[derive(Debug)]
pub(crate) struct Job {
    label: String,
    target: String,
    plist: PathBuf,
}

impl Job {
    pub(crate) fn label(&self) -> &str {
        &self.label
    }

    pub(crate) fn state(&self) -> JobState {
        query(&self.target)
    }

    /// Unload the job, stopping its main process if that still runs, and delete its property list.
    pub(crate) fn remove(self) {
        bootout(&self.target);
        let _ = fs::remove_file(&self.plist);
    }
}

/// A label no other job has, naming what the job runs.
pub(crate) fn new_label(role: &str) -> String {
    let mut random = [0u8; 8];
    if getrandom::fill(&mut random).is_err() {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        random.copy_from_slice(&(nanos as u64 ^ u64::from(std::process::id())).to_be_bytes());
    }
    let mut label = format!("{LABEL_PREFIX}{role}.");
    for byte in random {
        let _ = write!(label, "{byte:02x}");
    }
    label
}

/// The launchd domains a job of this user can run in: the login session's first, then the user's own, which also
/// exists without one, such as over SSH.
fn domains() -> [String; 2] {
    // SAFETY: getuid takes no arguments and cannot fail.
    let uid = unsafe { libc::getuid() };
    [format!("gui/{uid}"), format!("user/{uid}")]
}

/// Load `command` as job `label`, its property list in `directory`, and start it. The job's standard output and
/// error go to `stdout` and `stderr`, appended to; it inherits this process's environment with the changes
/// `command` makes, and its open file limit.
pub(crate) fn submit(
    directory: &Path,
    label: &str,
    command: &Command,
    stdout: &Path,
    stderr: &Path,
) -> Result<Job, String> {
    DirBuilder::new()
        .recursive(true)
        .mode(0o700)
        .create(directory)
        .map_err(|error| format!("create {}: {error}", directory.display()))?;
    let plist = directory.join(format!("{label}.plist"));
    let content = render_plist(
        label,
        command,
        &job_environment(command),
        open_file_limits(),
        stdout,
        stderr,
    )?;
    let scratch = directory.join(format!(".{label}.plist.tmp"));
    fs::write(&scratch, content)
        .and_then(|()| fs::rename(&scratch, &plist))
        .map_err(|error| {
            let _ = fs::remove_file(&scratch);
            format!("write {}: {error}", plist.display())
        })?;
    let mut refusals = Vec::new();
    for domain in domains() {
        match launchctl(&[
            OsStr::new("bootstrap"),
            OsStr::new(&domain),
            plist.as_os_str(),
        ]) {
            Ok(_) => {
                return Ok(Job {
                    label: label.to_owned(),
                    target: format!("{domain}/{label}"),
                    plist,
                });
            }
            Err(error) => refusals.push(format!("{domain}: {error}")),
        }
    }
    let _ = fs::remove_file(&plist);
    Err(format!(
        "launchd refused job {label} ({})",
        refusals.join("; ")
    ))
}

/// Run `command` as a job and wait for its process to end, then remove the job. Returns the exit code launchd
/// recorded, if any.
pub(crate) fn run_to_exit(
    directory: &Path,
    role: &str,
    command: &Command,
    stdout: &Path,
    stderr: &Path,
    timeout: Duration,
) -> Result<Option<i32>, String> {
    remove_stale(directory);
    let job = submit(directory, &new_label(role), command, stdout, stderr)?;
    let deadline = Instant::now() + timeout;
    loop {
        match job.state() {
            JobState::Running(_) => {}
            JobState::Exited(code) => {
                job.remove();
                return Ok(code);
            }
            JobState::Missing => {
                let label = job.label().to_owned();
                job.remove();
                return Err(format!("launchd job {label} disappeared before it exited"));
            }
        }
        if Instant::now() >= deadline {
            let label = job.label().to_owned();
            job.remove();
            return Err(format!(
                "launchd job {label} did not exit within {}s",
                timeout.as_secs()
            ));
        }
        thread::sleep(POLL_INTERVAL);
    }
}

/// Remove the jobs of `directory` whose process ended without removing its job, such as after a crash. A job whose
/// process still runs stays.
pub(crate) fn remove_stale(directory: &Path) {
    let Ok(entries) = fs::read_dir(directory) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let Some(label) = path
            .file_name()
            .and_then(OsStr::to_str)
            .and_then(|name| name.strip_suffix(".plist"))
            .filter(|label| label.starts_with(LABEL_PREFIX))
        else {
            continue;
        };
        match find(label) {
            Some((_, JobState::Running(_))) => {}
            Some((target, _)) => {
                bootout(&target);
                let _ = fs::remove_file(&path);
            }
            None => {
                let _ = fs::remove_file(&path);
            }
        }
    }
}

/// Remove the job that started this process, which is about to exit. launchd stops a job's process when the job is
/// removed, and removal waits for that, so this asks without waiting and ignores the stop request.
pub(crate) fn release_own_job(directory: &Path, label: &str) {
    let _ = fs::remove_file(directory.join(format!("{label}.plist")));
    let Some((target, _)) = find(label) else {
        return;
    };
    // SAFETY: SIG_IGN is a valid disposition, and the process exits right after this.
    unsafe {
        libc::signal(libc::SIGTERM, libc::SIG_IGN);
    }
    let _ = Command::new(LAUNCHCTL)
        .args(["bootout", &target])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn();
}

/// The domain target of a loaded job and its state.
fn find(label: &str) -> Option<(String, JobState)> {
    domains().into_iter().find_map(|domain| {
        let target = format!("{domain}/{label}");
        match query(&target) {
            JobState::Missing => None,
            state => Some((target, state)),
        }
    })
}

fn query(target: &str) -> JobState {
    match launchctl(&[OsStr::new("print"), OsStr::new(target)]) {
        Ok(text) => parse_print(&text),
        Err(_) => JobState::Missing,
    }
}

fn bootout(target: &str) {
    let _ = launchctl(&[OsStr::new("bootout"), OsStr::new(target)]);
}

fn launchctl(args: &[&OsStr]) -> Result<String, String> {
    let output = Command::new(LAUNCHCTL)
        .args(args)
        .stdin(Stdio::null())
        .output()
        .map_err(|error| format!("run {LAUNCHCTL}: {error}"))?;
    if output.status.success() {
        return Ok(String::from_utf8_lossy(&output.stdout).into_owned());
    }
    let mut detail = String::from_utf8_lossy(&output.stderr).trim().to_owned();
    if detail.is_empty() {
        detail = String::from_utf8_lossy(&output.stdout).trim().to_owned();
    }
    let status = output.status.code().map_or_else(
        || output.status.to_string(),
        |code| format!("exit code {code}"),
    );
    Err(if detail.is_empty() {
        status
    } else {
        format!("{} ({status})", detail.replace('\n', " "))
    })
}

/// The job's state from `launchctl print <target>`. Only the job's own properties count, which sit one tab deep;
/// nested sections repeat keys such as `state`. A job launchd has not spawned yet counts as running.
pub(crate) fn parse_print(text: &str) -> JobState {
    let mut state = "";
    let mut pid = 0;
    let mut runs = 0u64;
    let mut exit_code = None;
    for line in text.lines() {
        let Some(property) = line
            .strip_prefix('\t')
            .filter(|rest| !rest.starts_with('\t'))
        else {
            continue;
        };
        let Some((key, value)) = property.split_once(" = ") else {
            continue;
        };
        match key {
            "state" => state = value,
            "pid" => pid = value.parse().unwrap_or(0),
            "runs" => runs = value.parse().unwrap_or(0),
            // Such as `78: EX_CONFIG`, or `(never exited)`.
            "last exit code" => {
                exit_code = value.split(':').next().and_then(|code| code.parse().ok());
            }
            _ => {}
        }
    }
    if state == "not running" && runs > 0 {
        JobState::Exited(exit_code)
    } else {
        JobState::Running(pid)
    }
}

/// This process's environment with the changes `command` makes. A value launchd cannot carry, one that is not
/// UTF-8 or holds a control character XML rejects, is left out.
fn job_environment(command: &Command) -> Vec<(String, String)> {
    let mut environment: std::collections::BTreeMap<String, String> = env::vars_os()
        .filter_map(|(key, value)| Some((key.into_string().ok()?, value.into_string().ok()?)))
        .collect();
    for (key, value) in command.get_envs() {
        let Some(key) = key.to_str() else {
            continue;
        };
        match value.and_then(OsStr::to_str) {
            Some(value) => {
                environment.insert(key.to_owned(), value.to_owned());
            }
            None => {
                environment.remove(key);
            }
        }
    }
    for key in LAUNCHD_OWNED_VARIABLES {
        environment.remove(key);
    }
    environment
        .into_iter()
        .filter(|(key, value)| xml_safe(key) && xml_safe(value) && !key.is_empty())
        .collect()
}

fn xml_safe(text: &str) -> bool {
    text.chars()
        .all(|c| matches!(c, '\t' | '\n' | '\r') || !c.is_control())
}

/// The soft and hard open file limits of this process; `None` where unlimited. launchd starts jobs with a soft limit
/// of 256, which a busy stack or Caddy outgrows.
fn open_file_limits() -> (Option<u64>, Option<u64>) {
    let mut limit = libc::rlimit {
        rlim_cur: 0,
        rlim_max: 0,
    };
    // SAFETY: getrlimit writes one rlimit through a valid pointer.
    if unsafe { libc::getrlimit(libc::RLIMIT_NOFILE, &mut limit) } != 0 {
        return (None, None);
    }
    let finite = |value: libc::rlim_t| (value != libc::RLIM_INFINITY).then_some(value);
    (finite(limit.rlim_cur), finite(limit.rlim_max))
}

fn escape(text: &str) -> String {
    let mut escaped = String::with_capacity(text.len());
    for c in text.chars() {
        match c {
            '&' => escaped.push_str("&amp;"),
            '<' => escaped.push_str("&lt;"),
            '>' => escaped.push_str("&gt;"),
            '"' => escaped.push_str("&quot;"),
            '\'' => escaped.push_str("&apos;"),
            c => escaped.push(c),
        }
    }
    escaped
}

fn string_value(text: &str) -> String {
    format!("<string>{}</string>", escape(text))
}

fn path_value(path: &Path) -> Result<String, String> {
    path.to_str()
        .filter(|text| xml_safe(text))
        .map(string_value)
        .ok_or_else(|| format!("launchd cannot carry path {}", path.display()))
}

/// launchd runs a program by path only, so a bare name is looked up in the job's `PATH` first, as a shell would.
fn resolve_program(program: &Path, path: Option<&str>) -> Result<PathBuf, String> {
    use std::os::unix::fs::PermissionsExt;

    if program.components().count() != 1 || program.is_absolute() {
        return Ok(program.to_path_buf());
    }
    path.unwrap_or_default()
        .split(':')
        .filter(|dir| !dir.is_empty())
        .map(|dir| Path::new(dir).join(program))
        .find(|candidate| {
            fs::metadata(candidate)
                .is_ok_and(|meta| meta.is_file() && meta.permissions().mode() & 0o111 != 0)
        })
        .ok_or_else(|| format!("{} was not found on PATH", program.display()))
}

/// The property list of a job that runs `command` once, in its working directory (`/` when it sets none).
pub(crate) fn render_plist(
    label: &str,
    command: &Command,
    environment: &[(String, String)],
    open_files: (Option<u64>, Option<u64>),
    stdout: &Path,
    stderr: &Path,
) -> Result<String, String> {
    let path = environment
        .iter()
        .find(|(key, _)| key == "PATH")
        .map(|(_, value)| value.as_str());
    let program = resolve_program(Path::new(command.get_program()), path)?;
    let mut arguments = vec![path_value(&program)?];
    for argument in command.get_args() {
        let text = argument
            .to_str()
            .filter(|text| xml_safe(text))
            .ok_or_else(|| format!("launchd cannot carry argument {argument:?}"))?;
        arguments.push(string_value(text));
    }
    let working_directory = path_value(command.get_current_dir().unwrap_or(Path::new("/")))?;
    let mut plist = String::from(concat!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n",
        "<!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">\n",
        "<plist version=\"1.0\">\n<dict>\n",
    ));
    let _ = writeln!(plist, "<key>Label</key>{}", string_value(label));
    plist.push_str("<key>ProgramArguments</key>\n<array>\n");
    for argument in arguments {
        let _ = writeln!(plist, "{argument}");
    }
    plist.push_str("</array>\n<key>EnvironmentVariables</key>\n<dict>\n");
    for (key, value) in environment {
        let _ = writeln!(plist, "<key>{}</key>{}", escape(key), string_value(value));
    }
    plist.push_str("</dict>\n");
    let _ = writeln!(plist, "<key>WorkingDirectory</key>{working_directory}");
    let _ = writeln!(plist, "<key>StandardInPath</key><string>/dev/null</string>");
    let _ = writeln!(plist, "<key>StandardOutPath</key>{}", path_value(stdout)?);
    let _ = writeln!(plist, "<key>StandardErrorPath</key>{}", path_value(stderr)?);
    plist.push_str(concat!(
        "<key>RunAtLoad</key><true/>\n",
        "<key>KeepAlive</key><false/>\n",
        "<key>AbandonProcessGroup</key><true/>\n",
        // Without it launchd throttles the job's processor and disk use like a background task's.
        "<key>ProcessType</key><string>Interactive</string>\n",
    ));
    for (key, limit) in [
        ("SoftResourceLimits", open_files.0),
        ("HardResourceLimits", open_files.1),
    ] {
        if let Some(limit) = limit {
            let _ = writeln!(
                plist,
                "<key>{key}</key><dict><key>NumberOfFiles</key><integer>{limit}</integer></dict>"
            );
        }
    }
    plist.push_str("</dict>\n</plist>\n");
    Ok(plist)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn labels_are_unique_and_name_their_role() {
        let first = new_label("supervisor");
        let second = new_label("supervisor");
        assert!(first.starts_with("local.devhost.supervisor."), "{first}");
        assert_eq!(first.len(), "local.devhost.supervisor.".len() + 16);
        assert_ne!(first, second);
    }

    #[test]
    fn the_job_runs_the_command_once_with_its_environment_and_logs() {
        let mut command = Command::new("/opt/dev host/devhost");
        command.args(["_daemon", "--state-dir", "/state/<a&b>"]);
        let environment = vec![
            ("PATH".to_owned(), "/tools:/usr/bin".to_owned()),
            ("QUOTE".to_owned(), "it's \"x\"".to_owned()),
        ];
        let plist = render_plist(
            "local.devhost.supervisor.0011",
            &command,
            &environment,
            (Some(4096), None),
            Path::new("/state/daemon.log"),
            Path::new("/state/daemon.log"),
        )
        .unwrap();
        for expected in [
            "<key>Label</key><string>local.devhost.supervisor.0011</string>",
            "<string>/opt/dev host/devhost</string>\n<string>_daemon</string>\n<string>--state-dir</string>\n<string>/state/&lt;a&amp;b&gt;</string>",
            "<key>PATH</key><string>/tools:/usr/bin</string>",
            "<key>QUOTE</key><string>it&apos;s &quot;x&quot;</string>",
            "<key>WorkingDirectory</key><string>/</string>",
            "<key>StandardOutPath</key><string>/state/daemon.log</string>",
            "<key>StandardErrorPath</key><string>/state/daemon.log</string>",
            "<key>KeepAlive</key><false/>",
            "<key>AbandonProcessGroup</key><true/>",
            "<key>SoftResourceLimits</key><dict><key>NumberOfFiles</key><integer>4096</integer></dict>",
        ] {
            assert!(plist.contains(expected), "missing {expected:?} in\n{plist}");
        }
        assert!(!plist.contains("HardResourceLimits"), "{plist}");
        let check = Command::new("/usr/bin/plutil")
            .args(["-lint", "-"])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .and_then(|mut child| {
                use std::io::Write as _;
                child
                    .stdin
                    .take()
                    .expect("stdin")
                    .write_all(plist.as_bytes())?;
                child.wait_with_output()
            })
            .unwrap();
        assert!(check.status.success(), "{plist}");
    }

    #[test]
    fn a_bare_program_name_is_found_on_the_jobs_path() {
        let directory = tempfile::tempdir().unwrap();
        let tool = directory.path().join("tool");
        fs::write(&tool, "").unwrap();
        let data = directory.path().join("data");
        fs::write(&data, "").unwrap();
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&tool, fs::Permissions::from_mode(0o755)).unwrap();
        let path = format!("/nonexistent::{}", directory.path().display());
        assert_eq!(
            resolve_program(Path::new("tool"), Some(&path)),
            Ok(tool.clone())
        );
        assert_eq!(
            resolve_program(Path::new("data"), Some(&path)),
            Err("data was not found on PATH".to_owned())
        );
        assert!(resolve_program(Path::new("tool"), None).is_err());
        assert_eq!(
            resolve_program(Path::new("./tool"), Some(&path)),
            Ok(PathBuf::from("./tool"))
        );
        assert_eq!(
            resolve_program(Path::new("/bin/sh"), Some(&path)),
            Ok(PathBuf::from("/bin/sh"))
        );
        let mut command = Command::new("tool");
        command.env("PATH", &path);
        let plist = render_plist(
            "l",
            &command,
            &job_environment(&command),
            (None, None),
            Path::new("/o"),
            Path::new("/e"),
        )
        .unwrap();
        assert!(
            plist.contains(&format!("<array>\n<string>{}</string>", tool.display())),
            "{plist}"
        );
    }

    #[test]
    fn the_job_starts_in_the_commands_directory() {
        let mut command = Command::new("/state/caddy/caddy");
        command.current_dir("/state/caddy");
        let plist = render_plist(
            "l",
            &command,
            &[],
            (None, None),
            Path::new("/o"),
            Path::new("/e"),
        )
        .unwrap();
        assert!(plist.contains("<key>WorkingDirectory</key><string>/state/caddy</string>"));
        assert!(!plist.contains("ResourceLimits"));
    }

    #[test]
    fn values_launchd_cannot_carry_are_refused_or_left_out() {
        let mut command = Command::new("/bin/true");
        command.arg("bell\u{7}");
        let error = render_plist(
            "l",
            &command,
            &[],
            (None, None),
            Path::new("/o"),
            Path::new("/e"),
        )
        .unwrap_err();
        assert!(error.contains("cannot carry argument"), "{error}");

        let mut command = Command::new("/bin/true");
        command
            .env("DEVHOST_LAUNCHD_TEST_SET", "line\nbreak")
            .env("DEVHOST_LAUNCHD_TEST_ESCAPE", "\u{1b}[0m")
            .env("XPC_SERVICE_NAME", "caller")
            .env_remove("HOME");
        let environment = job_environment(&command);
        let value = |key: &str| {
            environment
                .iter()
                .find(|(name, _)| name == key)
                .map(|(_, value)| value.as_str())
        };
        assert_eq!(value("DEVHOST_LAUNCHD_TEST_SET"), Some("line\nbreak"));
        assert_eq!(value("DEVHOST_LAUNCHD_TEST_ESCAPE"), None);
        assert_eq!(value("XPC_SERVICE_NAME"), None);
        assert_eq!(value("HOME"), None);
        assert_eq!(value("PATH"), env::var("PATH").ok().as_deref());
    }

    #[test]
    fn only_the_jobs_own_properties_describe_it() {
        let running = "gui/501/x = {\n\tactive count = 1\n\tstate = running\n\truns = 1\n\tpid = 4242\n\tendpoints = {\n\t\tstate = active\n\t}\n}\n";
        assert_eq!(parse_print(running), JobState::Running(4242));
        let spawning = "gui/501/x = {\n\tstate = xpcproxy\n\tlast exit code = (never exited)\n}\n";
        assert_eq!(parse_print(spawning), JobState::Running(0));
        let unspawned =
            "gui/501/x = {\n\tstate = not running\n\tlast exit code = (never exited)\n}\n";
        assert_eq!(parse_print(unspawned), JobState::Running(0));
        let named = "gui/501/x = {\n\tstate = not running\n\truns = 2\n\tlast exit code = 78: EX_CONFIG\n}\n";
        assert_eq!(parse_print(named), JobState::Exited(Some(78)));
        let exited = "gui/501/x = {\n\tstate = not running\n\truns = 1\n\tlast exit code = 3\n\tspawn = {\n\t\tstate = active\n\t\tpid = 9\n\t}\n}\n";
        assert_eq!(parse_print(exited), JobState::Exited(Some(3)));
        let signalled = "gui/501/x = {\n\tstate = not running\n\truns = 1\n\tlast terminating signal = Killed: 9\n}\n";
        assert_eq!(parse_print(signalled), JobState::Exited(None));
    }

    #[test]
    fn a_job_runs_outside_the_caller_and_is_removed_after_it_exits() {
        let directory = tempfile::tempdir().unwrap();
        let log = directory.path().join("job.log");
        let mut command = Command::new("/bin/sh");
        command
            .args(["-c", "echo \"$DEVHOST_LAUNCHD_PROBE:$PPID\"; exit 7"])
            .env("DEVHOST_LAUNCHD_PROBE", "carried");
        let jobs = directory.path().join("launchd");
        let code = run_to_exit(
            &jobs,
            "probe",
            &command,
            &log,
            &log,
            Duration::from_secs(20),
        )
        .unwrap();
        assert_eq!(code, Some(7));
        assert_eq!(fs::read_to_string(&log).unwrap(), "carried:1\n");
        assert_eq!(fs::read_dir(&jobs).unwrap().count(), 0);
    }

    #[test]
    fn stale_jobs_are_removed_and_running_ones_kept() {
        let directory = tempfile::tempdir().unwrap();
        let jobs = directory.path().join("launchd");
        let log = directory.path().join("job.log");
        let mut exits = Command::new("/usr/bin/true");
        exits.current_dir("/");
        let stale = submit(&jobs, &new_label("probe"), &exits, &log, &log).unwrap();
        let mut sleeps = Command::new("/bin/sleep");
        sleeps.arg("60");
        let running = submit(&jobs, &new_label("probe"), &sleeps, &log, &log).unwrap();
        fs::write(jobs.join("unrelated.plist"), "").unwrap();
        fs::write(jobs.join(format!("{}.plist", new_label("gone"))), "").unwrap();
        let deadline = Instant::now() + Duration::from_secs(20);
        while !matches!(stale.state(), JobState::Exited(_))
            || !matches!(running.state(), JobState::Running(pid) if pid > 0)
        {
            assert!(Instant::now() < deadline, "jobs did not settle");
            thread::sleep(POLL_INTERVAL);
        }

        remove_stale(&jobs);

        assert_eq!(stale.state(), JobState::Missing);
        assert!(!stale.plist.exists());
        assert!(matches!(running.state(), JobState::Running(pid) if pid > 0));
        let mut left: Vec<_> = fs::read_dir(&jobs)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .collect();
        left.sort();
        let mut expected = vec![
            format!("{}.plist", running.label()),
            "unrelated.plist".to_owned(),
        ];
        expected.sort();
        assert_eq!(left, expected);
        running.remove();
    }

    #[test]
    fn a_refused_job_names_each_domain_and_leaves_no_property_list() {
        let directory = tempfile::tempdir().unwrap();
        let log = directory.path().join("job.log");
        let label = new_label("probe");
        let mut sleeps = Command::new("/bin/sleep");
        sleeps.arg("60");
        let loaded = submit(&directory.path().join("first"), &label, &sleeps, &log, &log).unwrap();
        // launchd refuses a second job with a label it already has.
        let jobs = directory.path().join("second");
        let error = submit(&jobs, &label, &sleeps, &log, &log).unwrap_err();
        loaded.remove();
        assert!(
            error.starts_with(&format!("launchd refused job {label} (gui/")),
            "{error}"
        );
        assert!(error.contains("; user/"), "{error}");
        assert_eq!(fs::read_dir(&jobs).unwrap().count(), 0);
    }
}
