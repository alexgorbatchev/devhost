use std::{
    collections::BTreeMap,
    fs,
    os::unix::fs::DirBuilderExt,
    path::{Path, PathBuf},
    sync::{
        Arc, Condvar, Mutex,
        mpsc::{self, Receiver},
    },
    thread::{self, JoinHandle},
};

use axum::{
    Router,
    http::{HeaderMap, Method, Uri},
    routing::any,
};
use tokio::sync::oneshot;

use super::{
    resolve::{HealthKind, ResolvedHealthConfig, ResolvedManifest, ResolvedService},
    stack::{StartStackError, StartStackOptions, start_stack},
};
use crate::{
    Failure,
    config::MachineConfig,
    files::FileHandler,
    manifest::{
        DevtoolsConfig, ServiceLifecycleConfig, WorktreesConfig, is_valid_host, is_valid_host_label,
    },
    paths,
};

pub struct FileServer {
    port: u16,
    shutdown: Option<oneshot::Sender<()>>,
    thread: Option<JoinHandle<()>>,
    errors: Option<Receiver<String>>,
    pub(crate) exit_state: Arc<(Mutex<Option<i32>>, Condvar)>,
    pub(crate) exited_at: Arc<Mutex<String>>,
}

impl FileServer {
    pub fn start(directory: &Path, address: &str) -> Result<Self, String> {
        let handler = FileHandler::open(directory)?;
        let listener = crate::sockets::bind_released_listener(address)
            .map_err(|error| format!("start file listener: {error}"))?;
        Self::serve(handler, listener)
    }

    /// Serves `directory` on a listener the caller has already bound.
    pub(crate) fn start_on(
        directory: &Path,
        listener: std::net::TcpListener,
    ) -> Result<Self, String> {
        Self::serve(FileHandler::open(directory)?, listener)
    }

    fn serve(handler: FileHandler, listener: std::net::TcpListener) -> Result<Self, String> {
        let shutdown_listener = listener
            .try_clone()
            .map_err(|error| format!("duplicate file listener for shutdown: {error}"))?;
        let port = listener
            .local_addr()
            .map_err(|error| format!("start file listener: {error}"))?
            .port();
        let runtime = tokio::runtime::Builder::new_multi_thread()
            .worker_threads(2)
            .enable_all()
            .build()
            .map_err(|error| format!("start file server runtime: {error}"))?;
        let (shutdown, shutdown_rx) = oneshot::channel();
        let (errors_tx, errors) = mpsc::channel();
        let exit_state = Arc::new((Mutex::new(None), Condvar::new()));
        let finished = exit_state.clone();
        let exited_at = Arc::new(Mutex::new(String::new()));
        let finished_at = exited_at.clone();
        let thread = thread::spawn(move || {
            let result = runtime.block_on(async move {
                let listener = tokio::net::TcpListener::from_std(listener)?;
                let app = Router::new().fallback(any(
                    move |method: Method, uri: Uri, headers: HeaderMap| {
                        let handler = handler.clone();
                        async move {
                            tokio::task::block_in_place(|| {
                                handler.serve_with_headers(&method, &uri, &headers, "")
                            })
                        }
                    },
                ));
                let result = tokio::select! {
                    result = axum::serve(listener, app) => result,
                    _ = shutdown_rx => Ok(()),
                };
                crate::sockets::shutdown_listener(&shutdown_listener);
                result
            });
            // Dropping the runtime closes accepted connections too. Waiting for
            // graceful HTTP shutdown would let an idle client hold the session.
            drop(runtime);
            let code = if let Err(error) = result {
                let _ = errors_tx.send(format!("serve directory: {error}"));
                1
            } else {
                0
            };
            *finished_at.lock().expect("file server exit timestamp") = super::stack::live::now();
            *finished.0.lock().expect("file server exit state") = Some(code);
            finished.1.notify_all();
        });
        Ok(Self {
            port,
            shutdown: Some(shutdown),
            thread: Some(thread),
            errors: Some(errors),
            exit_state,
            exited_at,
        })
    }

