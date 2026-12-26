use std::{
    env, fs,
    io::{self, Read},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::mpsc,
    thread,
    time::{Duration, Instant},
};

use crate::{
    caddy::{
        ctx, path_ctx,
        stacks::{LiveStack, StackOwner, read_live_stack_owners, read_live_stacks},
    },
    cliout::{self, ServiceOutput},
    daemon,
    paths::{clean, manifest_identity},
    procid,
};

pub const STOP_GRACE_PERIOD: Duration = Duration::from_secs(15);
const GIT_WORKTREE_TIMEOUT: Duration = Duration::from_secs(15);

#[derive(Debug, Clone)]
pub struct StopStackOptions {
    pub manifest_path: PathBuf,
    pub worktrees: bool,
    pub grace_period: Option<Duration>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct GitRepository {
    pub root: PathBuf,
    pub common_dir: PathBuf,
}

pub fn stop_stack(
    options: &StopStackOptions,
    caddy_dir: &Path,
    output: &ServiceOutput,
) -> Result<(), String> {
    let absolute_target = if options.manifest_path.is_absolute() {
        clean(&options.manifest_path)
    } else {
        let cwd = ctx(env::current_dir(), "resolve current directory")?;
        clean(&cwd.join(&options.manifest_path))
    };
    let absolute_target_str = absolute_target.to_string_lossy().into_owned();
    let owners = ctx(
        read_live_stack_owners(caddy_dir),
        "scan claim directories for manifest process IDs",
    )?;
    let (targets, siblings) = select_stacks_to_stop(&absolute_target, options.worktrees, &owners)?;

    if !options.worktrees && siblings > 0 {
        output.info(
            "devhost",
            &format!(
                "{siblings} other stack(s) run in this repository's worktrees. Run devhost stop --worktrees --manifest {} to stop them all.",
                cliout::shell_path(&absolute_target_str)
            ),
        );
    }

    if targets.is_empty() {
        if options.worktrees {
            output.info(
                "devhost",
                &format!(
                    "No active devhost stack process found in the Git repository of manifest: {absolute_target_str}"
                ),
            );
            return Ok(());
        }
        output.info(
            "devhost",
            &format!("No active devhost stack process found for manifest: {absolute_target_str}"),
        );
        if !owners.is_empty() {
            output.info(
                "devhost",
                "Other stacks are running. Run \"devhost stack list\" to print their PIDs and manifests.",
            );
        }
        return Ok(());
    }

    let scope = if options.worktrees {
        "this Git repository's worktrees"
    } else {
        "manifest"
    };
    output.info(
        "devhost",
        &format!(
            "Stopping {} active stack process(es) associated with {scope}...",
            targets.len()
        ),
    );
    let live_stacks = read_live_stacks(caddy_dir).unwrap_or_default();
    let grace = options.grace_period.unwrap_or(STOP_GRACE_PERIOD);
    for owner in &targets {
        let target_id = manifest_identity(Path::new(&owner.manifest_path));
        let matching_stacks = live_stacks.iter().filter(|stack| {
            stack.pid == owner.pid
                && manifest_identity(Path::new(&stack.manifest_path)) == target_id
        });
        let daemon_stacks: Vec<&LiveStack> = matching_stacks
            .clone()
            .filter(|stack| !stack.daemon_socket.is_empty())
            .collect();
        if daemon_stacks.is_empty() {
            let version = matching_stacks
                .map(|stack| stack.version.as_str())
                .next()
                .unwrap_or_default();
            output.info(
                ("devhost", owner.pid),
                &format!(
                    "{} · Stopping stack {}",
                    cliout::instance_heading(version),
                    owner.manifest_path
                ),
            );
        }
        if !daemon_stacks.is_empty() {
            for stack in daemon_stacks {
                output.info(
                    (&stack.name, stack.pid),
                    &format!(
                        "{} · Stopping stack {}...",
                        cliout::instance_heading(&stack.version),
                        owner.manifest_path
                    ),
                );
                let stopped = ctx(
                    daemon::client::stop_live_stack(
                        Path::new(&stack.daemon_socket),
                        &stack.stack_id,
                        stack.pid,
                        libc::SIGTERM,
                        grace,
                    ),
                    &format!("stop stack {} (PID {})", stack.name, stack.pid),
                )?;
                for process in &stopped.left_processes {
                    process.warn(output);
                }
                output.info(
                    (&stack.name, stack.pid),
                    if stopped.already_stopped {
                        "Stack already stopped."
                    } else {
                        "Stack stopped cleanly."
                    },
                );
            }
            continue;
        }
        let daemon_socket = caddy_dir
            .parent()
            .and_then(|state_dir| daemon::is_live_daemon_pid(state_dir, owner.pid))
            .map(|record| record.socket_path)
            .or_else(|| {
                live_stacks
                    .iter()
                    .find(|stack| stack.pid == owner.pid && !stack.daemon_socket.is_empty())
                    .map(|stack| stack.daemon_socket.clone())
            });
        if let Some(socket_path) = daemon_socket {
            let mut active_ids = std::collections::BTreeSet::new();
            let mut stopped_any = false;
            if let Ok(exported) = daemon::client::export_specs(Path::new(&socket_path)) {
                for entry in &exported.stacks {
                    active_ids.insert(entry.stack_id.clone());
                }
                for entry in exported.stacks {
                    if !entry.manifest_path.is_empty()
                        && manifest_identity(Path::new(&entry.manifest_path)) == target_id
                    {
                        let stopped = ctx(
                            daemon::client::stop_live_stack(
                                Path::new(&socket_path),
                                &entry.stack_id,
                                owner.pid,
                                libc::SIGTERM,
                                grace,
                            ),
                            &format!("stop stack {} (PID {})", entry.name, owner.pid),
                        )?;
                        for process in &stopped.left_processes {
                            process.warn(output);
                        }
                        active_ids.remove(&entry.stack_id);
                        stopped_any = true;
                    }
                }
            }
            let cleaned = ctx(
                crate::caddy::routes::release_orphaned_owner_records(
                    caddy_dir,
                    owner.pid,
                    &owner.manifest_path,
                    &active_ids,
                    output,
                ),
                &format!(
                    "release orphaned claims/routes for PID {} ({})",
                    owner.pid, owner.manifest_path
                ),
            )?;
            if stopped_any || cleaned > 0 {
                output.info(
                    ("devhost", owner.pid),
                    &format!(
                        "Cleaned up orphaned records for {} under this shared supervisor.",
                        owner.manifest_path
                    ),
                );
            } else {
                output.info(
                    ("devhost", owner.pid),
                    &format!(
                        "No active stack for {} in this shared supervisor; leaving it running.",
                        owner.manifest_path
                    ),
                );
            }
            continue;
        }
        ctx(
            stop_process(owner.pid, grace, output),
            &format!("stop process {}", owner.pid),
        )?;
    }
    Ok(())
}

pub fn select_stacks_to_stop(
    manifest_path: &Path,
    worktrees: bool,
    owners: &[StackOwner],
) -> Result<(Vec<StackOwner>, usize), String> {
    let identity = manifest_identity(manifest_path);
    let parent = manifest_path.parent().unwrap_or_else(|| Path::new("."));
    let repo_result = discover_git_repository(parent);
    let repository = if worktrees {
        let repo = ctx(repo_result, "resolve Git repository for --worktrees")?;
        if repo.common_dir.as_os_str().is_empty() {
            return Err(
                "--worktrees requires the selected manifest to be inside a Git repository"
                    .to_owned(),
            );
        }
        repo
    } else {
        repo_result.unwrap_or_default()
    };

    let mut targets = Vec::new();
    let mut siblings = 0usize;
    for owner in owners {
        let exact = manifest_identity(Path::new(&owner.manifest_path)) == identity;
        if exact {
            targets.push(owner.clone());
            continue;
        }
        if repository.common_dir.as_os_str().is_empty() {
            continue;
        }
        let owner_dir = Path::new(&owner.manifest_path)
            .parent()
            .unwrap_or_else(|| Path::new("."));
        let other = match discover_git_repository(owner_dir) {
            Ok(repo) => repo,
            Err(error) => {
                if worktrees {
                    return Err(format!(
                        "resolve repository of stack PID {} ({}): {error}",
                        owner.pid, owner.manifest_path
                    ));
                }
                continue;
            }
        };
        if other.common_dir != repository.common_dir {
            continue;
        }
        siblings += 1;
        if worktrees {
            targets.push(owner.clone());
        }
    }
    Ok((targets, siblings))
}

pub fn discover_git_repository(cwd: &Path) -> Result<GitRepository, String> {
    let root = match run_git(cwd, &["rev-parse", "--show-toplevel"]) {
        Ok(out) => out,
        Err(error) if error.contains("not a git repository") => {
            return Ok(GitRepository::default());
        }
        Err(error) => return Err(error),
    };
    let common = run_git(
        cwd,
        &["rev-parse", "--path-format=absolute", "--git-common-dir"],
    )?;
    let root = path_ctx(
        fs::canonicalize(&root),
        "resolve checkout",
        Path::new(&root),
    )?;
    let common_dir = path_ctx(
        fs::canonicalize(&common),
        "resolve repository",
        Path::new(&common),
    )?;
    Ok(GitRepository { root, common_dir })
}

pub fn run_git(cwd: &Path, args: &[&str]) -> Result<String, String> {
    run_git_with_timeout(cwd, args, GIT_WORKTREE_TIMEOUT)
}

pub(super) fn run_git_with_timeout(
    cwd: &Path,
    args: &[&str],
    timeout: Duration,
) -> Result<String, String> {
    let mut command = Command::new("git");
    command
        .arg("-C")
        .arg(cwd)
        .args(args)
        .env_clear()
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    for (key, value) in env::vars_os() {
        let key_str = key.to_string_lossy();
        if key_str.starts_with("GIT_") || key_str == "LC_ALL" {
            continue;
        }
        command.env(key, value);
    }
    command.env("LC_ALL", "C").env("GIT_TERMINAL_PROMPT", "0");

    let mut child = path_ctx(command.spawn(), "git in", cwd)?;
    let timed_out = || format!("git in {}: timed out", cwd.display());
    // Drain both pipes while Git runs: worktree and remote-ref listings can
    // exceed a pipe's capacity before Git exits. Reading in memory keeps this
    // independent of the inherited TMPDIR, which a long-lived daemon can outlive.
    let stdout = drain(child.stdout.take());
    let stderr = drain(child.stderr.take());
    let deadline = Instant::now() + timeout;
    let status = loop {
        match path_ctx(child.try_wait(), "git in", cwd)? {
            Some(status) => break status,
            None if Instant::now() < deadline => thread::sleep(Duration::from_millis(10)),
            None => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(timed_out());
            }
        }
    };
    // A descendant that inherited a pipe can hold it open after Git exits;
    // abandon its reader at the deadline instead of blocking on it.
    let collect = |output: mpsc::Receiver<io::Result<String>>| -> Result<String, String> {
        let remaining = deadline.saturating_duration_since(Instant::now());
        match output.recv_timeout(remaining) {
            Ok(text) => ctx(text, "read Git output"),
            Err(_) => Err(timed_out()),
        }
    };
    if !status.success() {
        let stderr = collect(stderr)?;
        return Err(format!(
            "git in {}: {}: {}",
            cwd.display(),
            status,
            stderr.trim()
        ));
    }
    let stdout = collect(stdout)?;
    Ok(stdout.strip_suffix('\n').unwrap_or(&stdout).to_owned())
}

