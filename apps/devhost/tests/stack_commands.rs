#![cfg(any(target_os = "linux", target_os = "macos"))]

#[path = "support/log_buffer.rs"]
mod log_buffer;
use log_buffer::LogBuffer;
use std::{
    fs::{self, File, OpenOptions},
    net::TcpListener,
    os::unix::{
        fs::{PermissionsExt, symlink},
        process::CommandExt,
    },
    path::{Path, PathBuf},
    process::{Child, Command, Output, Stdio},
    thread,
    time::{Duration, Instant},
};

use cli_command_kit::Mode;
use devhost::{
    caddy::{
        self,
        stacks::{read_live_stack_owners, read_live_stacks},
    },
    config::CaddySettings,
    procid,
};
use serde_json::{Value, json};

#[path = "support/ports.rs"]
mod fixture_ports;

#[path = "stack_commands/agents.rs"]
mod agents;
#[path = "stack_commands/caddy.rs"]
mod caddy_commands;
#[path = "stack_commands/chat.rs"]
mod chat;
#[path = "stack_commands/config.rs"]
mod config;
#[path = "stack_commands/control.rs"]
mod control;
#[path = "stack_commands/documents.rs"]
mod documents;
#[path = "stack_commands/files.rs"]
mod files;
#[path = "stack_commands/health.rs"]
mod health;
#[path = "stack_commands/info.rs"]
mod info;
#[path = "stack_commands/lifecycle.rs"]
mod lifecycle;
#[path = "stack_commands/manifest.rs"]
mod manifest;
#[path = "stack_commands/ports.rs"]
mod ports;
#[path = "stack_commands/processes.rs"]
mod processes;
#[path = "stack_commands/proxy.rs"]
mod proxy;
#[path = "stack_commands/recovery.rs"]
mod recovery;
#[path = "stack_commands/serve.rs"]
mod serve;
#[path = "stack_commands/worktrees.rs"]
mod worktrees;

fn binary() -> PathBuf {
    std::env::var_os("DEVHOST_STACK_TEST_BINARY")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(env!("CARGO_BIN_EXE_devhost")))
}

#[track_caller]
fn wait_until(mut ready: impl FnMut() -> bool) {
    let deadline = Instant::now() + Duration::from_secs(15);
    while !ready() {
        assert!(Instant::now() < deadline, "condition did not become ready");
        thread::sleep(Duration::from_millis(20));
    }
}

struct Process(Child);
impl Drop for Process {
    fn drop(&mut self) {
        let pid = self.0.id() as i32;
        unsafe {
            libc::kill(-pid, libc::SIGTERM);
        }
        let deadline = Instant::now() + Duration::from_secs(3);
        while self.0.try_wait().ok().flatten().is_none() && Instant::now() < deadline {
            thread::sleep(Duration::from_millis(20));
        }
        unsafe {
            libc::kill(-pid, libc::SIGKILL);
        }
        let _ = self.0.wait();
    }
}

fn sleeper() -> Process {
    let mut command = Command::new("sleep");
    command
        .arg("300")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    unsafe {
        command.pre_exec(|| {
            if libc::setsid() < 0 {
                Err(std::io::Error::last_os_error())
            } else {
                Ok(())
            }
        });
    }
    Process(command.spawn().unwrap())
}

fn record(root: &Path, relative: &str, value: Value) {
    let path = root.join("caddy").join(relative);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, serde_json::to_vec(&value).unwrap()).unwrap();
}

fn run(root: &Path, cwd: &Path, agent: &str, args: &[&str]) -> Output {
    Command::new(binary())
        .args(args)
        .current_dir(cwd)
        .env("AGENT", agent)
        .env("DEVHOST_STATE_DIR", root)
        .env_remove("DEVHOST_MANIFEST")
        .output()
        .unwrap()
}

