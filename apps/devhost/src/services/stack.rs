use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    io::{BufRead, BufReader},
    os::unix::process::{CommandExt, ExitStatusExt},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{
        Arc, Condvar, Mutex,
        atomic::{AtomicBool, AtomicI32, Ordering},
        mpsc::{self, Receiver, Sender},
    },
    thread::{self, JoinHandle},
    time::{Duration, Instant},
};

use crate::{
    Failure,
    caddy::{
        self,
        files::{create_managed_url, format_site_address, read_applied_settings},
        routes::{
            self, ActivateRouteOptions, ZombieCleanup, format_proxy_address, resolve_proxy_host,
        },
        stacks::{
            ManifestOverlapError, RegisterStackError, RegisterStackOptions,
            cleanup_stale_stack_records, register_stack,
        },
    },
    cliout::{self, Level, ServiceOutput, Stream},
    config::{self, MachineConfig},
    manifest::Manifest,
    services::{
        containment::{
            LeftProcess, SERVICE_CONTAINMENT_TOKEN_ENV, ServiceContainment,
            create_service_containment_token, prepare_service_containment,
            read_listening_process_ids_for_bind_host, send_signal_to_group, send_signal_to_pid,
        },
        detach::{
            DETACHED_LOG_ENV, LaunchMetadata, STACK_LOG_ENV, record_detached_failure,
            take_launch_metadata,
        },
        health::{
            HealthWaitError, probe_service_health, read_loopback_bind_host_ambiguity_warning,
            wait_for_startup_health,
        },
        resolve::{
            HealthKind, PortResolutionOptions, ResolvedManifest, ResolvedService,
            reserve_auto_port, resolve_service_ports,
        },
    },
};
use sha2::{Digest, Sha256};

mod daemon_output;
use daemon_output::{CommandOptions, DaemonOutput, Readers};

mod command;
mod documents;
pub(crate) mod live;
mod runtime;

pub const MAXIMUM_AUTO_PORT_RETRY_COUNT: usize = 3;
const MAX_ATTEMPT_OUTPUT_LINES: usize = 50;
const SHUTDOWN_GRACE_PERIOD: Duration = Duration::from_secs(10);
const LATE_LISTENER_MONITOR_DURATION: Duration = Duration::from_secs(2);
const LATE_LISTENER_POLL_INTERVAL: Duration = Duration::from_millis(100);
/// How long a stopped service's processes that devhost may not signal get to end
/// on their own, as `sudo` does right after the command it ran.
const LEFT_PROCESS_SETTLE_DURATION: Duration = Duration::from_millis(500);
const SHUTDOWN_POLL_INTERVAL: Duration = Duration::from_millis(10);
const SIGNAL_EXIT_CODE_BASE: i32 = 128;

static RECEIVED_SIGNAL: AtomicI32 = AtomicI32::new(0);

extern "C" fn handle_termination_signal(sig: libc::c_int) {
    let _ = RECEIVED_SIGNAL.compare_exchange(0, sig, Ordering::SeqCst, Ordering::SeqCst);
}

struct SignalGuard {
    previous: Vec<(libc::c_int, libc::sigaction)>,
}

impl SignalGuard {
    fn install() -> Self {
        RECEIVED_SIGNAL.store(0, Ordering::SeqCst);
        let mut previous = Vec::new();
        for sig in [libc::SIGINT, libc::SIGHUP, libc::SIGTERM] {
            unsafe {
                let mut action: libc::sigaction = std::mem::zeroed();
                action.sa_sigaction = handle_termination_signal as *const () as usize;
                libc::sigemptyset(&mut action.sa_mask);
                action.sa_flags = 0;
                let mut old: libc::sigaction = std::mem::zeroed();
                if libc::sigaction(sig, &action, &mut old) == 0 {
                    previous.push((sig, old));
                }
            }
        }
        Self { previous }
    }
}

impl Drop for SignalGuard {
    fn drop(&mut self) {
        for (sig, old) in &self.previous {
            unsafe {
                let _ = libc::sigaction(*sig, old, std::ptr::null_mut());
            }
        }
    }
}

#[derive(Debug, Clone)]
pub enum StartStackError {
    Overlap(ManifestOverlapError),
    Failure(Failure),
}

impl From<Failure> for StartStackError {
    fn from(failure: Failure) -> Self {
        Self::Failure(failure)
    }
}

impl From<String> for StartStackError {
    fn from(message: String) -> Self {
        Self::Failure(message.into())
    }
}

pub struct StartStackOptions {
    pub stack_id: String,
    pub daemon_socket: String,
    pub command_serve_timeout: Option<Duration>,
    pub runtime_control: Option<super::control::RuntimeControl>,
    pub serve_session: bool,
    pub runtime_errors: Option<Receiver<String>>,
    pub configuration: Option<Manifest>,
    pub caddy_dir: PathBuf,
    pub config_path: Option<PathBuf>,
    pub environment: BTreeMap<String, String>,
    pub non_unicode_environment: Option<Vec<(Vec<u8>, Vec<u8>)>>,
    pub output: ServiceOutput,
    pub debug_caddy: bool,
    pub shutdown_grace_period: Option<Duration>,
    pub idle_timeout: Option<Duration>,
    pub install_signal_handlers: bool,
    pub external_cancel: Option<Arc<AtomicBool>>,
    pub external_signal: Option<Arc<AtomicI32>>,
    pub ready_notify: Option<Sender<Vec<String>>>,
    pub launch: LaunchMetadata,
    /// Receives the processes that stopping the stack left running.
    pub left_processes: Arc<Mutex<Vec<LeftProcess>>>,
}

#[derive(Default)]
struct AttemptOutputLines {
    lines: Mutex<Vec<String>>,
}

impl AttemptOutputLines {
    fn append(&self, line: String) {
        let mut lines = self.lines.lock().expect("attempt output lock");
        lines.push(line);
        if lines.len() > MAX_ATTEMPT_OUTPUT_LINES {
            let excess = lines.len() - MAX_ATTEMPT_OUTPUT_LINES;
            lines.drain(..excess);
        }
    }

    fn snapshot(&self) -> Vec<String> {
        self.lines.lock().expect("attempt output lock").clone()
    }
}

struct ServiceExitResult {
    service_name: String,
    exit_code: i32,
    exit_state: Arc<(Mutex<Option<i32>>, Condvar)>,
}

struct StartedService {
    started_at: String,
    exited_at: Arc<Mutex<String>>,
    file_server: Option<super::serve::FileServer>,
    pid: i32,
    service: ResolvedService,
    containment: Option<ServiceContainment>,
    exit_state: Arc<(Mutex<Option<i32>>, Condvar)>,
    waiter: Option<JoinHandle<()>>,
    output_threads: Vec<JoinHandle<()>>,
    abandon_output: Arc<AtomicBool>,
    shutdown_at: Option<Instant>,
    shutdown_signal: i32,
    last_late_listener_check: Option<Instant>,
}

impl StartedService {
    fn read_exit_code(&self) -> Option<i32> {
        *self.exit_state.0.lock().expect("exit state lock")
    }

    fn note_shutdown_signal(&mut self, sig: i32) {
        if matches!(
            sig,
            libc::SIGINT | libc::SIGHUP | libc::SIGTERM | libc::SIGKILL
        ) {
            if self.shutdown_at.is_none() {
                self.shutdown_at = Some(Instant::now());
            }
            self.shutdown_signal = sig;
        }
    }

    fn signal(&mut self, sig: i32) {
        self.note_shutdown_signal(sig);
        if let Some(server) = &mut self.file_server {
            server.stop();
            return;
        }
        let include_root_group = self.read_exit_code().is_none();
        if let Some(ref containment) = self.containment {
            containment.signal(include_root_group, sig);
        } else if include_root_group {
            send_signal_to_group(self.pid, sig);
        }
    }

    /// Whether the root process runs and devhost may end it.
    fn is_root_stoppable(&self) -> bool {
        self.read_exit_code().is_none()
            && !self
                .containment
                .as_ref()
                .is_some_and(ServiceContainment::is_root_unsignalable)
    }

    fn is_stopped(&self) -> bool {
        if self.is_root_stoppable() {
            return false;
        }
        if let Some(ref containment) = self.containment
            && !containment.signalable_descendant_pids().is_empty()
        {
            return false;
        }
        self.late_listener_monitor_satisfied()
    }

    fn late_listener_monitor_satisfied(&self) -> bool {
        if self.file_server.is_some() || self.service.port.is_none() {
            return true;
        }
        let Some(started) = self.shutdown_at else {
            return true;
        };
        started.elapsed() >= LATE_LISTENER_MONITOR_DURATION
    }

    fn handle_late_listeners(&mut self) {
        if self.file_server.is_some() || self.service.port.is_none() || self.is_root_stoppable() {
            return;
        }
        if self.shutdown_at.is_none() {
            return;
        }
        let now = Instant::now();
        if let Some(last) = self.last_late_listener_check
            && now.duration_since(last) < LATE_LISTENER_POLL_INTERVAL
        {
            return;
        }
        self.last_late_listener_check = Some(now);
        let self_pid = std::process::id() as i32;
        for pid in self.owned_listener_pids() {
            if pid != self_pid {
                send_signal_to_pid(pid, self.shutdown_signal);
            }
        }
    }

    fn owned_listener_pids(&self) -> Vec<i32> {
        let Some(port) = self.service.port else {
            return Vec::new();
        };
        let mut owned = BTreeSet::new();
        if self.is_root_stoppable() {
            owned.insert(self.pid);
        }
        if let Some(ref containment) = self.containment {
            owned.extend(containment.signalable_descendant_pids());
        }
        read_listening_process_ids_for_bind_host(&self.service.bind_host, port)
            .into_iter()
            .filter(|pid| owned.contains(pid))
            .collect()
    }

    fn left_processes(&self) -> Vec<LeftProcess> {
        self.containment
            .iter()
            .flat_map(ServiceContainment::live_unsignalable_pids)
            .map(|pid| LeftProcess {
                service: self.service.name.clone(),
                pid,
            })
            .collect()
    }

    fn settle_left_processes(&self, grace_period: Duration) -> Vec<LeftProcess> {
        let deadline = Instant::now() + grace_period.min(LEFT_PROCESS_SETTLE_DURATION);
        loop {
            let left = self.left_processes();
            if left.is_empty() || Instant::now() >= deadline {
                return left;
            }
            thread::sleep(SHUTDOWN_POLL_INTERVAL);
        }
    }

    /// A process left running can be the root itself and can hold the output
    /// pipes open for as long as it lives, so its threads end on their own.
    fn wait_and_drain(&mut self, left: &[LeftProcess]) {
        if let Some(handle) = self.waiter.take()
            && !left.iter().any(|process| process.pid == self.pid)
        {
            let _ = handle.join();
        }
        if !left.is_empty() {
            self.abandon_output.store(true, Ordering::Release);
            self.output_threads.clear();
        }
        for handle in self.output_threads.drain(..) {
            let _ = handle.join();
        }
    }

    fn shutdown_failure(&self) -> Option<String> {
        let mut problems = Vec::new();
        if self.is_root_stoppable() {
            problems.push(format!("root process is still running (pid {})", self.pid));
        }
        if let Some(ref containment) = self.containment {
            let descendants = containment.signalable_descendant_pids();
            if !descendants.is_empty() {
                problems.push(format!(
                    "live descendant pids: {}",
                    format_pid_list(&descendants)
                ));
            }
        }
        if let Some(port) = self.service.port {
            let listeners = self.owned_listener_pids();
            if !listeners.is_empty() {
                problems.push(format!(
                    "listener still active on {} (pids: {})",
                    format_listener_address(&self.service.bind_host, port),
                    format_pid_list(&listeners)
                ));
            }
        }
        if problems.is_empty() {
            None
        } else {
            Some(format!(
                "failed to shut down service {} after SIGTERM and SIGKILL: {}",
                self.service.name,
                problems.join("; ")
            ))
        }
    }

    fn close_containment(&mut self) {
        if let Some(mut containment) = self.containment.take() {
            containment.close();
        }
    }
}

struct ShutdownProgress {
    output: ServiceOutput,
    stack_name: String,
    announced: BTreeSet<String>,
    left: Vec<LeftProcess>,
}

impl ShutdownProgress {
    fn new(output: ServiceOutput, stack_name: String) -> Self {
        Self {
            output,
            stack_name,
            announced: BTreeSet::new(),
            left: Vec::new(),
        }
    }