    pub fn port(&self) -> u16 {
        self.port
    }
    pub fn stop(&mut self) {
        if let Some(shutdown) = self.shutdown.take() {
            let _ = shutdown.send(());
        }
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

impl Drop for FileServer {
    fn drop(&mut self) {
        self.stop();
    }
}

/// The hostname a files or existing-port session is published at, and the relay that publishes it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ServeRoute {
    pub host: String,
    /// The machine suffix a short label resolved with; empty for an exact hostname.
    pub domain_suffix: String,
    pub remote: Option<crate::remote::Settings>,
}

/// Which routing a short `--domain` label uses.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ServeRouting {
    /// The relay when the machine configures one, local routing otherwise.
    Configured,
    Local,
    Remote,
}

/// A full hostname is local and stays exactly as given, so it never reads the machine config. A short label takes the
/// suffix of the routing in effect, like a manifest's `host`.
pub fn resolve_serve_route(
    domain: &str,
    routing: ServeRouting,
    read_config: impl FnOnce() -> Result<(PathBuf, MachineConfig), String>,
) -> Result<ServeRoute, Failure> {
    if is_valid_host(domain) {
        if routing == ServeRouting::Remote {
            return Err(format!(
                "--domain {domain:?} must be a single DNS label for remote previews; use a name such as notes and let remote.domainSuffix supply the domain"
            )
            .into());
        }
        return Ok(ServeRoute {
            host: domain.to_owned(),
            domain_suffix: String::new(),
            remote: None,
        });
    }
    if !is_valid_host_label(domain) {
        return Err(
            "--domain requires a hostname without scheme, port, or path, e.g. notes.localhost, or a short label, e.g. notes"
                .to_owned()
                .into(),
        );
    }
    let (config_path, shared) = read_config()?;
    let remote = match routing {
        ServeRouting::Local => None,
        ServeRouting::Configured => shared.remote,
        ServeRouting::Remote => Some(
            shared
                .remote
                .ok_or_else(|| crate::remote::missing_settings(&config_path))?,
        ),
    };
    let domain_suffix = remote.as_ref().map_or(shared.domain_suffix, |settings| {
        settings.domain_suffix.clone()
    });
    let host = format!("{domain}{domain_suffix}");
    if !is_valid_host(&host) {
        return Err(format!("--domain {domain:?} resolves to an invalid hostname {host:?}").into());
    }
    Ok(ServeRoute {
        host,
        domain_suffix,
        remote,
    })
}

pub fn start_serve(
    directory: &Path,
    route: ServeRoute,
    port: Option<u16>,
    mut options: StartStackOptions,
) -> Result<i32, StartStackError> {
    let directory = if directory.is_absolute() {
        paths::clean(directory)
    } else {
        paths::clean(
            &std::env::current_dir()
                .map_err(|error| format!("resolve served directory: {error}"))?
                .join(directory),
        )
    };
    let state_dir = options
        .caddy_dir
        .parent()
        .ok_or_else(|| "serve session state directory is required".to_owned())?;
    fs::DirBuilder::new()
        .recursive(true)
        .mode(0o700)
        .create(state_dir)
        .map_err(|error| format!("create serve session state directory: {error}"))?;
    let mut file_server = match port {
        Some(_) => None,
        None => Some(FileServer::start(&directory, "127.0.0.1:0")?),
    };
    let port = port.unwrap_or_else(|| file_server.as_ref().expect("directory server").port());
    if let Some(server) = &mut file_server {
        options.runtime_errors = server.errors.take();
    }
    options.serve_session = true;
    let mut manifest = serve_manifest(directory, route, port);
    start_stack(&mut manifest, &["serve".to_owned()], options)
}