#[test]
fn list_and_find_all_owner_record_types_with_stable_raw_output() {
    let fixture = tempfile::tempdir().unwrap();
    let root = fixture.path();
    let process = sleeper();
    let pid = process.0.id();
    let manifest = root.join("project with spaces/devhost.toml");
    fs::create_dir_all(manifest.parent().unwrap()).unwrap();
    fs::write(&manifest, "name = 'demo'\n").unwrap();
    symlink(manifest.parent().unwrap(), root.join("alias")).unwrap();
    let mut owner =
        json!({"createdAt":"2026-11-23T00:00:00Z", "manifestPath":manifest, "ownerPid":pid});
    owner["stackName"] = json!("DemoStack");
    record(root, "stacks/one.json", owner.clone());
    owner["host"] = json!("Web.Localhost");
    record(root, "routes/.host-claims/one.json", owner.clone());
    owner["bindHost"] = json!("127.0.0.1");
    owner["port"] = json!(9234);
    record(root, "port-claims/one.json", owner.clone());
    owner["appBindHost"] = json!("127.0.0.1");
    owner["appPort"] = json!(9234);
    owner["path"] = json!("/");
    owner["serviceName"] = json!("web");
    record(root, "routes/.registrations/one.json", owner.clone());
    // A second manifest exists only in port claims; records are deduplicated
    // after filtering, and sorted by manifest then PID rather than record type.
    let second = root.join("aaa.toml");
    owner["manifestPath"] = json!(second);
    record(root, "port-claims/two.json", owner.clone());
    owner["ownerStartIdentity"] = json!("reused-pid");
    owner["manifestPath"] = json!(root.join("stale.toml"));
    record(root, "port-claims/stale.json", owner);
    let all = format!(
        "{pid}\t{}\n{pid}\t{}\n",
        second.display(),
        manifest.display()
    );
    let selected = format!("{pid}\t{}\n", manifest.display());
    for agent in ["0", "1"] {
        let output = run(root, root, agent, &["stack", "list"]);
        assert!(output.status.success(), "{:?}", output);
        assert_eq!(String::from_utf8(output.stdout).unwrap(), all);
        assert!(output.stderr.is_empty());
        for query in [
            "demoSTACK",
            "WEB.localhost",
            "https://WEB.localhost:443/path?q=x#frag",
            "alias/devhost.toml",
            "project with spaces",
            "http://user:pass@Web.Localhost/",
        ] {
            let output = run(root, root, agent, &["stack", "find", query]);
            assert!(output.status.success(), "{query}: {:?}", output);
            assert_eq!(
                String::from_utf8(output.stdout).unwrap(),
                selected,
                "{query}"
            );
            assert!(output.stderr.is_empty());
        }
        for query in ["missing", "https://missing.localhost/"] {
            let output = run(root, root, agent, &["stack", "find", query]);
            assert!(output.status.success());
            assert!(output.stdout.is_empty());
            assert!(output.stderr.is_empty());
        }
        for (query, diagnostic) in [
            ("  ", "stack query must not be empty"),
            (
                "ftp://web.localhost",
                "stack query must be an HTTP(S) URL, hostname, or name",
            ),
            (
                "http://[invalid",
                "stack query must be an HTTP(S) URL, hostname, or name",
            ),
        ] {
            let output = run(root, root, agent, &["stack", "find", query]);
            assert!(!output.status.success());
            assert!(String::from_utf8_lossy(&output.stderr).contains(diagnostic));
            assert!(output.stdout.is_empty());
        }
    }
    assert_eq!(
        read_live_stack_owners(&root.join("caddy")).unwrap().len(),
        2
    );
    fs::write(root.join("caddy/stacks/one.json"), "invalid JSON").unwrap();
    for agent in ["0", "1"] {
        for args in [vec!["stack", "list"], vec!["stack", "find", "demo"]] {
            let output = run(root, root, agent, &args);
            assert!(!output.status.success());
            assert!(output.stdout.is_empty());
            // JSON parser wording differs; both must identify the bad record.
            assert!(
                String::from_utf8_lossy(&output.stderr).contains("one.json"),
                "{output:?}"
            );
        }
    }
}

struct Runtime {
    root: tempfile::TempDir,
    settings: CaddySettings,
    config: PathBuf,
}