    fn stopping(&mut self, service_name: &str) {
        if self.announced.insert(service_name.to_owned()) {
            self.output.info(service_name, "Stopping service...");
        }
    }

    fn stopped(&self, service_name: &str, err: Option<&str>) {
        if err.is_none() {
            self.output.info(service_name, "Stopped service.");
        }
    }
}

struct StackCleanup<'a> {
    manifest: &'a mut ResolvedManifest,
    caddy_dir: PathBuf,
    stack_id: String,
    manifest_path_str: String,
    debug_caddy: bool,
    grace_period: Duration,
    environment: BTreeMap<String, String>,
    non_unicode_environment: Vec<(Vec<u8>, Vec<u8>)>,
    output: ServiceOutput,
    stop_signal_forwarder: Arc<AtomicBool>,
    signal_forwarder: Option<JoinHandle<()>>,
    remote_lease: Option<crate::remote::Lease>,
    started_services: Vec<StartedService>,
    started_daemons: Vec<ResolvedService>,
    daemon_output: DaemonOutput,
    claimed_hosts: Vec<String>,
    claimed_fixed_ports: Vec<(String, u16)>,
    active_routes: Vec<ActivateRouteOptions>,
    shutdown_progress: ShutdownProgress,
    stack_registered: bool,
    finished: bool,
}

impl StackCleanup<'_> {
    fn run_cleanup(&mut self, was_ready: bool) -> Vec<String> {
        self.finished = true;
        self.stop_signal_forwarder.store(true, Ordering::SeqCst);
        if let Some(handle) = self.signal_forwarder.take() {
            let _ = handle.join();
        }
        // Centralized cleanup in exact order.
        let mut cleanup_errors: Vec<String> = Vec::new();
        if let Some(lease) = &mut self.remote_lease
            && let Err(error) = lease.close()
        {
            cleanup_errors.push(error.to_string());
        }
        for started in &self.started_services {
            self.shutdown_progress.stopping(&started.service.name);
        }
        if let Err(err) = stop_started_services(
            &mut self.started_services,
            self.grace_period,
            &mut self.shutdown_progress,
        ) {
            cleanup_errors.push(err);
        }
        if let Err(err) = stop_daemon_lifecycle_services(
            self.manifest,
            &self.started_daemons,
            &self.environment,
            &self.non_unicode_environment,
            &self.output,
            &self.daemon_output,
        ) {
            cleanup_errors.push(err);
        }

        for host in &self.claimed_hosts {
            if let Err(err) = routes::release_host_claim_for_stack(
                &self.caddy_dir,
                host,
                &self.manifest_path_str,
                &self.stack_id,
            ) {
                cleanup_errors.push(err);
            }
        }

        if !self.active_routes.is_empty()
            && let Err(err) = routes::replace_routes_for_stack(
                &self.caddy_dir,
                &self.active_routes,
                &[],
                &self.manifest_path_str,
                &self.stack_id,
                &self.output,
                !self.debug_caddy,
            )
        {
            cleanup_errors.push(err);
        }

        for (bind_host, port) in &self.claimed_fixed_ports {
            if let Err(err) = routes::release_fixed_port_claim_for_stack(
                &self.caddy_dir,
                bind_host,
                *port,
                &self.manifest_path_str,
                &self.stack_id,
            ) {
                cleanup_errors.push(err);
            }
        }

        if self.stack_registered
            && let Err(err) = caddy::stacks::unregister_stack_for(&self.caddy_dir, &self.stack_id)
        {
            cleanup_errors.push(err);
        }

        if cleanup_errors.is_empty()
            && (was_ready || !self.started_services.is_empty() || !self.started_daemons.is_empty())
        {
            self.output.info(&self.manifest.name, "Stack stopped.");
        }
        cleanup_errors
    }
}

impl Drop for StackCleanup<'_> {
    fn drop(&mut self) {
        if !self.finished {
            // Avoid touching the original ServiceOutput during unwind: if the panic
            // occurred while writing output, its mutex is poisoned and logging again
            // inside Drop would double-panic and abort the entire shared daemon.
            let sink = ServiceOutput::new(
                self.output.mode(),
                Box::new(std::io::sink()),
                Box::new(std::io::sink()),
                &[],
            );
            self.output = sink.clone();
            self.shutdown_progress = ShutdownProgress::new(sink, self.manifest.name.clone());
            let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                let _ = self.run_cleanup(false);
            }));
        }
    }
}