pub(super) fn serve_manifest(directory: PathBuf, route: ServeRoute, port: u16) -> ResolvedManifest {
    let service = external_service(
        directory.clone(),
        "serve",
        "127.0.0.1",
        port,
        vec![route.host.clone()],
    );
    ResolvedManifest {
        remote: route.remote,
        configuration: None,
        requested: Vec::new(),
        caddy: crate::config::CaddySettings::default(),
        domain_suffix: route.domain_suffix,
        devtools: DevtoolsConfig::default(),
        worktrees: WorktreesConfig::default(),
        manifest_directory: directory,
        manifest_path: PathBuf::new(),
        name: format!("serve-{}", route.host),
        primary_service: "serve".to_owned(),
        service_order: vec!["serve".to_owned()],
        services: BTreeMap::from([("serve".to_owned(), service)]),
        stopped: BTreeMap::new(),
        kill_zombies: false,
    }
}

pub(super) fn external_service(
    directory: PathBuf,
    name: &str,
    host: &str,
    port: u16,
    hosts: Vec<String>,
) -> ResolvedService {
    ResolvedService {
        proxy_local_origin: false,
        bind_host: host.to_owned(),
        command: Vec::new(),
        serve: String::new(),
        cwd: directory.clone(),
        depends_on: Vec::new(),
        env: BTreeMap::new(),
        health: ResolvedHealthConfig {
            fixed_tcp_port: false,
            host: Some(host.to_owned()),
            interval_ms: 200,
            kind: HealthKind::Tcp,
            port: Some(port),
            retries: 0,
            timeout_ms: 30_000,
            url: None,
        },
        hosts,
        inject_port: false,
        lifecycle: ServiceLifecycleConfig::default(),
        managed: false,
        name: name.to_owned(),
        path: Some("/".to_owned()),
        port: Some(port),
        port_source: String::new(),
        watch: Vec::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::CaddySettings;

    fn config(remote: bool) -> Result<(PathBuf, MachineConfig), String> {
        Ok((
            PathBuf::from("/config.toml"),
            MachineConfig {
                domain_suffix: "-box.test".to_owned(),
                caddy: CaddySettings::default(),
                remote: remote.then(|| crate::remote::Settings {
                    server_url: "https://relay.test".to_owned(),
                    credential_file: PathBuf::from("/credentials"),
                    fingerprint: "fingerprint".to_owned(),
                    remote_port: 18081,
                    domain_suffix: "--laptop.test".to_owned(),
                }),
            },
        ))
    }

    #[test]
    fn short_labels_follow_the_selected_routing() {
        for (routing, enrolled, host, remote) in [
            (ServeRouting::Configured, false, "notes-box.test", false),
            (ServeRouting::Configured, true, "notes--laptop.test", true),
            (ServeRouting::Local, true, "notes-box.test", false),
            (ServeRouting::Remote, true, "notes--laptop.test", true),
        ] {
            let route = resolve_serve_route("notes", routing, || config(enrolled)).unwrap();
            assert_eq!(route.host, host, "{routing:?}");
            assert_eq!(format!("notes{}", route.domain_suffix), host);
            assert_eq!(route.remote.is_some(), remote, "{routing:?}");
        }
        let missing =
            resolve_serve_route("notes", ServeRouting::Remote, || config(false)).unwrap_err();
        assert_eq!(
            missing.message,
            "remote previews are not configured in /config.toml"
        );
        assert!(missing.hint.is_some());
        let long = "a".repeat(60);
        assert!(resolve_serve_route(&long, ServeRouting::Local, || config(false)).is_err());
    }

    #[test]
    fn full_hostnames_stay_exact_and_local_without_reading_the_config() {
        let unread = || -> Result<_, String> { panic!("an exact hostname read the config") };
        for host in ["notes.localhost", "localhost", "notes.example.test"] {
            for routing in [ServeRouting::Configured, ServeRouting::Local] {
                let route = resolve_serve_route(host, routing, unread).unwrap();
                assert_eq!(
                    route,
                    ServeRoute {
                        host: host.to_owned(),
                        domain_suffix: String::new(),
                        remote: None,
                    }
                );
            }
            assert!(resolve_serve_route(host, ServeRouting::Remote, unread).is_err());
        }
        for invalid in ["", "Notes", "notes:443", "https://notes"] {
            assert!(resolve_serve_route(invalid, ServeRouting::Configured, unread).is_err());
        }
    }
}