fn drain(pipe: Option<impl Read + Send + 'static>) -> mpsc::Receiver<io::Result<String>> {
    let (sender, receiver) = mpsc::channel();
    thread::spawn(move || {
        let mut text = String::new();
        let result = match pipe {
            Some(mut pipe) => pipe.read_to_string(&mut text).map(|_| text),
            None => Ok(text),
        };
        let _ = sender.send(result);
    });
    receiver
}

fn stop_process(pid: i32, grace_period: Duration, output: &ServiceOutput) -> Result<(), String> {
    output.info(("devhost", pid), "Sending SIGTERM...");
    match send_unix_signal(pid, libc::SIGTERM) {
        Ok(()) => {}
        Err(error) if error.raw_os_error() == Some(libc::ESRCH) => {
            output.info(("devhost", pid), "Process already stopped.");
            return Ok(());
        }
        Err(error) => return Err(format!("signal process {pid} with SIGTERM: {error}")),
    }

    let deadline = Instant::now() + grace_period;
    while Instant::now() < deadline {
        if !procid::is_process_alive(pid) {
            output.info(("devhost", pid), "Process stopped cleanly.");
            return Ok(());
        }
        thread::sleep(Duration::from_millis(100));
    }

    output.warn(
        ("devhost", pid),
        "Process did not stop in time. Sending SIGKILL...",
    );
    match send_unix_signal(pid, libc::SIGKILL) {
        Ok(()) => {}
        Err(error) if error.raw_os_error() == Some(libc::ESRCH) => {
            output.info(("devhost", pid), "Process already stopped.");
            return Ok(());
        }
        Err(error) => return Err(format!("kill process {pid}: {error}")),
    }

    for _ in 0..10 {
        if !procid::is_process_alive(pid) {
            output.info(("devhost", pid), "Process terminated.");
            return Ok(());
        }
        thread::sleep(Duration::from_millis(100));
    }
    Err(format!("failed to terminate process {pid} after SIGKILL"))
}