pub fn start_stack(
    manifest: &mut ResolvedManifest,
    service_order: &[String],
    mut options: StartStackOptions,
) -> Result<i32, StartStackError> {
    if service_order.is_empty() {
        return Err("service order is required".to_owned().into());
    }

    let mut environment = if options.environment.is_empty() {
        read_current_environment()
    } else {
        options.environment.clone()
    };
    let non_unicode_environment = options
        .non_unicode_environment
        .clone()
        .unwrap_or_else(crate::environment::non_unicode);
    let mut launch = std::mem::take(&mut options.launch);
    if launch.log_path.is_empty() && !launch.detached {
        launch = take_launch_metadata(&mut environment);
    } else {
        environment.remove(DETACHED_LOG_ENV);
        environment.remove(STACK_LOG_ENV);
    }
    crate::environment::strip_internal_vars(&mut environment);
    let grace_period = options
        .shutdown_grace_period
        .unwrap_or(SHUTDOWN_GRACE_PERIOD);
    let shared: MachineConfig = match options.config_path.as_deref() {
        Some(path) => config::read_from(path)?,
        None => config::read()?,
    };
    let config_path_label = match options.config_path.as_deref() {
        Some(path) => path.display().to_string(),
        None => config::path()
            .map(|p| p.display().to_string())
            .unwrap_or_default(),
    };

    let _signal_guard = options.install_signal_handlers.then(SignalGuard::install);
    let cancel = options
        .external_cancel
        .clone()
        .unwrap_or_else(|| Arc::new(AtomicBool::new(false)));
    let stop_signal_forwarder = Arc::new(AtomicBool::new(false));
    let runtime_failure = Arc::new(Mutex::new(None));
    let signal_forwarder = if options.install_signal_handlers
        || options.runtime_errors.is_some()
        || options.external_signal.is_some()
    {
        let cancel_ref = cancel.clone();
        let stop_ref = stop_signal_forwarder.clone();
        let failure_ref = runtime_failure.clone();
        let runtime_errors = options.runtime_errors.take();
        let install_signal_handlers = options.install_signal_handlers;
        let external_signal = options.external_signal.clone();
        Some(thread::spawn(move || {
            while !stop_ref.load(Ordering::Relaxed) {
                if let Some(errors) = &runtime_errors
                    && let Ok(error) = errors.try_recv()
                {
                    *failure_ref.lock().expect("runtime failure") = Some(error);
                    cancel_ref.store(true, Ordering::SeqCst);
                    break;
                }
                if external_signal
                    .as_ref()
                    .is_some_and(|sig| sig.load(Ordering::SeqCst) != 0)
                {
                    cancel_ref.store(true, Ordering::SeqCst);
                    break;
                }
                if install_signal_handlers && RECEIVED_SIGNAL.load(Ordering::SeqCst) != 0 {
                    cancel_ref.store(true, Ordering::SeqCst);
                    break;
                }
                thread::sleep(Duration::from_millis(10));
            }
        }))
    } else {
        None
    };

    let manifest_path_str = manifest.manifest_path.to_string_lossy().into_owned();
    let shutdown_progress = ShutdownProgress::new(options.output.clone(), manifest.name.clone());
    let mut cleanup = StackCleanup {
        manifest,
        caddy_dir: options.caddy_dir.clone(),
        stack_id: options.stack_id.clone(),
        manifest_path_str: manifest_path_str.clone(),
        debug_caddy: options.debug_caddy,
        grace_period,
        environment,
        non_unicode_environment,
        output: options.output.clone(),
        stop_signal_forwarder,
        signal_forwarder,
        remote_lease: None,
        started_services: Vec::new(),
        started_daemons: Vec::new(),
        daemon_output: DaemonOutput::default(),
        claimed_hosts: Vec::new(),
        claimed_fixed_ports: Vec::new(),
        active_routes: Vec::new(),
        shutdown_progress,
        stack_registered: false,
        finished: false,
    };
    let mut was_ready = false;

    let (exit_tx, exit_rx) = mpsc::channel::<ServiceExitResult>();

    let run_result: Result<i32, StartStackError> = (|| {
        caddy::ensure_managed_caddy_config(&options.caddy_dir, &shared.caddy)?;
        cleanup_stale_stack_records(&options.caddy_dir)?;

        let state = options
            .caddy_dir
            .parent()
            .ok_or_else(|| "Caddy state directory requires a parent".to_owned())?;
        let mut worktrees = if options.serve_session {
            None
        } else {
            super::worktrees::Worktrees::build(
                cleanup.manifest,
                state,
                None,
                &options.stack_id,
                &cleanup.environment,
            )?
        };
        let mut blocked = BTreeMap::new();
        let mut initial_order = service_order.to_vec();
        if let Some(previous) = &mut worktrees {
            let (configuration, restore_errors) = previous.restore();
            blocked = restore_errors;
            if let Some(configuration) = configuration {
                let restored = (|| {
                    let order = super::resolve::resolve_service_order(&configuration)?;
                    let mut next = resolve_service_ports(
                        &configuration,
                        &PortResolutionOptions {
                            requested: cleanup.manifest.requested.clone(),
                            domain_suffix: cleanup.manifest.domain_suffix.clone(),
                            remote_mode: cleanup.manifest.remote.is_some(),
                            remote: cleanup.manifest.remote.clone(),
                            ..Default::default()
                        },
                    )?;
                    next.manifest_path = cleanup.manifest.manifest_path.clone();
                    next.caddy = cleanup.manifest.caddy.clone();
                    let groups = super::worktrees::Worktrees::build(
                        &next,
                        state,
                        Some(previous),
                        &options.stack_id,
                        &cleanup.environment,
                    )?;
                    Ok::<_, String>((next, order, groups))
                })();
                match restored {
                    Ok((next, order, groups)) => {
                        *cleanup.manifest = next;
                        initial_order = order;
                        worktrees = groups;
                    }
                    Err(error) => {
                        for repository in previous.snapshot() {
                            if repository.selected_path != repository.configured_path {
                                for name in repository.service_names {
                                    blocked.insert(name, error.clone());
                                }
                            }
                        }
                    }
                }
            }
        }
        options.configuration = cleanup.manifest.configuration.clone();
        for error in blocked.values().collect::<BTreeSet<_>>() {
            options.output.error(&cleanup.manifest.name, error);
        }

        let control = options
            .runtime_control
            .take()
            .unwrap_or_else(|| super::control::RuntimeControl::channel().1);
        cleanup.manifest.caddy = shared.caddy.clone();
        control.live.initialize(cleanup.manifest);
        let (dev_source, warning) = crate::devtools::dev_source::load_dev_source_checkout(
            &cleanup.environment,
            &cleanup.manifest.manifest_directory,
            option_env!("DEVHOST_BUILD_SOURCE_DIRECTORY").map(Path::new),
        )?;
        if let Some(warning) = warning {
            options.output.warn(&cleanup.manifest.name, &warning);
        }
        control.live.configure(&options.caddy_dir, dev_source);
        control.live.set_stack_id(options.stack_id.clone());
        control.live.set_environment(cleanup.environment.clone());
        control
            .live
            .set_config_path(options.config_path.clone().or_else(|| config::path().ok()));
        for (name, error) in &blocked {
            control.live.failed(name, error);
        }
        // Store the un-observed output on LiveState before attaching the observer closure,
        // which captures `control.live`, to avoid an Arc reference cycle that would leak
        // stack output handles after shutdown.
        control.live.set_output(options.output.clone());
        let live_logs = control.live.clone();
        options.output =
            options
                .output
                .clone()
                .with_observer(Arc::new(move |name, stream, line| {
                    live_logs.record_log(name, stream, line)
                }));
        let control_server = crate::devtools::server::ControlServer::start(control.handle())?;
        let mut documents = documents::Documents::new(control.handle());

        let manifest_files = stack_manifest_files(options.configuration.as_ref());
        if let Err(err) = register_stack(
            &options.caddy_dir,
            &RegisterStackOptions {
                stack_id: options.stack_id.clone(),
                daemon_socket: options.daemon_socket.clone(),
                remote: cleanup.manifest.remote.is_some(),
                log_path: launch.log_path.clone(),
                control_port: control_server.port(),
                manifest_files,
                manifest_path: manifest_path_str.clone(),
                stack_name: cleanup.manifest.name.clone(),
            },
        ) {
            return Err(match err {
                RegisterStackError::Overlap(overlap) => StartStackError::Overlap(overlap),
                RegisterStackError::Other(msg) => StartStackError::Failure(msg.into()),
            });
        }
        cleanup.stack_registered = true;
        if options.daemon_socket.is_empty() || launch.detached {
            options.output.info(
                (&cleanup.manifest.name, std::process::id() as i32),
                &cliout::instance_heading(crate::VERSION),
            );
        }

        routes::cleanup_stale_registrations(&options.caddy_dir)?;
        routes::cleanup_stale_fixed_port_claims(&options.caddy_dir)?;

        let running_settings =
            read_applied_settings(&options.caddy_dir)?.unwrap_or_else(|| shared.caddy.clone());
        let started_caddy = if let Err(error) =
            caddy::ensure_admin_available(&running_settings.admin_address)
        {
            if !options.serve_session {
                return Err(error.into());
            }
            caddy::start_in_directory(&options.caddy_dir, &shared.caddy, &options.output, true)?;
            caddy::ensure_admin_available(&shared.caddy.admin_address)?;
            true
        } else {
            caddy::ensure_managed_caddy_runtime(
                &options.caddy_dir,
                &shared.caddy,
                &options.output,
                !options.debug_caddy,
            )?
        };
        if !started_caddy
            && let Some(warning) = caddy::root_certificate_trust_warning(&options.caddy_dir)
        {
            options.output.warn(&cleanup.manifest.name, &warning);
        }
        caddy::ctx(
            routes::apply_managed_settings(
                &options.caddy_dir,
                &shared.caddy,
                &options.output,
                !options.debug_caddy,
            ),
            &format!("apply the devhost config file {config_path_label}"),
        )?;

        let mut zombie_cleanup = ZombieCleanup::default();
        for service in cleanup.manifest.services.values() {
            if service.port_source != "fixed" {
                continue;
            }
            let Some(port) = service.port else {
                continue;
            };
            routes::claim_fixed_port_for_stack(
                &options.caddy_dir,
                &service.bind_host,
                port,
                &manifest_path_str,
                &options.stack_id,
                cleanup.manifest.kill_zombies,
                Some(&mut zombie_cleanup),
                Some(&options.output),
            )?;
            cleanup
                .claimed_fixed_ports
                .push((service.bind_host.clone(), port));
        }

        for host in collect_claimed_hosts(&cleanup.manifest.services) {
            routes::claim_host_for_stack(
                &options.caddy_dir,
                &host,
                &manifest_path_str,
                &options.stack_id,
                cleanup.manifest.kill_zombies,
                Some(&mut zombie_cleanup),
                Some(&options.output),
            )?;
            cleanup.claimed_hosts.push(host);
        }

        let initial_routes = documents.routes(cleanup.manifest)?;
        caddy::ctx(
            routes::replace_routes_for_stack(
                &options.caddy_dir,
                &[],
                &initial_routes,
                &manifest_path_str,
                &options.stack_id,
                &options.output,
                !options.debug_caddy,
            ),
            "replace stack routes",
        )?;
        cleanup.active_routes = initial_routes;

        if let Some(remote) = remote_options(cleanup.manifest, &options.caddy_dir)? {
            cleanup.remote_lease = Some(
                crate::remote::Lease::acquire(&remote, &cancel)
                    .map_err(|error| format!("start remote previews: {error}"))?,
            );
        }

        let mut watches =
            super::watch::ServiceWatches::new(control.dirty.clone(), options.output.clone());
        for service in cleanup.manifest.services.values() {
            if blocked.contains_key(&service.name) {
                continue;
            }
            watches.start(service, &cleanup.manifest.name)?;
        }
        let mut manifest_watch = if options.serve_session {
            None
        } else {
            let path = cleanup
                .manifest
                .configuration
                .as_ref()
                .map(|configuration| &configuration.manifest_path)
                .unwrap_or(&cleanup.manifest.manifest_path);
            let env_ref = (!cleanup.environment.is_empty()).then_some(&cleanup.environment);
            let (_, inputs) = crate::manifest::read_with_inputs_env(path, env_ref);
            Some(super::watch::InputWatch::new(inputs)?)
        };

        for service_name in &initial_order {
            if blocked.contains_key(service_name) {
                continue;
            }
            if let Some(sig) = check_termination_signal(
                &cancel,
                options.external_signal.as_deref(),
                options.install_signal_handlers,
                &options.output,
                &cleanup.manifest.name,
            ) {
                return Ok(SIGNAL_EXIT_CODE_BASE + sig);
            }
            let Some(service) = cleanup.manifest.services.get(service_name).cloned() else {
                if cleanup.manifest.stopped.contains_key(service_name) {
                    continue;
                }
                return Err(format!("unknown service: {service_name}").into());
            };

            if is_managed_service(&service) {
                if uses_daemon_lifecycle(&service) {
                    cleanup.started_daemons.push(service.clone());
                    if let Err(err) = start_daemon_lifecycle_service(
                        cleanup.manifest,
                        service_name,
                        &cleanup.environment,
                        &cleanup.non_unicode_environment,
                        &options.output,
                        &cancel,
                        &cleanup.daemon_output,
                    ) {
                        if let Some(sig) = check_termination_signal(
                            &cancel,
                            options.external_signal.as_deref(),
                            options.install_signal_handlers,
                            &options.output,
                            &cleanup.manifest.name,
                        ) {
                            return Ok(SIGNAL_EXIT_CODE_BASE + sig);
                        }
                        let err = match stop_daemon_lifecycle_service(
                            cleanup.manifest,
                            &service,
                            &cleanup.environment,
                            &cleanup.non_unicode_environment,
                            &options.output,
                            &cleanup.daemon_output,
                        ) {
                            Ok(()) => {
                                cleanup.started_daemons.retain(|s| s.name != service.name);
                                err
                            }
                            Err(cleanup_error) => format!("{err}\ncleanup: {cleanup_error}"),
                        };
                        options.output.error(service_name, &err);
                        control.live.failed(service_name, &err);
                        if launch.detached {
                            return Err(fail_detached_not_ready(
                                &launch,
                                &cleanup.manifest.name,
                                &options.output,
                                service_name,
                                err,
                            ));
                        }
                    } else {
                        control.live.ready(service_name);
                    }
                } else {
                    match start_service_with_retries(
                        cleanup.manifest,
                        service_name,
                        &cleanup.environment,
                        &cleanup.non_unicode_environment,
                        &options.output,
                        grace_period,
                        ServiceStartContext {
                            live: Some(&control.live),
                            cancel: &cancel,
                            exit_tx: &exit_tx,
                            ports: PortReassignment::Allowed,
                        },
                    ) {
                        Ok(started) => {
                            let updated_routes = documents.routes(cleanup.manifest)?;
                            if updated_routes != cleanup.active_routes {
                                routes::replace_routes_for_stack(
                                    &options.caddy_dir,
                                    &cleanup.active_routes,
                                    &updated_routes,
                                    &manifest_path_str,
                                    &options.stack_id,
                                    &options.output,
                                    !options.debug_caddy,
                                )
                                .map_err(|err| {
                                    format!("refresh route for service {service_name}: {err}")
                                })?;
                                cleanup.active_routes = updated_routes;
                            }
                            cleanup.started_services.push(started);
                        }
                        Err(StartServiceError::Canceled) => {
                            if let Some(sig) = check_termination_signal(
                                &cancel,
                                options.external_signal.as_deref(),
                                options.install_signal_handlers,
                                &options.output,
                                &cleanup.manifest.name,
                            ) {
                                return Ok(SIGNAL_EXIT_CODE_BASE + sig);
                            }
                            return Ok(0);
                        }
                        Err(StartServiceError::Failed {
                            message,
                            exited_service,
                        }) => {
                            if launch.detached {
                                return Err(fail_detached_not_ready(
                                    &launch,
                                    &cleanup.manifest.name,
                                    &options.output,
                                    service_name,
                                    message,
                                ));
                            }
                            options.output.error(service_name, &message);
                            control.live.failed(service_name, &message);
                            if let Some(exited) = exited_service {
                                if let Some(code) = exited.read_exit_code() {
                                    let _ = exit_tx.send(ServiceExitResult {
                                        service_name: service_name.clone(),
                                        exit_code: code,
                                        exit_state: exited.exit_state.clone(),
                                    });
                                }
                                cleanup.started_services.push(*exited);
                            }
                        }
                    }
                }
            } else {
                if launch.detached {
                    match wait_for_startup_health(&service, &options.output, &cancel, || None) {
                        Ok(()) => {}
                        Err(HealthWaitError::Canceled) => {
                            if let Some(sig) = check_termination_signal(
                                &cancel,
                                options.external_signal.as_deref(),
                                options.install_signal_handlers,
                                &options.output,
                                &cleanup.manifest.name,
                            ) {
                                return Ok(SIGNAL_EXIT_CODE_BASE + sig);
                            }
                            return Ok(0);
                        }
                        Err(HealthWaitError::Failed(err)) => {
                            return Err(fail_detached_not_ready(
                                &launch,
                                &cleanup.manifest.name,
                                &options.output,
                                service_name,
                                err,
                            ));
                        }
                    }
                }
                control.live.ready(service_name);
            }

            if let Some(updated) = cleanup.manifest.services.get(service_name)
                && !updated.hosts.is_empty()
                && updated.port.is_some()
                && let Some(warning) = read_loopback_bind_host_ambiguity_warning(
                    updated,
                    cleanup.manifest.caddy.https_port,
                )
            {
                options.output.warn(service_name, &warning);
            }
        }

        log_service_urls(cleanup.manifest, &options.output);
        log_stopped_services(cleanup.manifest, &options.output);

        if let Some(sig) = check_termination_signal(
            &cancel,
            options.external_signal.as_deref(),
            options.install_signal_handlers,
            &options.output,
            &cleanup.manifest.name,
        ) {
            return Ok(SIGNAL_EXIT_CODE_BASE + sig);
        }
        if cancel.load(Ordering::Relaxed) {
            if let Some(sig) = check_termination_signal(
                &cancel,
                options.external_signal.as_deref(),
                options.install_signal_handlers,
                &options.output,
                &cleanup.manifest.name,
            ) {
                return Ok(SIGNAL_EXIT_CODE_BASE + sig);
            }
            return Ok(0);
        }

        let mut ready_notify = options.ready_notify.take();
        if launch.detached && options.command_serve_timeout.is_none() {
            for started in &cleanup.started_services {
                if let Some(code) = started.read_exit_code() {
                    return Err(fail_detached_not_ready(
                        &launch,
                        &cleanup.manifest.name,
                        &options.output,
                        &started.service.name,
                        format!(
                            "Service {} exited before passing its health check with code {code}.",
                            started.service.name
                        ),
                    ));
                }
            }
            for name in ordered_manifest_service_names(cleanup.manifest) {
                if blocked.contains_key(&name) {
                    continue;
                }
                let Some(service) = cleanup.manifest.services.get(&name) else {
                    continue;
                };
                match probe_service_health(&service.health, &cancel) {
                    Some(true) => {}
                    None => {
                        if let Some(sig) = check_termination_signal(
                            &cancel,
                            options.external_signal.as_deref(),
                            options.install_signal_handlers,
                            &options.output,
                            &cleanup.manifest.name,
                        ) {
                            return Ok(SIGNAL_EXIT_CODE_BASE + sig);
                        }
                        return Ok(0);
                    }
                    Some(false) => {
                        if let Some(sig) = check_termination_signal(
                            &cancel,
                            options.external_signal.as_deref(),
                            options.install_signal_handlers,
                            &options.output,
                            &cleanup.manifest.name,
                        ) {
                            return Ok(SIGNAL_EXIT_CODE_BASE + sig);
                        }
                        if cancel.load(Ordering::Relaxed) {
                            return Ok(0);
                        }
                        return Err(fail_detached_not_ready(
                            &launch,
                            &cleanup.manifest.name,
                            &options.output,
                            &name,
                            format!(
                                "service {name} became unhealthy before detached startup completed"
                            ),
                        ));
                    }
                }
            }
            let urls = collect_manifest_service_urls(cleanup.manifest);
            caddy::stacks::set_stack_ready_for(
                &options.caddy_dir,
                &options.stack_id,
                urls.clone(),
            )?;
            if let Some(tx) = ready_notify.take() {
                let _ = tx.send(urls);
            }
        } else if cleanup.manifest.remote.is_some() {
            let urls = collect_manifest_service_urls(cleanup.manifest);
            caddy::stacks::set_stack_ready_for(
                &options.caddy_dir,
                &options.stack_id,
                urls.clone(),
            )?;
            if options.command_serve_timeout.is_none()
                && let Some(tx) = ready_notify.take()
            {
                let _ = tx.send(urls);
            }
        } else if options.command_serve_timeout.is_none()
            && let Some(tx) = ready_notify.take()
        {
            let _ = tx.send(collect_manifest_service_urls(cleanup.manifest));
        }

        was_ready = true;
        control.live.update_manifest(cleanup.manifest);
        if options.command_serve_timeout.is_none() {
            control.live.finish_startup();
        }

        if let Some(worktrees) = &mut worktrees {
            worktrees.finish(&blocked);
            control.live.repositories(worktrees.snapshot());
        }

        if let Some(watch) = &mut manifest_watch {
            watch.check();
        }
        runtime::Runtime {
            manifest: cleanup.manifest,
            options: &options,
            environment: &cleanup.environment,
            non_unicode_environment: &cleanup.non_unicode_environment,
            launch: &launch,
            cancel: &cancel,
            grace_period,
            exit_tx: &exit_tx,
            exit_rx: &exit_rx,
            started: &mut cleanup.started_services,
            daemons: &mut cleanup.started_daemons,
            daemon_output: &cleanup.daemon_output,
            hosts: &mut cleanup.claimed_hosts,
            ports: &mut cleanup.claimed_fixed_ports,
            routes: &mut cleanup.active_routes,
            remote_lease: &mut cleanup.remote_lease,
            progress: &mut cleanup.shutdown_progress,
            control,
            control_port: control_server.port(),
            documents: &mut documents,
            watches,
            manifest_watch,
            worktrees,
            blocked,
            ready_notify,
            left: Vec::new(),
        }
        .run(shared)
    })();

    let run_result = match runtime_failure.lock().expect("runtime failure").take() {
        Some(error) => Err(StartStackError::from(error)),
        None => run_result,
    };

    let cleanup_errors = cleanup.run_cleanup(was_ready);
    options
        .left_processes
        .lock()
        .expect("left processes")
        .append(&mut cleanup.shutdown_progress.left);

    match (run_result, cleanup_errors.is_empty()) {
        (Ok(code), true) => Ok(code),
        (Ok(_), false) => Err(cleanup_errors.join("\n").into()),
        (Err(err), true) => Err(err),
        (Err(StartStackError::Overlap(overlap)), false) => Err(format!(
            "{}\ncleanup: {}",
            overlap.default_message(),
            cleanup_errors.join("\n")
        )
        .into()),
        (Err(StartStackError::Failure(mut failure)), false) => {
            failure.message = format!(
                "{}\ncleanup: {}",
                failure.message,
                cleanup_errors.join("\n")
            );
            failure.summary = None;
            Err(StartStackError::Failure(failure))
        }
    }
}