impl Runtime {
    fn start() -> Self {
        // Serialize allocation through Caddy's bind and retain prior choices.
        static PORTS: std::sync::OnceLock<std::sync::Mutex<std::collections::BTreeSet<u16>>> =
            std::sync::OnceLock::new();
        // The set stays valid when a start panics, so one failed test must not fail every later one.
        let mut allocated = PORTS
            .get_or_init(Default::default)
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let root = tempfile::tempdir().unwrap();
        let listeners: Vec<_> = (0..3)
            .map(|_| {
                loop {
                    let listener = fixture_ports::reserve_listener();
                    if allocated.insert(listener.local_addr().unwrap().port()) {
                        break listener;
                    }
                }
            })
            .collect();
        let ports: Vec<_> = listeners
            .iter()
            .map(|listener| listener.local_addr().unwrap().port())
            .collect();
        let settings = CaddySettings {
            admin_address: format!("127.0.0.1:{}", ports[0]),
            bind_host: "127.0.0.1".to_owned(),
            http_enabled: true,
            http_port: ports[1],
            https_port: ports[2],
            stack_directory_host: String::new(),
            stack_directory_allow_remote: false,
            cdn_cache: false,
        };
        drop(listeners);
        let config = root.path().join("config");
        fs::create_dir(&config).unwrap();
        fs::write(config.join("config.toml"), format!("[caddy]\nadminAddress = {:?}\nbindHost = '127.0.0.1'\nhttp = true\nhttpPort = {}\nhttpsPort = {}\n", settings.admin_address, settings.http_port, settings.https_port)).unwrap();
        let runtime = Self {
            root,
            settings,
            config,
        };
        let startup = LogBuffer::new();
        caddy::start_in_directory(
            &runtime.state().join("caddy"),
            &runtime.settings,
            &startup.output(Mode::Agent),
            true,
        )
        .unwrap_or_else(|error| {
            panic!(
                "{error:?}\n{}\n{}",
                startup.text(),
                fs::read_to_string(runtime.state().join("caddy/caddy.stderr.log"))
                    .unwrap_or_default()
            )
        });
        drop(allocated);
        runtime
    }

    fn state(&self) -> PathBuf {
        self.root.path().join("state")
    }
    fn command(&self) -> Command {
        let mut command = Command::new(binary());
        command
            .env("AGENT", "1")
            .env("DEVHOST_STATE_DIR", self.state())
            .env("DEVHOST_CONFIG_DIR", &self.config)
            .env_remove("DEVHOST_MANIFEST");
        command
    }

    fn start_stack(&self, name: &str, detach: bool) -> (PathBuf, Option<Process>) {
        let project = self.root.path().join(name);
        fs::create_dir_all(project.join("nested/deep")).unwrap();
        fs::write(project.join("devhost.toml"), format!("name = {name:?}\n[services.worker]\ncommand = ['sh', '-c', 'printf \"%s\\n\" \"$STACK_TEST_TOKEN\" >> launches; exec sleep 300']\nhealth.process = true\n")).unwrap();
        let mut command = self.command();
        command
            .current_dir(&project)
            .args(["start", "--local"])
            .env("STACK_TEST_TOKEN", format!("token-{name}"));
        let process = if detach {
            let output = command.arg("--detach").output().unwrap();
            assert!(output.status.success(), "{:?}", output);
            None
        } else {
            let log = OpenOptions::new()
                .create_new(true)
                .write(true)
                .open(project.join("original.log"))
                .unwrap();
            command
                .stdin(Stdio::null())
                .stdout(log.try_clone().unwrap())
                .stderr(log);
            unsafe {
                command.pre_exec(|| {
                    if libc::setsid() < 0 {
                        Err(std::io::Error::last_os_error())
                    } else {
                        Ok(())
                    }
                });
            }
            Some(Process(command.spawn().unwrap()))
        };
        let deadline = Instant::now() + Duration::from_secs(15);
        while !fs::read_to_string(project.join("launches"))
            .unwrap_or_default()
            .contains(&format!("token-{name}"))
        {
            assert!(
                Instant::now() < deadline,
                "stack did not launch: {}",
                fs::read_to_string(project.join("original.log")).unwrap_or_default()
            );
            thread::sleep(Duration::from_millis(20));
        }
        wait_until(|| {
            read_live_stacks(&self.state().join("caddy"))
                .unwrap()
                .iter()
                .any(|stack| stack.name == name && stack.control_port > 0)
        });
        (project, process)
    }