fn send_unix_signal(pid: i32, sig: i32) -> std::io::Result<()> {
    #[cfg(unix)]
    {
        // SAFETY: libc::kill sends a POSIX signal to the given PID.
        let rc = unsafe { libc::kill(pid, sig) };
        if rc == 0 {
            Ok(())
        } else {
            Err(std::io::Error::last_os_error())
        }
    }
    #[cfg(not(unix))]
    {
        let _ = (pid, sig);
        Err(std::io::Error::new(
            std::io::ErrorKind::Unsupported,
            "signals are not supported on this platform",
        ))
    }
}

#[cfg(test)]
mod tests {
    use std::{
        io::{self, Write},
        sync::{Arc, Mutex},
    };

    use cli_command_kit::Mode;

    use super::*;

    #[test]
    fn run_git_drains_large_output_reports_failures_and_bounds_held_pipes() {
        let root = tempfile::tempdir().unwrap();
        let repository = root.path();
        run_git(repository, &["init", "-q"]).unwrap();
        // Larger than a pipe's capacity, so Git blocks unless output is drained.
        let large = "x".repeat(1 << 20);
        fs::write(repository.join("large"), &large).unwrap();
        let blob = run_git(repository, &["hash-object", "-w", "large"]).unwrap();
        assert_eq!(
            run_git(repository, &["cat-file", "-p", &blob]).unwrap(),
            large
        );

        let error = run_git(repository, &["cat-file", "-p", "missing"]).unwrap_err();
        assert!(error.contains("missing"), "{error}");

        // A command that cannot finish in time; a fast one may exit before the
        // first check, which correctly returns its result.
        let slow_pid = repository.join("slow.pid");
        // Git may be killed before its shell starts, so the sleep is short and
        // stopped early when it did start.
        let slow = format!(
            "alias.slow=!echo $$ > '{}'; exec sleep 2",
            slow_pid.display()
        );
        let error =
            run_git_with_timeout(repository, &["-c", &slow, "slow"], Duration::ZERO).unwrap_err();
        assert_eq!(error, format!("git in {}: timed out", repository.display()));
        let started = Instant::now();
        while started.elapsed() < Duration::from_secs(2) {
            if let Some(pid) = fs::read_to_string(&slow_pid)
                .ok()
                .and_then(|text| text.trim().parse::<i32>().ok())
            {
                // SAFETY: the PID belongs to the sleep this test just started.
                unsafe { libc::kill(pid, libc::SIGKILL) };
                break;
            }
            thread::sleep(Duration::from_millis(20));
        }

        // A descendant that keeps stdout open must not hold the caller past the deadline.
        let pid_file = repository.join("held.pid");
        let alias = format!("alias.hold=!sleep 30 & echo $! > '{}'", pid_file.display());
        let started = Instant::now();
        let error =
            run_git_with_timeout(repository, &["-c", &alias, "hold"], Duration::from_secs(1))
                .unwrap_err();
        // On a loaded host the shell can write the PID after the deadline passed.
        let deadline = Instant::now() + Duration::from_secs(10);
        let pid: i32 = loop {
            if let Some(pid) = fs::read_to_string(&pid_file)
                .ok()
                .and_then(|text| text.trim().parse().ok())
            {
                break pid;
            }
            assert!(
                Instant::now() < deadline,
                "the held sleep never wrote its PID"
            );
            thread::sleep(Duration::from_millis(20));
        };
        // SAFETY: the PID belongs to the sleep this test just started.
        unsafe { libc::kill(pid, libc::SIGKILL) };
        assert_eq!(error, format!("git in {}: timed out", repository.display()));
        assert!(started.elapsed() < Duration::from_secs(10));
    }