fn check_termination_signal(
    cancel: &AtomicBool,
    external_signal: Option<&AtomicI32>,
    install_signals: bool,
    output: &ServiceOutput,
    stack_name: &str,
) -> Option<i32> {
    let ext = external_signal
        .map(|sig| sig.swap(0, Ordering::SeqCst))
        .unwrap_or(0);
    let sig = if ext != 0 {
        ext
    } else if install_signals {
        RECEIVED_SIGNAL.swap(0, Ordering::SeqCst)
    } else {
        0
    };
    if sig != 0 {
        cancel.store(true, Ordering::SeqCst);
        output.info(
            stack_name,
            &format!(
                "Received {}; shutting down the stack.",
                describe_shutdown_signal(sig)
            ),
        );
        return Some(sig);
    }
    None
}

fn describe_shutdown_signal(sig: i32) -> String {
    let name = match sig {
        libc::SIGINT => "SIGINT (Ctrl-C)",
        libc::SIGHUP => "SIGHUP",
        libc::SIGTERM => "SIGTERM",
        _ => "signal",
    };
    format!("{name} (signal {sig})")
}

enum StartServiceError {
    Canceled,
    Failed {
        message: String,
        exited_service: Option<Box<StartedService>>,
    },
}

#[derive(Clone, Copy)]
enum PortReassignment {
    Allowed,
    Preserve,
}

struct ServiceStartContext<'a> {
    live: Option<&'a live::LiveState>,
    cancel: &'a AtomicBool,
    exit_tx: &'a Sender<ServiceExitResult>,
    ports: PortReassignment,
}

fn start_service_with_retries(
    manifest: &mut ResolvedManifest,
    service_name: &str,
    environment: &BTreeMap<String, String>,
    non_unicode_environment: &[(Vec<u8>, Vec<u8>)],
    output: &ServiceOutput,
    grace_period: Duration,
    context: ServiceStartContext<'_>,
) -> Result<StartedService, StartServiceError> {
    let ServiceStartContext {
        live,
        cancel,
        exit_tx,
        ports,
    } = context;
    let mut retry_count = 0usize;
    loop {
        if cancel.load(Ordering::Relaxed) {
            return Err(StartServiceError::Canceled);
        }
        let service = match manifest.services.get(service_name).cloned() {
            Some(service) => service,
            None => {
                return Err(StartServiceError::Failed {
                    message: format!("unknown service: {service_name}"),
                    exited_service: None,
                });
            }
        };
        // A file service binds its port itself, which checks and claims the port in one step.
        // Checking first would release the port again and leave a gap in which another
        // process can take it.
        if service.serve.is_empty()
            && let Err(err) = validate_assigned_auto_port(&service)
        {
            move_taken_auto_port(manifest, &service, err, &ports, &mut retry_count, output)?;
            continue;
        }

        let attempt_output = Arc::new(AttemptOutputLines::default());
        let mut started = match start_service_process(
            manifest,
            &service,
            environment,
            non_unicode_environment,
            output,
            attempt_output.clone(),
        ) {
            Ok(started) => started,
            Err(err) => {
                move_taken_auto_port(manifest, &service, err, &ports, &mut retry_count, output)?;
                continue;
            }
        };

        if let Some(live) = live {
            live.update_manifest(manifest);
            live.process(&started);
        }

        let exit_state = started.exit_state.clone();
        match wait_for_startup_health(&service, output, cancel, || {
            *exit_state.0.lock().expect("exit lock")
        }) {
            Ok(()) => {
                if let Some(live) = live {
                    live.ready(service_name);
                }
                // Spawn exit watcher that forwards unexpected exits after startup.
                let watch_state = started.exit_state.clone();
                let watch_name = service.name.clone();
                let tx = exit_tx.clone();
                thread::spawn(move || {
                    let (lock, cvar) = &*watch_state;
                    let mut guard = lock.lock().expect("exit watch lock");
                    while guard.is_none() {
                        guard = cvar.wait(guard).expect("exit watch wait");
                    }
                    if let Some(code) = *guard {
                        let _ = tx.send(ServiceExitResult {
                            service_name: watch_name,
                            exit_code: code,
                            exit_state: watch_state.clone(),
                        });
                    }
                });
                return Ok(started);
            }
            Err(HealthWaitError::Canceled) => {
                let _ = stop_started_service(&mut started, grace_period, output, &mut Vec::new());
                return Err(StartServiceError::Canceled);
            }
            Err(HealthWaitError::Failed(err)) => {
                let exited_before = started.read_exit_code().is_some();
                if !exited_before && let Some(live) = live {
                    live.detach_process(service_name);
                }
                if !exited_before {
                    output.error(
                        service_name,
                        &format!(
                            "{err} Stopping the service because its startup health check failed; sending SIGTERM (signal 15)."
                        ),
                    );
                }
                if let Err(stop_err) =
                    stop_started_service(&mut started, grace_period, output, &mut Vec::new())
                {
                    return Err(StartServiceError::Failed {
                        message: format!("{err}\ncleanup: {stop_err}"),
                        exited_service: None,
                    });
                }
                let lines = attempt_output.snapshot();
                if matches!(ports, PortReassignment::Allowed)
                    && should_retry_auto_port_startup(&service, Some(&err), &lines, retry_count)
                {
                    retry_count += 1;
                    if let Err(e) = reassign_startup_auto_port(manifest, service_name, output) {
                        return Err(StartServiceError::Failed {
                            message: e,
                            exited_service: None,
                        });
                    }
                    continue;
                }
                return Err(StartServiceError::Failed {
                    message: err,
                    exited_service: exited_before.then(|| Box::new(started)),
                });
            }
        }
    }
}

/// Gives a service whose automatic port was taken a new one, or returns the error that ends its start.
fn move_taken_auto_port(
    manifest: &mut ResolvedManifest,
    service: &ResolvedService,
    error: String,
    ports: &PortReassignment,
    retry_count: &mut usize,
    output: &ServiceOutput,
) -> Result<(), StartServiceError> {
    if matches!(ports, PortReassignment::Preserve)
        || !should_retry_auto_port_startup(service, Some(&error), &[], *retry_count)
    {
        return Err(StartServiceError::Failed {
            message: error,
            exited_service: None,
        });
    }
    *retry_count += 1;
    reassign_startup_auto_port(manifest, &service.name, output).map_err(|message| {
        StartServiceError::Failed {
            message,
            exited_service: None,
        }
    })
}

fn start_service_process(
    manifest: &ResolvedManifest,
    service: &ResolvedService,
    environment: &BTreeMap<String, String>,
    non_unicode_environment: &[(Vec<u8>, Vec<u8>)],
    output: &ServiceOutput,
    attempt_output: Arc<AttemptOutputLines>,
) -> Result<StartedService, String> {
    if !service.serve.is_empty() {
        let port = service
            .port
            .ok_or_else(|| format!("service {} has no file server port", service.name))?;
        let listener = crate::sockets::bind_released_listener(&format_listener_address(
            &service.bind_host,
            port,
        ))
        .map_err(|error| {
            if service.port_source == "auto" {
                format!(
                    "service {} could not bind its assigned port {port}; use Restart Stack to recover: {error}",
                    service.name
                )
            } else {
                format!("start file service {}: start file listener: {error}", service.name)
            }
        })?;
        let server = super::serve::FileServer::start_on(Path::new(&service.serve), listener)
            .map_err(|error| format!("start file service {}: {error}", service.name))?;
        return Ok(StartedService {
            started_at: live::now(),
            exited_at: server.exited_at.clone(),
            pid: 0,
            service: service.clone(),
            containment: None,
            exit_state: server.exit_state.clone(),
            file_server: Some(server),
            waiter: None,
            output_threads: Vec::new(),
            abandon_output: Arc::default(),
            shutdown_at: None,
            shutdown_signal: 0,
            last_late_listener_check: None,
        });
    }
    if service.command.is_empty() {
        return Err(format!("service {} command is empty", service.name));
    }
    validate_service_working_directory(service)?;
    prepare_service_containment()?;

    let token = create_service_containment_token();
    let mut cmd = Command::new(&service.command[0]);
    cmd.args(&service.command[1..])
        .current_dir(&service.cwd)
        .env_clear()
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .process_group(0);

    crate::environment::apply_non_unicode(&mut cmd, non_unicode_environment);
    let child_env = create_child_environment(
        environment,
        &service.env,
        &create_injected_service_environment(manifest, service),
        Some((SERVICE_CONTAINMENT_TOKEN_ENV, &token)),
    );
    for (key, value) in child_env {
        cmd.env(key, value);
    }

    crate::sockets::inherit_standard_streams_only(&mut cmd);
    let mut child = match cmd.spawn() {
        Ok(child) => child,
        Err(err) => {
            return Err(format!(
                "start service {}: cannot launch executable {:?} in working directory {:?}: {err}",
                service.name,
                service.command[0],
                service.cwd.display()
            ));
        }
    };

    let pid = child.id() as i32;
    let direct_guard = crate::services::containment::register_direct_child(pid);
    let containment = match ServiceContainment::start(pid, token) {
        Ok(c) => c,
        Err(err) => {
            send_signal_to_group(pid, libc::SIGKILL);
            let _ = child.wait();
            drop(direct_guard);
            return Err(format!("start service {} containment: {err}", service.name));
        }
    };

    let stdout_pipe = child.stdout.take();
    let stderr_pipe = child.stderr.take();
    let abandon_output = Arc::new(AtomicBool::new(false));
    let mut output_threads = Vec::new();
    if let Some(pipe) = stdout_pipe {
        let pipe = AbandonablePipe {
            pipe,
            abandoned: abandon_output.clone(),
        };
        let out = output.clone();
        let name = service.name.clone();
        let attempt = attempt_output.clone();
        output_threads.push(thread::spawn(move || {
            pipe_reader_lines(pipe, (&name, pid), &out, false, &attempt);
        }));
    }
    if let Some(pipe) = stderr_pipe {
        let pipe = AbandonablePipe {
            pipe,
            abandoned: abandon_output.clone(),
        };
        let out = output.clone();
        let name = service.name.clone();
        let attempt = attempt_output;
        output_threads.push(thread::spawn(move || {
            pipe_reader_lines(pipe, (&name, pid), &out, true, &attempt);
        }));
    }

    let exit_state = Arc::new((Mutex::new(None), Condvar::new()));
    let exited_at = Arc::new(Mutex::new(String::new()));
    let waiter_time = exited_at.clone();
    let waiter_state = exit_state.clone();
    let waiter = thread::spawn(move || {
        let code = wait_child_exit_code(&mut child);
        drop(direct_guard);
        let (lock, cvar) = &*waiter_state;
        *waiter_time.lock().expect("exit time") = live::now();
        *lock.lock().expect("exit state lock") = Some(code);
        cvar.notify_all();
    });

    Ok(StartedService {
        started_at: live::now(),
        exited_at,
        file_server: None,
        pid,
        service: service.clone(),
        containment: Some(containment),
        exit_state,
        waiter: Some(waiter),
        output_threads,
        abandon_output,
        shutdown_at: None,
        shutdown_signal: 0,
        last_late_listener_check: None,
    })
}