    fn start_serve(&self) -> Process {
        let directory = self.root.path().join("served files");
        fs::create_dir(&directory).unwrap();
        fs::write(directory.join("index.html"), "preserved serve session").unwrap();
        let log = OpenOptions::new()
            .create_new(true)
            .write(true)
            .open(directory.join("serve.log"))
            .unwrap();
        let mut command = self.command();
        command
            .current_dir(&directory)
            .args(["serve", "--domain", "restart-serve.localhost"])
            .stdin(Stdio::null())
            .stdout(log.try_clone().unwrap())
            .stderr(log);
        // SAFETY: setsid is async-signal-safe and establishes fixture ownership.
        unsafe {
            command.pre_exec(|| {
                if libc::setsid() < 0 {
                    Err(std::io::Error::last_os_error())
                } else {
                    Ok(())
                }
            });
        }
        let child = Process(command.spawn().unwrap());
        wait_until(|| {
            read_live_stacks(&self.state().join("caddy"))
                .unwrap()
                .iter()
                .any(|stack| {
                    stack.name == "serve-restart-serve.localhost" && stack.control_port > 0
                })
        });
        child
    }

    fn serve_response(&self) -> Option<String> {
        ureq::get(format!("http://127.0.0.1:{}/", self.settings.http_port))
            .header("Host", "restart-serve.localhost")
            .call()
            .ok()?
            .body_mut()
            .read_to_string()
            .ok()
    }
}

impl Drop for Runtime {
    fn drop(&mut self) {
        let caddy = self.state().join("caddy");
        if let Ok(stacks) = read_live_stacks(&caddy) {
            for stack in &stacks {
                if stack.is_alive() {
                    unsafe {
                        libc::kill(stack.pid, libc::SIGTERM);
                    }
                }
            }
            let deadline = Instant::now() + Duration::from_secs(5);
            while stacks.iter().any(|stack| stack.is_alive()) && Instant::now() < deadline {
                thread::sleep(Duration::from_millis(20));
            }
            for stack in stacks {
                if stack.is_alive() {
                    unsafe {
                        libc::kill(-stack.pid, libc::SIGKILL);
                    }
                }
            }
        }
        let _ = caddy::stop_in_directory(
            &caddy,
            &self.settings,
            &LogBuffer::new().output(Mode::Agent),
        );
    }
}

