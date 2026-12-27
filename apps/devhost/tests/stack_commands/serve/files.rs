use super::*;
use std::{
    io::{Read, Write},
    net::{SocketAddr, TcpStream},
};

fn file_clients(runtime: &Runtime, host: &str) -> (SocketAddr, Vec<TcpStream>) {
    let registration = fs::read_dir(runtime.state().join("caddy/routes/.registrations"))
        .unwrap()
        .map(|entry| entry.unwrap().path())
        .filter(|path| {
            path.extension()
                .is_some_and(|extension| extension == "json")
        })
        .map(|path| serde_json::from_slice::<Value>(&fs::read(path).unwrap()).unwrap())
        .find(|record| record["host"] == host)
        .unwrap();
    let address: SocketAddr = format!("127.0.0.1:{}", registration["appPort"])
        .parse()
        .unwrap();
    let mut clients: Vec<_> = (0..3)
        .map(|_| {
            let client = TcpStream::connect(address).unwrap();
            client
                .set_read_timeout(Some(Duration::from_secs(2)))
                .unwrap();
            client
                .set_write_timeout(Some(Duration::from_secs(2)))
                .unwrap();
            client
        })
        .collect();
    clients[1].write_all(b"GET / HTTP/1.1\r\nHost:").unwrap();
    clients[2]
        .write_all(b"GET / HTTP/1.1\r\nHost: localhost\r\n\r\n")
        .unwrap();
    let mut response = Vec::new();
    while !response.ends_with(b"first standalone document") {
        let mut bytes = [0; 4096];
        let count = clients[2].read(&mut bytes).unwrap();
        assert_ne!(count, 0, "persistent response ended before its file body");
        response.extend_from_slice(&bytes[..count]);
    }
    assert!(response.starts_with(b"HTTP/1.1 200"));
    (address, clients)
}

fn released_file_listener(address: SocketAddr, clients: Vec<TcpStream>) {
    for mut client in clients {
        match client.read(&mut [0]) {
            Ok(0) => {}
            Err(error)
                if matches!(
                    error.kind(),
                    std::io::ErrorKind::ConnectionReset | std::io::ErrorKind::ConnectionAborted
                ) => {}
            result => panic!("stopped file session retained a client: {result:?}"),
        }
    }
    let replacement =
        socket2::Socket::new(socket2::Domain::IPV4, socket2::Type::STREAM, None).unwrap();
    replacement.set_reuse_address(true).unwrap();
    replacement.bind(&address.into()).unwrap();
    replacement.listen(1).unwrap();
    assert!(TcpListener::bind(address).is_err());
}