/// Reports the end of a service's output once devhost abandons it, so a process
/// left running adds nothing to the log after its service stopped.
struct AbandonablePipe<R> {
    pipe: R,
    abandoned: Arc<AtomicBool>,
}

impl<R: std::io::Read> std::io::Read for AbandonablePipe<R> {
    fn read(&mut self, buffer: &mut [u8]) -> std::io::Result<usize> {
        let count = self.pipe.read(buffer)?;
        Ok(if self.abandoned.load(Ordering::Acquire) {
            0
        } else {
            count
        })
    }
}

fn pipe_reader_lines<R: std::io::Read>(
    reader: R,
    (service_name, pid): (&str, i32),
    output: &ServiceOutput,
    is_stderr: bool,
    attempt_output: &AttemptOutputLines,
) {
    let mut buf_reader = BufReader::new(reader);
    let mut line = Vec::new();
    loop {
        line.clear();
        match buf_reader.read_until(b'\n', &mut line) {
            Ok(0) => break,
            Ok(_) => {
                let text = String::from_utf8_lossy(&line);
                let text = text.trim_end_matches(&['\r', '\n'][..]);
                attempt_output.append(format!("[{service_name}] {text}"));
                let stream = if is_stderr {
                    Stream::Stderr
                } else {
                    Stream::Stdout
                };
                output.service_line(stream, (service_name, pid), text);
            }
            Err(err) => {
                attempt_output.append(format!("[{service_name}] {err}"));
                break;
            }
        }
    }
}

fn wait_child_exit_code(child: &mut Child) -> i32 {
    match child.wait() {
        Ok(status) => {
            if let Some(sig) = status.signal() {
                SIGNAL_EXIT_CODE_BASE + sig
            } else {
                status.code().unwrap_or(1)
            }
        }
        Err(_) => 1,
    }
}

/// Stops a service and adds the processes it left running to `left`.
fn stop_started_service(
    started: &mut StartedService,
    grace_period: Duration,
    output: &ServiceOutput,
    left: &mut Vec<LeftProcess>,
) -> Result<(), String> {
    started.signal(libc::SIGTERM);
    finish_service_shutdown(started, grace_period, output, left)
}

fn finish_service_shutdown(
    started: &mut StartedService,
    grace_period: Duration,
    output: &ServiceOutput,
    left: &mut Vec<LeftProcess>,
) -> Result<(), String> {
    let mut stopped = wait_for_service_shutdown(started, grace_period);
    if !stopped {
        started.signal(libc::SIGKILL);
        stopped = wait_for_service_shutdown(started, grace_period);
    }
    let remaining = started.settle_left_processes(grace_period);
    started.wait_and_drain(&remaining);
    // A process left running can start others after its service has stopped.
    let failure = if stopped {
        None
    } else {
        started.shutdown_failure()
    };
    started.close_containment();
    for process in &remaining {
        process.warn(output);
    }
    left.extend(remaining);
    failure.map_or(Ok(()), Err)
}

fn stop_started_services(
    started_services: &mut [StartedService],
    grace_period: Duration,
    progress: &mut ShutdownProgress,
) -> Result<(), String> {
    let mut errors = Vec::new();
    for started in started_services.iter_mut().rev() {
        started.signal(libc::SIGTERM);
    }
    for started in started_services.iter_mut().rev() {
        let result =
            finish_service_shutdown(started, grace_period, &progress.output, &mut progress.left);
        progress.stopped(
            &started.service.name,
            result.as_ref().err().map(String::as_str),
        );
        errors.extend(result.err());
    }
    if errors.is_empty() {
        Ok(())
    } else {
        Err(errors.join("\n"))
    }
}

fn wait_for_service_shutdown(started: &mut StartedService, grace_period: Duration) -> bool {
    let deadline = Instant::now() + grace_period;
    loop {
        started.handle_late_listeners();
        if started.is_stopped() {
            return true;
        }
        if Instant::now() >= deadline {
            started.handle_late_listeners();
            return started.is_stopped();
        }
        thread::sleep(SHUTDOWN_POLL_INTERVAL);
    }
}

fn start_daemon_lifecycle_service(
    manifest: &ResolvedManifest,
    service_name: &str,
    environment: &BTreeMap<String, String>,
    non_unicode_environment: &[(Vec<u8>, Vec<u8>)],
    output: &ServiceOutput,
    cancel: &AtomicBool,
    daemon_output: &DaemonOutput,
) -> Result<(), String> {
    let Some(service) = manifest.services.get(service_name) else {
        return Err(format!("unknown service: {service_name}"));
    };
    let running = read_daemon_lifecycle_status(
        manifest,
        service,
        environment,
        non_unicode_environment,
        output,
        Some(cancel),
    )?;
    if !running {
        run_service_command(
            manifest,
            service,
            &service.lifecycle.start,
            "daemon start",
            environment,
            non_unicode_environment,
            output,
            CommandOptions {
                cancel: Some(cancel),
                keep_output: Some(daemon_output),
            },
        )?;
    }
    match wait_for_startup_health(service, output, cancel, || None) {
        Ok(()) => Ok(()),
        Err(HealthWaitError::Canceled) => Err("canceled".to_owned()),
        Err(HealthWaitError::Failed(msg)) => Err(msg),
    }
}

fn stop_daemon_lifecycle_service(
    manifest: &ResolvedManifest,
    service: &ResolvedService,
    environment: &BTreeMap<String, String>,
    non_unicode_environment: &[(Vec<u8>, Vec<u8>)],
    output: &ServiceOutput,
    daemon_output: &DaemonOutput,
) -> Result<(), String> {
    if !uses_daemon_lifecycle(service) {
        return Ok(());
    }
    // A command cannot launch from a removed directory. The filesystem root always exists and holds no project files for
    // the command to pick up by accident. A status command that cannot find its project could report a live daemon as
    // stopped, so only the stop command runs.
    let relocated = (!service.cwd.is_dir()).then(|| {
        output.warn(
            &service.name,
            &format!(
                "Working directory {} is missing; running the daemon stop command from /.",
                service.cwd.display()
            ),
        );
        ResolvedService {
            cwd: PathBuf::from("/"),
            ..service.clone()
        }
    });
    let service = relocated.as_ref().unwrap_or(service);
    if relocated.is_none() && !service.lifecycle.status.is_empty() {
        let running = read_daemon_lifecycle_status(
            manifest,
            service,
            environment,
            non_unicode_environment,
            output,
            None,
        )?;
        if !running {
            daemon_output.stop(&service.name);
            return Ok(());
        }
    }
    let result = run_service_command(
        manifest,
        service,
        &service.lifecycle.stop,
        "daemon stop",
        environment,
        non_unicode_environment,
        output,
        CommandOptions::default(),
    );
    if result.is_ok() {
        daemon_output.stop(&service.name);
    }
    result
}

fn stop_daemon_lifecycle_services(
    manifest: &ResolvedManifest,
    daemons: &[ResolvedService],
    environment: &BTreeMap<String, String>,
    non_unicode_environment: &[(Vec<u8>, Vec<u8>)],
    output: &ServiceOutput,
    daemon_output: &DaemonOutput,
) -> Result<(), String> {
    let mut progress = ShutdownProgress::new(output.clone(), manifest.name.clone());
    let mut errors = Vec::new();
    for service in daemons.iter().rev() {
        progress.stopping(&service.name);
        let result = stop_daemon_lifecycle_service(
            manifest,
            service,
            environment,
            non_unicode_environment,
            output,
            daemon_output,
        );
        progress.stopped(&service.name, result.as_ref().err().map(String::as_str));
        if let Err(err) = result {
            errors.push(err);
        }
    }
    if errors.is_empty() {
        Ok(())
    } else {
        Err(errors.join("\n"))
    }
}

fn read_daemon_lifecycle_status(
    manifest: &ResolvedManifest,
    service: &ResolvedService,
    environment: &BTreeMap<String, String>,
    non_unicode_environment: &[(Vec<u8>, Vec<u8>)],
    output: &ServiceOutput,
    cancel: Option<&AtomicBool>,
) -> Result<bool, String> {
    if service.lifecycle.status.is_empty() {
        return Ok(false);
    }
    run_service_command_status(
        manifest,
        service,
        &service.lifecycle.status,
        "daemon status",
        environment,
        non_unicode_environment,
        output,
        CommandOptions {
            cancel,
            keep_output: None,
        },
    )
}

#[allow(clippy::too_many_arguments)]
fn run_service_command(
    manifest: &ResolvedManifest,
    service: &ResolvedService,
    command_args: &[String],
    command_label: &str,
    environment: &BTreeMap<String, String>,
    non_unicode_environment: &[(Vec<u8>, Vec<u8>)],
    output: &ServiceOutput,
    options: CommandOptions<'_>,
) -> Result<(), String> {
    if run_service_command_status(
        manifest,
        service,
        command_args,
        command_label,
        environment,
        non_unicode_environment,
        output,
        options,
    )? {
        Ok(())
    } else {
        Err(format!(
            "wait for service {} {command_label} command: exited with non-zero status",
            service.name
        ))
    }
}

#[allow(clippy::too_many_arguments)]
fn run_service_command_status(
    manifest: &ResolvedManifest,
    service: &ResolvedService,
    command_args: &[String],
    command_label: &str,
    environment: &BTreeMap<String, String>,
    non_unicode_environment: &[(Vec<u8>, Vec<u8>)],
    output: &ServiceOutput,
    options: CommandOptions<'_>,
) -> Result<bool, String> {
    if command_args.is_empty() {
        return Err(format!(
            "service {} {command_label} command is empty",
            service.name
        ));
    }
    let mut cmd = Command::new(&command_args[0]);
    cmd.args(&command_args[1..])
        .current_dir(&service.cwd)
        .env_clear()
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .process_group(0);
    crate::environment::apply_non_unicode(&mut cmd, non_unicode_environment);
    for (key, value) in create_child_environment(
        environment,
        &service.env,
        &create_injected_service_environment(manifest, service),
        None,
    ) {
        cmd.env(key, value);
    }
    crate::sockets::inherit_standard_streams_only(&mut cmd);
    let mut child = caddy::ctx(
        cmd.spawn(),
        &format!("start service {} {command_label} command", service.name),
    )?;
    let _direct_guard = crate::services::containment::register_direct_child(child.id() as i32);
    let attempt = Arc::new(AttemptOutputLines::default());
    let mut readers = Readers::default();
    let command_pid = child.id() as i32;
    if let Some(pipe) = child.stdout.take() {
        readers.spawn(
            pipe,
            (service.name.clone(), command_pid),
            output.clone(),
            false,
            attempt.clone(),
        );
    }
    if let Some(pipe) = child.stderr.take() {
        readers.spawn(
            pipe,
            (service.name.clone(), command_pid),
            output.clone(),
            true,
            attempt,
        );
    }
    let mut canceled_at = None;
    let status = loop {
        if let Some(status) = caddy::ctx(
            child.try_wait(),
            &format!("wait for service {} {command_label} command", service.name),
        )? {
            break status;
        }
        if options
            .cancel
            .is_some_and(|cancel| cancel.load(Ordering::Acquire))
        {
            let since = canceled_at.get_or_insert_with(|| {
                send_signal_to_group(child.id() as i32, libc::SIGTERM);
                Instant::now()
            });
            if since.elapsed() >= SHUTDOWN_GRACE_PERIOD {
                send_signal_to_group(child.id() as i32, libc::SIGKILL);
            }
        }
        thread::sleep(SHUTDOWN_POLL_INTERVAL);
    };
    if let Some(owner) = options.keep_output {
        owner.retain(&service.name, readers);
    } else {
        // Let short-lived command output drain before canceling any inherited pipe.
        thread::sleep(Duration::from_millis(25));
        drop(readers);
    }
    if canceled_at.is_some() {
        return Err("canceled".to_owned());
    }
    Ok(status.success())
}