#[test]
fn restart_preserves_foreground_and_detached_launches_and_isolates_projects() {
    let runtime = Runtime::start();
    let (project, mut foreground_client) = runtime.start_stack("foreground", false);
    let (other, _) = runtime.start_stack("detached", true);
    let caddy = runtime.state().join("caddy");
    let original = read_live_stacks(&caddy).unwrap();
    let foreground = original
        .iter()
        .find(|stack| stack.name == "foreground")
        .unwrap();
    let detached = original
        .iter()
        .find(|stack| stack.name == "detached")
        .unwrap();
    assert_eq!(foreground.pid, detached.pid);
    assert_ne!(foreground.stack_id, detached.stack_id);
    let output = runtime
        .command()
        .current_dir(project.join("nested/deep"))
        .args(["stack", "restart"])
        .output()
        .unwrap();
    assert!(output.status.success(), "{:?}", output);
    assert!(String::from_utf8_lossy(&output.stdout).contains("services may still be starting"));
    wait_until(|| {
        fs::read_to_string(project.join("launches"))
            .unwrap()
            .lines()
            .count()
            == 2
    });
    assert_eq!(
        fs::read_to_string(project.join("launches")).unwrap(),
        "token-foreground\ntoken-foreground\n"
    );
    if let Some(client) = foreground_client.as_mut() {
        wait_until(|| client.0.try_wait().unwrap().is_some());
    }
    let after_first = read_live_stacks(&caddy).unwrap();
    let restarted_foreground = after_first
        .iter()
        .find(|stack| stack.name == "foreground")
        .unwrap();
    assert_ne!(restarted_foreground.stack_id, foreground.stack_id);
    assert_eq!(restarted_foreground.pid, detached.pid);
    let still_detached = after_first
        .iter()
        .find(|stack| stack.name == "detached")
        .unwrap();
    assert_eq!(still_detached.stack_id, detached.stack_id);
    assert!(detached.is_alive());
    assert_eq!(
        fs::read_to_string(other.join("launches"))
            .unwrap()
            .lines()
            .count(),
        1
    );
    let output = runtime
        .command()
        .current_dir(&other)
        .args(["stack", "restart", "-m", "devhost.toml"])
        .output()
        .unwrap();
    assert!(output.status.success(), "{:?}", output);
    wait_until(|| {
        fs::read_to_string(other.join("launches"))
            .unwrap()
            .lines()
            .count()
            == 2
    });
    let replacements = read_live_stacks(&caddy).unwrap();
    let replacement = replacements
        .iter()
        .find(|stack| stack.name == "detached")
        .unwrap();
    assert_eq!(replacement.pid, detached.pid);
    assert_ne!(replacement.stack_id, detached.stack_id);
    assert!(replacement.log_path.contains("/restart-"));
    assert_eq!(
        fs::metadata(runtime.state().join("restart.lock"))
            .unwrap()
            .permissions()
            .mode()
            & 0o777,
        0o600
    );
    for entry in fs::read_dir(runtime.state())
        .unwrap()
        .flatten()
        .filter(|entry| {
            entry
                .file_name()
                .as_encoded_bytes()
                .starts_with(b"restart-")
        })
    {
        assert_eq!(
            entry.metadata().unwrap().permissions().mode() & 0o777,
            0o700
        );
        for file in fs::read_dir(entry.path()).unwrap().flatten() {
            assert_eq!(file.metadata().unwrap().permissions().mode() & 0o777, 0o600);
            assert!(
                !fs::read_to_string(file.path())
                    .unwrap()
                    .contains("STACK_TEST_TOKEN=")
            );
        }
    }
}

#[test]
fn restart_all_resolves_current_project_instead_of_global_state() {
    let runtime = Runtime::start();
    let (project, _one) = runtime.start_stack("one", false);
    let (_other, _two) = runtime.start_stack("two", false);
    let before = read_live_stacks(&runtime.state().join("caddy")).unwrap();
    let other = before.iter().find(|stack| stack.name == "two").unwrap();
    let output = runtime
        .command()
        .current_dir(project.join("nested"))
        .args(["stack", "restart", "--all"])
        .output()
        .unwrap();
    assert!(output.status.success(), "{:?}", output);
    assert!(other.is_alive());
    let output = runtime
        .command()
        .current_dir(runtime.root.path())
        .args(["stack", "restart", "--all"])
        .output()
        .unwrap();
    assert!(!output.status.success());
    assert!(other.is_alive());
}

#[test]
fn global_restart_works_outside_a_project_and_preserves_serve_sessions() {
    let runtime = Runtime::start();
    let (one, _first) = runtime.start_stack("one", false);
    let (two, _second) = runtime.start_stack("two", false);
    let _serve = runtime.start_serve();
    wait_until(|| runtime.serve_response().as_deref() == Some("preserved serve session"));
    let caddy = runtime.state().join("caddy");
    let before = read_live_stacks(&caddy).unwrap();
    assert_eq!(before.len(), 3);
    let args = ["restart"];
    let output = runtime
        .command()
        .current_dir(runtime.root.path())
        .args(args)
        .output()
        .unwrap();
    assert!(output.status.success(), "{:?}", output);
    wait_until(|| {
        [&one, &two].iter().all(|project| {
            fs::read_to_string(project.join("launches"))
                .unwrap_or_default()
                .lines()
                .count()
                == 2
        })
    });
    wait_until(|| runtime.serve_response().as_deref() == Some("preserved serve session"));
    let after = read_live_stacks(&caddy).unwrap();
    assert_eq!(after.len(), 3);
    assert_eq!(after[0].pid, after[1].pid);
    assert_eq!(after[1].pid, after[2].pid);
    for stack in &before {
        // The restart returns after 3 seconds even if the old supervisor is still exiting.
        wait_until(|| !stack.is_alive());
        let replacement = after
            .iter()
            .find(|replacement| replacement.name == stack.name)
            .unwrap();
        assert_ne!(replacement.pid, stack.pid);
        assert_ne!(replacement.stack_id, stack.stack_id);
        assert!(replacement.control_port > 0);
    }
}