    #[derive(Clone, Default)]
    struct SharedBuf(Arc<Mutex<Vec<u8>>>);

    impl Write for SharedBuf {
        fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
            self.0.lock().unwrap().extend_from_slice(buf);
            Ok(buf.len())
        }
        fn flush(&mut self) -> io::Result<()> {
            Ok(())
        }
    }

    #[test]
    fn stops_graceful_and_stubborn_processes_and_handles_worktrees() {
        let fixture = tempfile::tempdir().unwrap();
        let caddy_dir = fixture.path().join("caddy");
        let manifest = fixture.path().join("devhost.toml");
        fs::write(&manifest, "name = 'demo'\n").unwrap();

        let out = SharedBuf::default();
        let err = SharedBuf::default();
        let output = ServiceOutput::new(
            Mode::Agent,
            Box::new(out.clone()),
            Box::new(err.clone()),
            &["devhost"],
        );

        // No active stack.
        stop_stack(
            &StopStackOptions {
                manifest_path: manifest.clone(),
                worktrees: false,
                grace_period: Some(Duration::from_millis(500)),
            },
            &caddy_dir,
            &output,
        )
        .unwrap();
        assert!(
            String::from_utf8(out.0.lock().unwrap().clone())
                .unwrap()
                .contains("No active devhost stack process found for manifest:")
        );

        // --worktrees outside git repo fails.
        let wt_err = stop_stack(
            &StopStackOptions {
                manifest_path: manifest.clone(),
                worktrees: true,
                grace_period: Some(Duration::from_millis(500)),
            },
            &caddy_dir,
            &output,
        )
        .unwrap_err();
        assert!(
            wt_err.contains(
                "--worktrees requires the selected manifest to be inside a Git repository"
            )
        );

        // Stop a stubborn process that ignores SIGTERM -> escalates to SIGKILL.
        let mut stubborn = Command::new("sh")
            .args(["-c", "trap '' TERM; sleep 30"])
            .spawn()
            .unwrap();
        let pid = stubborn.id() as i32;
        thread::sleep(Duration::from_millis(100));
        stop_process(pid, Duration::from_millis(200), &output).unwrap();
        let _ = stubborn.wait();
        assert!(
            String::from_utf8(out.0.lock().unwrap().clone())
                .unwrap()
                .contains("Sending SIGKILL...")
        );

        // Already-stopped PID reports ESRCH gracefully; empty repo with --worktrees in git repo says no active stack.
        stop_process(i32::MAX, Duration::from_millis(50), &output).unwrap();
        assert!(
            String::from_utf8(out.0.lock().unwrap().clone())
                .unwrap()
                .contains("already stopped.")
        );

        let git_repo = fixture.path().join("git-repo");
        fs::create_dir_all(&git_repo).unwrap();
        assert!(
            Command::new("git")
                .args(["-C", git_repo.to_str().unwrap(), "init"])
                .status()
                .unwrap()
                .success()
        );
        let git_manifest = git_repo.join("devhost.toml");
        fs::write(&git_manifest, "name = 'g'\n").unwrap();
        stop_stack(
            &StopStackOptions {
                manifest_path: git_manifest,
                worktrees: true,
                grace_period: Some(Duration::from_millis(50)),
            },
            &caddy_dir,
            &output,
        )
        .unwrap();
        assert!(
            String::from_utf8(out.0.lock().unwrap().clone())
                .unwrap()
                .contains("No active devhost stack process found in the Git repository")
        );
    }
}