pub fn validate_assigned_auto_port(service: &ResolvedService) -> Result<(), String> {
    if service.port_source != "auto" {
        return Ok(());
    }
    let Some(port) = service.port else {
        return Ok(());
    };
    let addr = format_proxy_address(&service.bind_host, port);
    // A service restarted in place reuses its port, which connections it just closed can still hold on macOS.
    caddy::ctx(
        crate::sockets::bind_released_listener(&addr)
            .map(|listener| crate::sockets::shutdown_listener(&listener)),
        &format!(
            "service {} could not bind its assigned port {port}; use Restart Stack to recover",
            service.name
        ),
    )
}

pub fn should_retry_auto_port_startup(
    service: &ResolvedService,
    startup_error: Option<&str>,
    output_lines: &[String],
    retry_count: usize,
) -> bool {
    if service.port_source != "auto" || retry_count >= MAXIMUM_AUTO_PORT_RETRY_COUNT {
        return false;
    }
    let mut combined = startup_error.unwrap_or_default().to_ascii_lowercase();
    for line in output_lines {
        combined.push('\n');
        combined.push_str(&line.to_ascii_lowercase());
    }
    combined.contains("eaddrinuse") || combined.contains("address already in use")
}

pub fn reassign_auto_port(
    manifest: &ResolvedManifest,
    service_name: &str,
) -> Result<(ResolvedService, ResolvedManifest), String> {
    let Some(mut service) = manifest.services.get(service_name).cloned() else {
        return Err(format!("Unknown service: {service_name}"));
    };
    let mut excluded = BTreeSet::new();
    for other in manifest.services.values() {
        if other.bind_host == service.bind_host
            && let Some(port) = other.port
        {
            excluded.insert(port);
        }
    }
    let next_port = reserve_auto_port(&service.bind_host, &excluded)?;
    if service.health.kind == HealthKind::Tcp && !service.health.fixed_tcp_port {
        service.health.port = Some(next_port);
    }
    service.port = Some(next_port);

    let mut next_manifest = manifest.clone();
    next_manifest
        .services
        .insert(service_name.to_owned(), service.clone());

    if let Some(ref config_manifest) = manifest.configuration {
        let mut preserved = BTreeMap::new();
        for (name, svc) in &next_manifest.services {
            if svc.port_source == "auto"
                && let Some(port) = svc.port
            {
                preserved.insert(name.clone(), port);
            }
        }
        for (name, svc) in &next_manifest.stopped {
            if svc.port_source == "auto"
                && let Some(port) = svc.port
            {
                preserved.insert(name.clone(), port);
            }
        }
        let mut resolved = resolve_service_ports(
            config_manifest,
            &PortResolutionOptions {
                requested: manifest.requested.clone(),
                preserved,
                excluded: BTreeMap::new(),
                domain_suffix: manifest.domain_suffix.clone(),
                remote_mode: manifest.remote.is_some(),
                remote: manifest.remote.clone(),
            },
        )?;
        resolved.caddy = manifest.caddy.clone();
        resolved.manifest_path = manifest.manifest_path.clone();
        resolved.name = manifest.name.clone();
        resolved.service_order = manifest.service_order.clone();
        for (name, selected) in &manifest.services {
            if let Some(next_svc) = resolved.services.get_mut(name) {
                next_svc.cwd = selected.cwd.clone();
                next_svc.serve = selected.serve.clone();
            }
        }
        let updated = resolved.services[service_name].clone();
        return Ok((updated, resolved));
    }

    Ok((service, next_manifest))
}

fn reassign_startup_auto_port(
    manifest: &mut ResolvedManifest,
    service_name: &str,
    output: &ServiceOutput,
) -> Result<(), String> {
    output.warn(
        service_name,
        "Retrying with a new auto port after a bind collision.",
    );
    let (_, next) = reassign_auto_port(manifest, service_name)?;
    *manifest = next;
    Ok(())
}

pub fn validate_service_working_directory(service: &ResolvedService) -> Result<(), String> {
    if !service.serve.is_empty() {
        let meta = match fs::metadata(&service.serve) {
            Ok(meta) => meta,
            Err(err) => {
                return Err(format!(
                    "start service {}: cannot access serve directory {:?}: {err}",
                    service.name, service.serve
                ));
            }
        };
        if !meta.is_dir() {
            return Err(format!(
                "start service {}: serve path {:?} is not a directory",
                service.name, service.serve
            ));
        }
        return Ok(());
    }
    if service.cwd.as_os_str().is_empty() {
        return Ok(());
    }
    let meta = match fs::metadata(&service.cwd) {
        Ok(meta) => meta,
        Err(err) => {
            return Err(format!(
                "start service {}: cannot access working directory {:?} (services.{}.cwd); check the configured cwd path: {err}",
                service.name,
                service.cwd.display(),
                service.name
            ));
        }
    };
    if !meta.is_dir() {
        return Err(format!(
            "start service {}: working directory {:?} (services.{}.cwd) is not a directory; set cwd to a directory",
            service.name,
            service.cwd.display(),
            service.name
        ));
    }
    Ok(())
}

pub fn create_injected_service_environment(
    manifest: &ResolvedManifest,
    service: &ResolvedService,
) -> BTreeMap<String, String> {
    let mut env_map = BTreeMap::new();
    env_map.insert("DEVHOST_BIND_HOST".to_owned(), service.bind_host.clone());
    env_map.insert(
        "DEVHOST_MANIFEST_PATH".to_owned(),
        manifest.manifest_path.to_string_lossy().into_owned(),
    );
    env_map.insert("DEVHOST_SERVICE_NAME".to_owned(), service.name.clone());

    if let Some(port) = service.port
        && service.inject_port
    {
        env_map.insert("PORT".to_owned(), port.to_string());
    }
    if let Some(first_host) = service.hosts.first() {
        env_map.insert("DEVHOST_HOST".to_owned(), first_host.clone());
    }
    if let Some(ref path) = service.path {
        env_map.insert("DEVHOST_PATH".to_owned(), path.clone());
    }
    for group in [&manifest.services, &manifest.stopped] {
        for other in group.values() {
            if let Some(port) = other.port {
                env_map.insert(
                    format!("DEVHOST_PORT_{}", to_env_safe_name(&other.name)),
                    port.to_string(),
                );
            }
        }
    }
    env_map
}

fn to_env_safe_name(name: &str) -> String {
    name.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'0'..=b'9' => b as char,
            b'a'..=b'z' => (b - b'a' + b'A') as char,
            _ => '_',
        })
        .collect()
}

fn create_child_environment(
    base: &BTreeMap<String, String>,
    service_env: &BTreeMap<String, String>,
    injected: &BTreeMap<String, String>,
    extra: Option<(&str, &str)>,
) -> BTreeMap<String, String> {
    let mut merged = base.clone();
    for (k, v) in service_env {
        merged.insert(k.clone(), v.clone());
    }
    for (k, v) in injected {
        merged.insert(k.clone(), v.clone());
    }
    crate::environment::strip_internal_vars(&mut merged);
    if let Some((k, v)) = extra {
        merged.insert(k.to_owned(), v.to_owned());
    }
    merged
}

fn fail_detached_not_ready(
    launch: &LaunchMetadata,
    manifest_name: &str,
    output: &ServiceOutput,
    service_name: &str,
    message: String,
) -> StartStackError {
    if launch.detached
        && let Err(rec_err) = record_detached_failure(&launch.log_path, service_name)
    {
        output.warn(manifest_name, &rec_err);
    }
    StartStackError::Failure(message.into())
}

fn remote_options(
    manifest: &ResolvedManifest,
    caddy_dir: &Path,
) -> Result<Option<crate::remote::Options>, String> {
    let Some(settings) = &manifest.remote else {
        return Ok(None);
    };
    let host = routes::resolve_proxy_host(&manifest.caddy.bind_host)?;
    let state_directory = caddy_dir
        .parent()
        .ok_or_else(|| "Caddy directory requires a state directory".to_owned())?
        .to_owned();
    Ok(Some(crate::remote::Options {
        state_directory,
        manifest_path: manifest.manifest_path.clone(),
        settings: settings.clone(),
        hosts: collect_claimed_hosts(&manifest.services),
        backend: crate::remote::Backend {
            scheme: "https".to_owned(),
            address: routes::format_proxy_address(
                host,
                if manifest.caddy.https_port == 0 {
                    443
                } else {
                    manifest.caddy.https_port
                },
            ),
            root_certificate_path: caddy_dir.join("storage/pki/authorities/local/root.crt"),
        },
    }))
}

pub fn collect_manifest_service_urls(manifest: &ResolvedManifest) -> Vec<String> {
    let mut urls = Vec::new();
    for name in ordered_manifest_service_names(manifest) {
        if let Some(service) = manifest.services.get(&name) {
            urls.extend(read_service_urls(service, manifest));
        }
    }
    urls
}

pub fn log_service_urls(manifest: &ResolvedManifest, output: &ServiceOutput) {
    for service_name in ordered_manifest_service_names(manifest) {
        let Some(service) = manifest.services.get(&service_name) else {
            continue;
        };
        let primary = if service.name == manifest.primary_service {
            " (primary)"
        } else {
            ""
        };
        for url in read_service_urls(service, manifest) {
            output.info(&service.name, &format!("{url}{primary}"));
        }
    }
}

pub fn log_stopped_services(manifest: &ResolvedManifest, output: &ServiceOutput) {
    let stopped = stopped_service_names(manifest);
    if !stopped.is_empty() {
        output.info(
            &manifest.name,
            &format!("not started: {}", stopped.join(", ")),
        );
    }
}

fn ordered_manifest_service_names(manifest: &ResolvedManifest) -> Vec<String> {
    let mut ordered = Vec::new();
    let mut seen = BTreeSet::new();
    for name in &manifest.service_order {
        if manifest.services.contains_key(name) && seen.insert(name.clone()) {
            ordered.push(name.clone());
        }
    }
    for name in manifest.services.keys() {
        if seen.insert(name.clone()) {
            ordered.push(name.clone());
        }
    }
    ordered
}

fn stopped_service_names(manifest: &ResolvedManifest) -> Vec<String> {
    let mut ordered = Vec::new();
    let mut seen = BTreeSet::new();
    for name in &manifest.service_order {
        if manifest.stopped.contains_key(name) && seen.insert(name.clone()) {
            ordered.push(name.clone());
        }
    }
    for name in manifest.stopped.keys() {
        if seen.insert(name.clone()) {
            ordered.push(name.clone());
        }
    }
    ordered
}

fn read_service_urls(service: &ResolvedService, manifest: &ResolvedManifest) -> Vec<String> {
    if manifest.remote.is_some() && service.hosts.is_empty() {
        return Vec::new();
    }
    let https_port = if manifest.remote.is_some() || manifest.caddy.https_port == 0 {
        443
    } else {
        manifest.caddy.https_port
    };
    if !service.hosts.is_empty()
        && let Some(ref raw_path) = service.path
    {
        let path = normalize_managed_service_url_path(raw_path);
        return service
            .hosts
            .iter()
            .map(|host| {
                if path == "/" {
                    format_site_address("https", https_port, host)
                } else {
                    create_managed_url("https", host, https_port, &path)
                }
            })
            .collect();
    }
    let Some(port) = service.port else {
        return Vec::new();
    };
    let Ok(proxy_host) = resolve_proxy_host(&service.bind_host) else {
        return Vec::new();
    };
    vec![format!("http://{}", format_proxy_address(proxy_host, port))]
}

fn normalize_managed_service_url_path(path: &str) -> String {
    if path == "/" || path == "/*" {
        return "/".to_owned();
    }
    if let Some(trimmed) = path.strip_suffix('*')
        && trimmed.ends_with('/')
    {
        return trimmed.to_owned();
    }
    path.to_owned()
}