fn spawn(runtime: &Runtime, directory: &Path, arguments: &[&str], log_name: &str) -> Process {
    let log = fs::File::create(directory.join(log_name)).unwrap();
    let mut command = runtime.command();
    command
        .current_dir(directory)
        .env("DEVHOST_MANIFEST", directory.join("invalid-override.toml"))
        .args(arguments)
        .stdin(Stdio::null())
        .stdout(log.try_clone().unwrap())
        .stderr(log);
    // SAFETY: setsid is async-signal-safe and isolates this fixture's child group.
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

fn stop(runtime: &Runtime, host: &str, process: &mut Process) {
    let output = runtime
        .command()
        .env("DEVHOST_MANIFEST", "/missing-standalone-manifest.toml")
        .args(["stop", "--session", &format!("serve-{host}")])
        .output()
        .unwrap();
    assert!(output.status.success(), "{output:?}");
    wait_until(|| process.0.try_wait().unwrap().is_some());
}

fn live(runtime: &Runtime, host: &str) -> caddy::stacks::LiveStack {
    let mut selected = None;
    wait_until(|| {
        selected = read_live_stacks(&runtime.state().join("caddy"))
            .unwrap()
            .into_iter()
            .find(|stack| stack.name == format!("serve-{host}") && stack.control_port > 0);
        selected.is_some()
    });
    let selected = selected.unwrap();
    assert!(selected.manifest_path.is_empty());
    assert!(!selected.remote);
    selected
}

#[test]
fn file_sessions_bypass_invalid_manifests_and_preserve_concurrent_host_owners() {
    let runtime = Runtime::start();
    let project = runtime.root.path().join("standalone files");
    fs::create_dir_all(project.join("first")).unwrap();
    fs::create_dir(project.join("second")).unwrap();
    fs::write(project.join("devhost.toml"), "invalid=[").unwrap();
    fs::write(project.join("invalid-override.toml"), "also-invalid=[").unwrap();
    fs::write(
        project.join("first/index.html"),
        "first standalone document",
    )
    .unwrap();
    fs::write(
        project.join("second/index.html"),
        "second standalone document",
    )
    .unwrap();
    let caddy_pid = fs::read_to_string(runtime.state().join("caddy/caddy.pid")).unwrap();
    let first_host = "standalone-first.localhost";
    let second_host = "standalone-second.localhost";
    let mut first = spawn(
        &runtime,
        &project,
        &["serve", "-d", first_host, "--dir", "first"],
        "first.log",
    );
    let mut second = spawn(
        &runtime,
        &project.join("second"),
        &["serve", "--domain", second_host],
        "second.log",
    );
    wait_until(|| response(&runtime, first_host).as_deref() == Some("first standalone document"));
    wait_until(|| response(&runtime, second_host).as_deref() == Some("second standalone document"));
    let first_owner = live(&runtime, first_host);
    let second_owner = live(&runtime, second_host);
    assert_eq!(first_owner.pid, second_owner.pid);
    assert_ne!(first_owner.stack_id, second_owner.stack_id);

    let rejected = runtime
        .command()
        .current_dir(&project)
        .args(["serve", "--domain", first_host, "--dir", "second"])
        .output()
        .unwrap();
    assert!(!rejected.status.success(), "{rejected:?}");
    assert!(
        String::from_utf8_lossy(&rejected.stdout).contains("already claimed")
            || String::from_utf8_lossy(&rejected.stderr).contains("already claimed"),
        "{rejected:?}"
    );
    assert_eq!(live(&runtime, first_host).pid, first_owner.pid);
    assert_eq!(live(&runtime, second_host).pid, second_owner.pid);
    assert_eq!(
        response(&runtime, first_host).as_deref(),
        Some("first standalone document")
    );
    assert_eq!(
        response(&runtime, second_host).as_deref(),
        Some("second standalone document")
    );
    assert_eq!(
        read_live_stacks(&runtime.state().join("caddy"))
            .unwrap()
            .len(),
        2
    );

    let (address, clients) = file_clients(&runtime, first_host);
    stop(&runtime, first_host, &mut first);
    released_file_listener(address, clients);
    assert!(
        !read_live_stacks(&runtime.state().join("caddy"))
            .unwrap()
            .iter()
            .any(|s| s.stack_id == first_owner.stack_id)
    );
    assert_ne!(
        response(&runtime, first_host).as_deref(),
        Some("first standalone document")
    );
    assert_eq!(
        response(&runtime, second_host).as_deref(),
        Some("second standalone document")
    );
    assert!(second_owner.is_alive());
    assert_eq!(
        fs::read_to_string(runtime.state().join("caddy/caddy.pid")).unwrap(),
        caddy_pid
    );
    fs::write(
        project.join("first/index.html"),
        "replacement standalone document",
    )
    .unwrap();
    let mut replacement = spawn(
        &runtime,
        &project,
        &["serve", "-d", first_host, "--dir", "first"],
        "replacement.log",
    );
    wait_until(|| {
        response(&runtime, first_host).as_deref() == Some("replacement standalone document")
    });
    let replacement_owner = live(&runtime, first_host);
    assert_eq!(replacement_owner.pid, second_owner.pid);
    assert_ne!(replacement_owner.stack_id, first_owner.stack_id);
    assert_eq!(live(&runtime, second_host).pid, second_owner.pid);
    assert_eq!(
        response(&runtime, second_host).as_deref(),
        Some("second standalone document")
    );
    stop(&runtime, first_host, &mut replacement);
    stop(&runtime, second_host, &mut second);
    assert!(
        read_live_stacks(&runtime.state().join("caddy"))
            .unwrap()
            .is_empty()
    );
    assert!(!second_owner.is_alive());
    assert_eq!(
        fs::read_to_string(runtime.state().join("caddy/caddy.pid")).unwrap(),
        caddy_pid
    );
}

#[test]
fn external_port_session_withdraws_only_its_route_and_preserves_the_backend() {
    let runtime = Runtime::start();
    let project = runtime.root.path().join("external standalone");
    fs::create_dir(&project).unwrap();
    fs::write(project.join("devhost.toml"), "invalid=[").unwrap();
    fs::write(project.join("invalid-override.toml"), "invalid=[").unwrap();
    fs::write(
        project.join("backend.py"),
        r#"import http.server, pathlib, socketserver
class Handler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.send_header('Content-Type', 'text/plain')
        self.end_headers()
        self.wfile.write(b'external standalone backend')
    def log_message(self, *args): pass
socketserver.TCPServer.allow_reuse_address = True
server = socketserver.TCPServer(('127.0.0.1', 0), Handler)
pathlib.Path('port.pending').write_text(str(server.server_address[1]))
pathlib.Path('port.pending').replace('port')
server.serve_forever()
"#,
    )
    .unwrap();
    let mut command = Command::new("python3");
    command
        .current_dir(&project)
        .arg("backend.py")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    // SAFETY: setsid is async-signal-safe and gives the backend its own owned group.
    unsafe {
        command.pre_exec(|| {
            if libc::setsid() < 0 {
                Err(std::io::Error::last_os_error())
            } else {
                Ok(())
            }
        });
    }
    let mut backend = Process(command.spawn().unwrap());
    wait_until(|| project.join("port").exists());
    let port = fs::read_to_string(project.join("port")).unwrap();
    let host = "external-standalone.localhost";
    let mut supervisor = spawn(
        &runtime,
        &project,
        &["serve", "-d", host, "-p", &port],
        "serve.log",
    );
    wait_until(|| response(&runtime, host).as_deref() == Some("external standalone backend"));
    let owner = live(&runtime, host);
    let caddy_pid = fs::read_to_string(runtime.state().join("caddy/caddy.pid")).unwrap();
    stop(&runtime, host, &mut supervisor);
    assert!(!owner.is_alive());
    assert!(backend.0.try_wait().unwrap().is_none());
    assert_ne!(
        response(&runtime, host).as_deref(),
        Some("external standalone backend")
    );
    let direct = ureq::Agent::config_builder()
        .proxy(None)
        .timeout_global(Some(Duration::from_secs(1)))
        .build()
        .new_agent()
        .get(format!("http://127.0.0.1:{port}/"))
        .call()
        .unwrap()
        .body_mut()
        .read_to_string()
        .unwrap();
    assert_eq!(direct, "external standalone backend");
    assert!(
        read_live_stacks(&runtime.state().join("caddy"))
            .unwrap()
            .is_empty()
    );
    assert_eq!(
        fs::read_to_string(runtime.state().join("caddy/caddy.pid")).unwrap(),
        caddy_pid
    );
    let backend_pid = backend.0.id() as i32;
    drop(backend);
    assert!(!procid::is_process_alive(backend_pid));
}

#[test]
fn relative_config_directory_starts_at_the_directory_serve_runs_in() {
    let mut runtime = Runtime::start();
    let project = runtime.root.path().join("project");
    fs::create_dir_all(project.join("settings")).unwrap();
    fs::write(project.join("index.html"), "relative configuration").unwrap();
    // The running Caddy has `cdnCache` off, so only this file can turn it on.
    let shared = fs::read_to_string(runtime.config.join("config.toml")).unwrap();
    fs::write(
        project.join("settings/config.toml"),
        format!("{shared}cdnCache = true\n"),
    )
    .unwrap();
    runtime.config = PathBuf::from("settings");
    let host = "relative-config.localhost";
    let mut process = spawn(&runtime, &project, &["serve", "-d", host], "serve.log");

    wait_until(|| response(&runtime, host).as_deref() == Some("relative configuration"));
    let applied: Value =
        serde_json::from_slice(&fs::read(runtime.state().join("caddy/applied.json")).unwrap())
            .unwrap();
    assert_eq!(applied["cdnCache"], true, "{applied}");
    assert_eq!(applied["httpPort"], runtime.settings.http_port, "{applied}");
    stop(&runtime, host, &mut process);
}