#[test]
fn global_restart_preserves_an_unavailable_file_root_and_replaces_healthy_sessions() {
    let runtime = Runtime::start();
    let (healthy, _healthy) = runtime.start_stack("healthy", false);
    let files = runtime.root.path().join("file root");
    fs::create_dir(&files).unwrap();
    fs::write(files.join("index.html"), "retained file root").unwrap();
    let log = File::create(runtime.root.path().join("files.log")).unwrap();
    let mut command = runtime.command();
    command
        .current_dir(runtime.root.path())
        .args(["serve", "--dir"])
        .arg(&files)
        .args(["--domain", "retained.localhost"])
        .stdin(Stdio::null())
        .stdout(log.try_clone().unwrap())
        .stderr(log);
    // SAFETY: the fixture owns this child and its new session.
    unsafe {
        command.pre_exec(|| {
            if libc::setsid() < 0 {
                Err(std::io::Error::last_os_error())
            } else {
                Ok(())
            }
        });
    }
    let _files = Process(command.spawn().unwrap());
    let response = || {
        ureq::get(format!("http://127.0.0.1:{}/", runtime.settings.http_port))
            .header("Host", "retained.localhost")
            .call()
            .ok()?
            .body_mut()
            .read_to_string()
            .ok()
    };
    wait_until(|| response().as_deref() == Some("retained file root"));
    let caddy = runtime.state().join("caddy");
    let before = read_live_stacks(&caddy).unwrap();
    let file_session = before
        .iter()
        .find(|stack| stack.manifest_path.is_empty())
        .unwrap();
    fs::rename(&files, runtime.root.path().join("moved files")).unwrap();
    assert_eq!(response().as_deref(), Some("retained file root"));
    let output = runtime
        .command()
        .current_dir(runtime.root.path())
        .arg("restart")
        .output()
        .unwrap();
    assert!(!output.status.success(), "{output:?}");
    assert!(
        file_session.is_alive(),
        "restart stopped the pinned file root: {output:?}"
    );
    let error = String::from_utf8_lossy(&output.stderr);
    assert!(
        error.contains("left running") && error.contains(files.to_str().unwrap()),
        "{error}"
    );
    wait_until(|| {
        fs::read_to_string(healthy.join("launches"))
            .unwrap()
            .lines()
            .count()
            == 2
    });
    assert_eq!(response().as_deref(), Some("retained file root"));
    let after = read_live_stacks(&caddy).unwrap();
    assert_eq!(after.len(), 2);
    let before_healthy = before
        .iter()
        .find(|stack| !stack.manifest_path.is_empty())
        .unwrap();
    let after_healthy = after
        .iter()
        .find(|stack| !stack.manifest_path.is_empty())
        .unwrap();
    assert_ne!(after_healthy.pid, before_healthy.pid);
    assert_ne!(after_healthy.pid, file_session.pid);
    assert_ne!(after_healthy.stack_id, before_healthy.stack_id);
    assert!(
        after
            .iter()
            .any(|stack| stack.pid == file_session.pid && stack.stack_id == file_session.stack_id)
    );
}