fn collect_claimed_hosts(services: &BTreeMap<String, ResolvedService>) -> Vec<String> {
    let mut set = BTreeSet::new();
    for service in services.values() {
        for host in &service.hosts {
            set.insert(host.clone());
        }
    }
    set.into_iter().collect()
}

fn collect_manifest_routes(manifest: &ResolvedManifest) -> Vec<ActivateRouteOptions> {
    let access_log_name = stack_access_log_name(manifest);
    let mut list = Vec::new();
    for name in ordered_manifest_service_names(manifest) {
        let Some(service) = manifest.services.get(&name) else {
            continue;
        };
        let Some(port) = service.port else {
            continue;
        };
        if service.hosts.is_empty() {
            continue;
        }
        let path = service.path.clone().unwrap_or_else(|| "/".to_owned());
        for host in &service.hosts {
            list.push(ActivateRouteOptions {
                proxy_local_origin: service.proxy_local_origin,
                app_bind_host: service.bind_host.clone(),
                app_port: port,
                devtools_control_port: None,
                document_injection_port: None,
                host: host.clone(),
                path: path.clone(),
                service_name: service.name.clone(),
                access_log_name: access_log_name.clone(),
            });
        }
    }
    list
}

fn stack_access_log_name(manifest: &ResolvedManifest) -> String {
    if manifest.manifest_path.as_os_str().is_empty() {
        return manifest.name.clone();
    }
    let key = base16ct::lower::encode_string(&Sha256::digest(
        manifest.manifest_path.as_os_str().as_encoded_bytes(),
    ));
    format!("stack-{}", &key[..12])
}

fn stack_manifest_files(configuration: Option<&Manifest>) -> Vec<String> {
    let Some(cfg) = configuration else {
        return Vec::new();
    };
    let mut files: Vec<String> = cfg
        .inputs
        .files
        .iter()
        .map(|p| p.to_string_lossy().into_owned())
        .collect();
    files.push(cfg.manifest_path.to_string_lossy().into_owned());
    files
}

fn is_managed_service(service: &ResolvedService) -> bool {
    service.managed || !service.command.is_empty() || !service.serve.is_empty()
}

fn uses_daemon_lifecycle(service: &ResolvedService) -> bool {
    service.lifecycle.mode == "daemon"
}

fn read_current_environment() -> BTreeMap<String, String> {
    crate::environment::unicode()
}

fn format_pid_list(pids: &[i32]) -> String {
    pids.iter()
        .map(ToString::to_string)
        .collect::<Vec<_>>()
        .join(", ")
}

fn format_listener_address(bind_host: &str, port: u16) -> String {
    if bind_host.is_empty() {
        format!("port {port}")
    } else {
        format_proxy_address(bind_host, port)
    }
}

pub fn format_overlap_for_cwd(
    overlap: &ManifestOverlapError,
    cwd: &Path,
    env_manifest: Option<&Path>,
) -> String {
    let default_target = match env_manifest {
        Some(path) if path.is_absolute() => Some(path.to_path_buf()),
        Some(path) => Some(cwd.join(path)),
        None => crate::manifest::resolve_path(cwd, None).ok(),
    };
    if let Some(target) = default_target
        && same_file(&target, Path::new(&overlap.owner.manifest_path))
    {
        return overlap.message("devhost stop");
    }
    overlap.default_message()
}

fn same_file(left: &Path, right: &Path) -> bool {
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        match (fs::metadata(left), fs::metadata(right)) {
            (Ok(a), Ok(b)) => a.dev() == b.dev() && a.ino() == b.ino(),
            _ => false,
        }
    }
    #[cfg(not(unix))]
    {
        fs::canonicalize(left).ok() == fs::canonicalize(right).ok()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::manifest::read_manifest;
    use std::net::TcpListener;

    #[test]
    fn auto_port_validation_waits_for_connections_a_stopped_server_closed() {
        use std::{io::Read, net::TcpStream};

        let fixture = tempfile::tempdir().unwrap();
        fs::write(
            fixture.path().join("devhost.toml"),
            "name = \"demo\"\n[services.api]\ncommand = [\"true\"]\nport = \"auto\"\nhost = \"api\"\n",
        )
        .unwrap();
        let manifest = read_manifest(fixture.path(), None).unwrap();
        let resolved = resolve_service_ports(&manifest, &PortResolutionOptions::default()).unwrap();
        let mut api = resolved.services["api"].clone();
        fs::write(fixture.path().join("note.txt"), "served").unwrap();
        let mut server =
            super::super::serve::FileServer::start(fixture.path(), &format!("{}:0", api.bind_host))
                .unwrap();
        let address: std::net::SocketAddr = format!("{}:{}", api.bind_host, server.port())
            .parse()
            .unwrap();
        api.port = Some(address.port());
        let mut client = TcpStream::connect(address).unwrap();
        std::io::Write::write_all(
            &mut client,
            b"GET /note.txt HTTP/1.1\r\nHost: localhost\r\n\r\n",
        )
        .unwrap();
        let mut response = Vec::new();
        while !response.ends_with(b"served") {
            let mut bytes = [0; 4096];
            let count = client.read(&mut bytes).unwrap();
            assert_ne!(count, 0, "response ended before the file body");
            response.extend_from_slice(&bytes[..count]);
        }
        // The server closes first, as a stopped service does, and the client closes its end a moment later.
        server.stop();
        assert_eq!(client.read(&mut [0]).unwrap(), 0);
        let closer = thread::spawn(move || {
            thread::sleep(Duration::from_millis(200));
            drop(client);
        });
        validate_assigned_auto_port(&api).unwrap();
        closer.join().unwrap();
        // A port another process still listens on fails at once.
        let occupied = TcpListener::bind(address).unwrap();
        let attempted = std::time::Instant::now();
        assert!(
            validate_assigned_auto_port(&api)
                .unwrap_err()
                .contains("could not bind its assigned port")
        );
        assert!(attempted.elapsed() < Duration::from_secs(1));
        drop(occupied);
    }

    #[test]
    fn file_service_moves_off_an_automatic_port_taken_before_its_bind() {
        use std::{io::Read, net::TcpStream};

        let fixture = tempfile::tempdir().unwrap();
        fs::create_dir(fixture.path().join("public")).unwrap();
        fs::write(fixture.path().join("public/note.txt"), "served").unwrap();
        fs::write(
            fixture.path().join("devhost.toml"),
            "name = \"demo\"\n[services.files]\nserve = \"public\"\nhost = \"files\"\n",
        )
        .unwrap();
        let manifest = read_manifest(fixture.path(), None).unwrap();
        let mut resolved =
            resolve_service_ports(&manifest, &PortResolutionOptions::default()).unwrap();
        let reserved = resolved.services["files"].clone();
        assert_eq!(reserved.port_source, "auto");
        // Another process binds the reserved port after resolution released it.
        let taken = TcpListener::bind(format_proxy_address(
            &reserved.bind_host,
            reserved.port.unwrap(),
        ))
        .unwrap();
        let (output, buffer) = crate::cliout::capture::combined(cli_command_kit::Mode::Agent);
        let cancel = AtomicBool::new(false);
        let (exit_tx, _exit_rx) = mpsc::channel();
        let start = |manifest: &mut ResolvedManifest, ports| {
            start_service_with_retries(
                manifest,
                "files",
                &BTreeMap::new(),
                &[],
                &output,
                Duration::from_secs(1),
                ServiceStartContext {
                    live: None,
                    cancel: &cancel,
                    exit_tx: &exit_tx,
                    ports,
                },
            )
        };

        let mut preserved = resolved.clone();
        match start(&mut preserved, PortReassignment::Preserve) {
            Err(StartServiceError::Failed { message, .. }) => assert!(
                message.contains("could not bind its assigned port")
                    && message.contains("use Restart Stack to recover"),
                "{message}"
            ),
            _ => panic!("a preserved port that is taken must fail the start"),
        }

        let Ok(mut started) = start(&mut resolved, PortReassignment::Allowed) else {
            panic!("a taken automatic port must move to a free one");
        };
        let moved = resolved.services["files"].port.unwrap();
        assert_ne!(moved, reserved.port.unwrap());
        assert_eq!(started.service.port, Some(moved));
        assert!(
            buffer
                .text()
                .contains("Retrying with a new auto port after a bind collision."),
            "{}",
            buffer.text()
        );
        let mut client =
            TcpStream::connect(format_proxy_address(&reserved.bind_host, moved)).unwrap();
        std::io::Write::write_all(
            &mut client,
            b"GET /note.txt HTTP/1.1\r\nHost: files.localhost\r\nConnection: close\r\n\r\n",
        )
        .unwrap();
        let mut response = String::new();
        client.read_to_string(&mut response).unwrap();
        assert!(response.ends_with("served"), "{response}");
        stop_started_service(
            &mut started,
            Duration::from_secs(1),
            &output,
            &mut Vec::new(),
        )
        .unwrap();
        drop(taken);
    }

    #[test]
    fn injects_env_retries_auto_ports_and_validates_working_dirs() {
        let fixture = tempfile::tempdir().unwrap();
        let root = fixture.path();
        fs::write(
            root.join("devhost.toml"),
            r#"
name = "demo"

[services.api-v1]
command = ["echo", "{{services.api-v1.port}}"]
port = "auto"
host = "api"
path = "/v1/*"

[services.worker]
command = ["echo", "hi"]
[services.worker.health]
process = true
"#,
        )
        .unwrap();

        let manifest = read_manifest(root, None).unwrap();
        let resolved = resolve_service_ports(
            &manifest,
            &PortResolutionOptions {
                requested: vec!["api-v1".to_owned()],
                ..PortResolutionOptions::default()
            },
        )
        .unwrap();

        let api = &resolved.services["api-v1"];
        let injected = create_injected_service_environment(&resolved, api);
        assert_eq!(injected["DEVHOST_SERVICE_NAME"], "api-v1");
        assert_eq!(injected["DEVHOST_HOST"], "api.localhost");
        assert_eq!(injected["DEVHOST_PATH"], "/v1/*");
        assert_eq!(injected["PORT"], api.port.unwrap().to_string());
        assert_eq!(
            injected["DEVHOST_PORT_API_V1"],
            api.port.unwrap().to_string()
        );
        assert!(should_retry_auto_port_startup(
            api,
            Some("listen tcp: bind: address already in use"),
            &[],
            0
        ));
        assert!(!should_retry_auto_port_startup(
            api,
            Some("bind: address already in use"),
            &[],
            MAXIMUM_AUTO_PORT_RETRY_COUNT
        ));

        let old_port = api.port.unwrap();
        let (reassigned, next_manifest) = reassign_auto_port(&resolved, "api-v1").unwrap();
        assert_ne!(reassigned.port.unwrap(), old_port);
        assert_eq!(
            next_manifest.services["api-v1"].command,
            vec!["echo", &reassigned.port.unwrap().to_string()]
        );

        let mut bad_cwd = api.clone();
        bad_cwd.cwd = root.join("missing");
        assert!(
            validate_service_working_directory(&bad_cwd)
                .unwrap_err()
                .contains("cannot access working directory")
        );
        let file_path = root.join("devhost.toml");
        bad_cwd.cwd = file_path.clone();
        assert!(
            validate_service_working_directory(&bad_cwd)
                .unwrap_err()
                .contains("is not a directory")
        );
        bad_cwd.serve = file_path.to_string_lossy().into_owned();
        assert!(
            validate_service_working_directory(&bad_cwd)
                .unwrap_err()
                .contains("serve path")
        );

        let overlap = ManifestOverlapError {
            version: String::new(),
            manifest_path: file_path.to_string_lossy().into_owned(),
            owner: crate::caddy::stacks::StackOwner {
                manifest_path: file_path.to_string_lossy().into_owned(),
                pid: 42,
            },
            stack_name: "demo".to_owned(),
        };
        assert!(
            format_overlap_for_cwd(&overlap, root, None)
                .contains("stop that stack with devhost stop before starting this one")
        );
        assert!(
            format_overlap_for_cwd(&overlap, root, Some(&root.join("other/devhost.toml")))
                .contains("devhost stop --manifest")
        );
        assert_eq!(
            describe_shutdown_signal(libc::SIGINT),
            "SIGINT (Ctrl-C) (signal 2)"
        );
        assert_eq!(describe_shutdown_signal(libc::SIGHUP), "SIGHUP (signal 1)");
        assert_eq!(
            describe_shutdown_signal(libc::SIGTERM),
            "SIGTERM (signal 15)"
        );

        // Exercise early-exit failure in start_service_with_retries, SIGKILL escalation, and daemon error paths.
        let out_buf: Arc<Mutex<Vec<u8>>> = Arc::default();
        let err_buf: Arc<Mutex<Vec<u8>>> = Arc::default();
        #[derive(Clone)]
        struct Capture(Arc<Mutex<Vec<u8>>>);
        impl std::io::Write for Capture {
            fn write(&mut self, b: &[u8]) -> std::io::Result<usize> {
                self.0.lock().unwrap().extend_from_slice(b);
                Ok(b.len())
            }
            fn flush(&mut self) -> std::io::Result<()> {
                Ok(())
            }
        }
        let output = ServiceOutput::new(
            cli_command_kit::Mode::Human,
            Box::new(Capture(out_buf.clone())),
            Box::new(Capture(err_buf.clone())),
            &["demo", "crasher", "stubborn", "bad-daemon"],
        );
        let cancel = AtomicBool::new(false);
        let (tx, _rx) = mpsc::channel();
        let mut crash_manifest = resolved.clone();
        let crash_port = TcpListener::bind("127.0.0.1:0")
            .unwrap()
            .local_addr()
            .unwrap()
            .port();
        let crash_svc = ResolvedService {
            proxy_local_origin: false,
            bind_host: "127.0.0.1".to_owned(),
            command: vec![
                "sh".to_owned(),
                "-c".to_owned(),
                "echo boom >&2; exit 7".to_owned(),
            ],
            serve: String::new(),
            cwd: root.to_path_buf(),
            depends_on: Vec::new(),
            env: BTreeMap::new(),
            health: crate::services::resolve::ResolvedHealthConfig {
                fixed_tcp_port: false,
                host: Some("127.0.0.1".to_owned()),
                interval_ms: 20,
                kind: HealthKind::Tcp,
                port: Some(crash_port),
                retries: 0,
                timeout_ms: 1000,
                url: None,
            },
            hosts: vec!["crash.localhost".to_owned()],
            inject_port: false,
            lifecycle: Default::default(),
            managed: true,
            name: "crasher".to_owned(),
            path: Some("/".to_owned()),
            port: Some(crash_port),
            port_source: "fixed".to_owned(),
            watch: Vec::new(),
        };
        crash_manifest
            .services
            .insert("crasher".to_owned(), crash_svc.clone());
        let err = match start_service_with_retries(
            &mut crash_manifest,
            "crasher",
            &BTreeMap::new(),
            &[],
            &output,
            Duration::from_millis(200),
            ServiceStartContext {
                live: None,
                cancel: &cancel,
                exit_tx: &tx,
                ports: PortReassignment::Allowed,
            },
        ) {
            Err(StartServiceError::Failed { message, .. }) => message,
            _ => panic!("expected early-exit failure"),
        };
        assert!(err.contains("exited before passing its health check with code 7"));

        // Exercise SIGKILL escalation on stubborn process.
        let mut stubborn_svc = crash_svc.clone();
        stubborn_svc.name = "stubborn".to_owned();
        stubborn_svc.command = vec![
            "sh".to_owned(),
            "-c".to_owned(),
            "trap '' TERM; exec sleep 30".to_owned(),
        ];
        stubborn_svc.port = None;
        stubborn_svc.health.kind = HealthKind::Process;
        stubborn_svc.health.port = None;
        crash_manifest
            .services
            .insert("stubborn".to_owned(), stubborn_svc.clone());
        let mut started = start_service_process(
            &crash_manifest,
            &stubborn_svc,
            &BTreeMap::new(),
            &[],
            &output,
            Arc::new(AttemptOutputLines::default()),
        )
        .unwrap();
        std::thread::sleep(Duration::from_millis(50));
        stop_started_service(
            &mut started,
            Duration::from_millis(100),
            &output,
            &mut Vec::new(),
        )
        .unwrap();

        // Exercise daemon start/stop failure & URL formatting for subpath and direct bind host.
        let mut bad_daemon = stubborn_svc;
        bad_daemon.name = "bad-daemon".to_owned();
        bad_daemon.lifecycle = crate::manifest::ServiceLifecycleConfig {
            mode: "daemon".to_owned(),
            start: vec!["sh".to_owned(), "-c".to_owned(), "exit 3".to_owned()],
            status: vec!["sh".to_owned(), "-c".to_owned(), "exit 1".to_owned()],
            stop: vec!["sh".to_owned(), "-c".to_owned(), "exit 4".to_owned()],
        };
        crash_manifest
            .services
            .insert("bad-daemon".to_owned(), bad_daemon.clone());
        assert!(
            start_daemon_lifecycle_service(
                &crash_manifest,
                "bad-daemon",
                &BTreeMap::new(),
                &[],
                &output,
                &cancel,
                &DaemonOutput::default(),
            )
            .unwrap_err()
            .contains("daemon start command")
        );
        bad_daemon.lifecycle.status = vec!["sh".to_owned(), "-c".to_owned(), "exit 0".to_owned()];
        assert!(
            stop_daemon_lifecycle_services(
                &crash_manifest,
                &[bad_daemon],
                &BTreeMap::new(),
                &[],
                &output,
                &DaemonOutput::default(),
            )
            .unwrap_err()
            .contains("daemon stop command")
        );
        log_service_urls(&crash_manifest, &output);
        log_stopped_services(&crash_manifest, &output);

        // Exercise empty daemon command error and shutdown_failure reporting.
        assert!(
            run_service_command(
                &crash_manifest,
                &crash_svc,
                &[],
                "daemon start",
                &BTreeMap::new(),
                &[],
                &output,
                CommandOptions::default(),
            )
            .unwrap_err()
            .contains("command is empty")
        );
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let listen_port = listener.local_addr().unwrap().port();
        let mut fake_svc = crash_svc.clone();
        fake_svc.port = Some(listen_port);
        let mut fake_started = StartedService {
            started_at: String::new(),
            exited_at: Arc::new(Mutex::new(String::new())),
            file_server: None,
            pid: std::process::id() as i32,
            service: fake_svc,
            containment: None,
            exit_state: Arc::new((Mutex::new(None), Condvar::new())),
            waiter: None,
            output_threads: Vec::new(),
            abandon_output: Arc::default(),
            shutdown_at: Some(Instant::now()),
            shutdown_signal: libc::SIGTERM,
            last_late_listener_check: None,
        };
        let failure_msg = fake_started.shutdown_failure().unwrap();
        assert!(failure_msg.contains("root process is still running"));
        assert!(failure_msg.contains("listener still active"));
        fake_started.handle_late_listeners();
        drop(listener);
    }
    /// Outlives SIGTERM and writes its PID to `pid`.
    const STUBBORN_DESCENDANT: &str =
        r#"sh -c 'trap "" TERM; echo $$ > pid.tmp; mv pid.tmp pid; exec sleep 300' & wait"#;

    /// A running service whose processes a test owns.
    struct ServiceFixture {
        started: StartedService,
        output: ServiceOutput,
        buffer: crate::cliout::capture::Buffer,
        root: tempfile::TempDir,
    }

    impl ServiceFixture {
        fn start(script: &str) -> Self {
            let root = tempfile::tempdir().unwrap();
            fs::write(
                root.path().join("devhost.toml"),
                format!(
                    "name = \"demo\"\n[services.api]\ncommand = [\"sh\", \"-c\", {script:?}]\nhealth.process = true\n"
                ),
            )
            .unwrap();
            let manifest = resolve_service_ports(
                &read_manifest(root.path(), None).unwrap(),
                &PortResolutionOptions::default(),
            )
            .unwrap();
            let (output, buffer) = crate::cliout::capture::combined(cli_command_kit::Mode::Agent);
            let environment = std::env::var("PATH")
                .map(|path| BTreeMap::from([("PATH".to_owned(), path)]))
                .unwrap_or_default();
            let started = start_service_process(
                &manifest,
                &manifest.services["api"],
                &environment,
                &[],
                &output,
                Arc::default(),
            )
            .unwrap();
            Self {
                started,
                output,
                buffer,
                root,
            }
        }

        fn refuse_signals(&mut self, send_signal: fn(i32, &str, i32) -> std::io::Result<()>) {
            self.started.containment.as_mut().unwrap().send_signal = send_signal;
        }

        /// Waits until the stubborn descendant runs and containment tracks it.
        fn wait_for_descendant(&self) -> i32 {
            let containment = self.started.containment.as_ref().unwrap();
            let deadline = Instant::now() + Duration::from_secs(10);
            loop {
                if let Ok(text) = fs::read_to_string(self.root.path().join("pid"))
                    && let Ok(pid) = text.trim().parse()
                    && containment.live_descendant_pids().contains(&pid)
                {
                    return pid;
                }
                assert!(
                    Instant::now() < deadline,
                    "service did not start its process: {}",
                    self.buffer.text()
                );
                thread::sleep(Duration::from_millis(20));
            }
        }

        /// Stops the service, which must succeed at once and name `pid` once.
        fn stop_leaving(&mut self, pid: i32) {
            let mut left = Vec::new();
            let stopping = Instant::now();
            let result = stop_started_service(
                &mut self.started,
                SHUTDOWN_GRACE_PERIOD,
                &self.output,
                &mut left,
            );
            let elapsed = stopping.elapsed();
            assert_eq!(result, Ok(()));
            assert!(elapsed < SHUTDOWN_GRACE_PERIOD / 2, "{elapsed:?}");
            assert!(crate::procid::is_process_alive(pid));
            let process = LeftProcess {
                service: "api".to_owned(),
                pid,
            };
            assert!(left.contains(&process), "{left:?}");
            let line = format!(
                "[api:{pid}] WARN left process {pid} running; devhost may not signal it (it runs as another user)"
            );
            let text = self.buffer.text();
            assert_eq!(text.matches(&line).count(), 1, "{text}");
        }
    }

    struct KillOnDrop(i32);
    impl Drop for KillOnDrop {
        fn drop(&mut self) {
            send_signal_to_pid(self.0, libc::SIGKILL);
        }
    }

    #[test]
    fn stop_leaves_and_names_a_descendant_it_may_not_signal() {
        let mut service = ServiceFixture::start(STUBBORN_DESCENDANT);
        let pid = service.wait_for_descendant();
        let _cleanup = KillOnDrop(pid);
        service.refuse_signals(|pid, _, _| {
            // SAFETY: getpgid reads the process group of a positive PID.
            if unsafe { libc::getpgid(pid) } == pid {
                return Ok(());
            }
            Err(std::io::Error::from_raw_os_error(libc::EPERM))
        });
        service.stop_leaving(pid);
    }

    #[test]
    fn stop_leaves_and_names_a_root_process_it_may_not_signal() {
        let mut service = ServiceFixture::start("trap '' TERM; echo ready; exec sleep 300");
        let pid = service.started.pid;
        let _cleanup = KillOnDrop(pid);
        let deadline = Instant::now() + Duration::from_secs(10);
        while !service.buffer.text().contains("ready") {
            assert!(Instant::now() < deadline, "service did not start");
            thread::sleep(Duration::from_millis(20));
        }
        service.refuse_signals(|_, _, _| Err(std::io::Error::from_raw_os_error(libc::EPERM)));
        service.stop_leaving(pid);
    }

    /// The system itself refuses these signals. Runs the machine's own `sudo`,
    /// and only where it asks for no password.
    #[test]
    fn stop_leaves_and_names_a_descendant_running_as_root() {
        fn sudo(args: &[&str]) -> bool {
            Command::new("sudo")
                .arg("-n")
                .args(args)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status()
                .is_ok_and(|status| status.success())
        }
        struct SudoKill(i32);
        impl Drop for SudoKill {
            fn drop(&mut self) {
                sudo(&["kill", "-KILL", &self.0.to_string()]);
            }
        }
        // SAFETY: geteuid has no arguments or side effects.
        if unsafe { libc::geteuid() } == 0 || !sudo(&["true"]) {
            return;
        }
        let mut service = ServiceFixture::start(&format!("sudo -n {STUBBORN_DESCENDANT}"));
        let pid = service.wait_for_descendant();
        let cleanup = SudoKill(pid);
        service.stop_leaving(pid);
        drop(cleanup);
        let deadline = Instant::now() + Duration::from_secs(10);
        while crate::procid::is_process_alive(pid) {
            assert!(Instant::now() < deadline, "process {pid} did not exit");
            thread::sleep(Duration::from_millis(20));
        }
    }
}