#[test]
fn global_restart_capture_failure_preserves_every_live_owner_and_removes_partial_logs() {
    let runtime = Runtime::start();
    let (healthy, _healthy) = runtime.start_stack("capture-healthy", false);
    let _serve = runtime.start_serve();
    wait_until(|| runtime.serve_response().as_deref() == Some("preserved serve session"));
    let sentinel = sleeper();
    record(
        &runtime.state(),
        "stacks/capture-sentinel.json",
        json!({
            "stackName":"z-capture-sentinel",
            "manifestPath":runtime.root.path().join("sentinel/devhost.toml"),
            "ownerPid":sentinel.0.id(),
            "createdAt":"2026-11-24T00:00:00Z"
        }),
    );
    let caddy = runtime.state().join("caddy");
    let before = read_live_stacks(&caddy).unwrap();
    assert_eq!(before.len(), 3);
    let output = runtime
        .command()
        .current_dir(runtime.root.path())
        .arg("restart")
        .output()
        .unwrap();
    assert!(!output.status.success(), "{output:?}");
    let error = String::from_utf8_lossy(&output.stderr);
    assert!(error.contains("no stacks were stopped"), "{error}");
    assert!(
        error.contains("expected a devhost start or serve process"),
        "{error}"
    );
    assert!(before.iter().all(|stack| stack.is_alive()));
    assert_eq!(read_live_stacks(&caddy).unwrap(), before);
    assert_eq!(
        fs::read_to_string(healthy.join("launches"))
            .unwrap()
            .lines()
            .count(),
        1
    );
    assert_eq!(
        runtime.serve_response().as_deref(),
        Some("preserved serve session")
    );
    assert!(!fs::read_dir(runtime.state()).unwrap().any(|entry| {
        entry
            .unwrap()
            .file_name()
            .as_encoded_bytes()
            .starts_with(b"restart-")
    }));
    // Remove synthetic metadata before the sentinel's RAII guard joins it.
    fs::remove_file(caddy.join("stacks/capture-sentinel.json")).unwrap();
}

#[test]
fn global_restart_retires_deleted_launch_directories_and_restarts_healthy_stacks() {
    let runtime = Runtime::start();
    let (healthy, _healthy) = runtime.start_stack("healthy", false);
    let (removed, _removed) = runtime.start_stack("removed", false);
    let _serve = runtime.start_serve();
    let caddy = runtime.state().join("caddy");
    let before = read_live_stacks(&caddy).unwrap();
    assert_eq!(before.len(), 3);
    fs::remove_dir_all(&removed).unwrap();
    fs::remove_dir_all(runtime.root.path().join("served files")).unwrap();

    // A project-specific capture failure still aborts before stopping anything.
    let output = runtime
        .command()
        .current_dir(runtime.root.path())
        .args(["stack", "restart", "--manifest"])
        .arg(removed.join("devhost.toml"))
        .output()
        .unwrap();
    assert!(!output.status.success(), "{output:?}");
    assert!(before.iter().all(|stack| stack.is_alive()));

    let output = runtime
        .command()
        .current_dir(runtime.root.path())
        .arg("restart")
        .output()
        .unwrap();
    assert!(output.status.success(), "{output:?}");
    let stdout = String::from_utf8_lossy(&output.stdout);
    for stack in before.iter().filter(|stack| stack.name != "healthy") {
        // Manifest stacks name their project directory; serve sessions have none.
        let location = Path::new(&stack.manifest_path)
            .parent()
            .filter(|_| !stack.manifest_path.is_empty())
            .map(|directory| format!(" in {}", directory.display()))
            .unwrap_or_default();
        assert!(
            stdout.contains(&format!(
                "[{}:{}] INFO devhost [{}] · Stopped{location} because its launch directory was removed.",
                stack.name, stack.pid, stack.version
            )),
            "{stdout}"
        );
    }
    wait_until(|| {
        fs::read_to_string(healthy.join("launches"))
            .unwrap()
            .lines()
            .count()
            == 2
    });
    // The restart returns after 3 seconds even if the old supervisor is still exiting.
    wait_until(|| before.iter().all(|stack| !stack.is_alive()));
    let after = read_live_stacks(&caddy).unwrap();
    assert_eq!(after.len(), 1);
    assert_eq!(after[0].name, "healthy");
    assert!(after[0].control_port > 0);
}
