use super::*;

fn binary() -> PathBuf {
    std::env::var_os("DEVHOST_STACK_TEST_BINARY")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(env!("CARGO_BIN_EXE_devhost")))
}

#[test]
fn start_inherits_opaque_environment_values_and_accepts_negative_idle_timeout() {
    let fixture = tempfile::tempdir().unwrap();
    let root = fixture.path();
    let caddy = LiveCaddyGuard::start(root);
    let config = write_config(root, &caddy.settings);
    fs::write(root.join("devhost.toml"), "name='opaque'\n[devtools]\nidleTimeout='-1s'\n[services.worker]\ncommand=['sh','-c','printf %s \"$OPAQUE\" > opaque; printf %s \"$cwd\" > literal; : > ready; exec sleep 30']\nhealth.process=true\n[services.worker.env]\ncwd='literal-value'\n").unwrap();
    let mut process = ServeProcess(Some(
        Command::new(binary())
            .arg("start")
            .current_dir(root)
            .env("AGENT", "1")
            .env("DEVHOST_CONFIG_DIR", config.parent().unwrap())
            .env("DEVHOST_STATE_DIR", root.join("state"))
            .env("OPAQUE", std::ffi::OsString::from_vec(vec![b'a', 0xff]))
            .env(std::ffi::OsString::from_vec(vec![0xff]), "opaque-key")
            .env_remove("BASH_ENV")
            .env_remove("DEVHOST_MANIFEST")
            .stdout(fs::File::create(root.join("stdout")).unwrap())
            .stderr(fs::File::create(root.join("stderr")).unwrap())
            .process_group(0)
            .spawn()
            .unwrap(),
    ));
    assert!(
        wait_until(Duration::from_secs(10), || root.join("ready").exists()),
        "{}",
        fs::read_to_string(root.join("stderr")).unwrap()
    );
    assert_eq!(fs::read(root.join("opaque")).unwrap(), [b'a', 0xff]);
    assert_eq!(
        fs::read_to_string(root.join("literal")).unwrap(),
        "literal-value"
    );
    assert_eq!(process.stop(libc::SIGINT).code(), Some(130));
}

#[test]
fn https_health_negotiates_http2_and_rejects_non_success_status() {
    verify_https_health(true);
}

#[test]
fn https_health_rejects_an_untrusted_certificate_before_sending_http() {
    verify_https_health(false);
}

fn verify_https_health(trusted_certificate: bool) {
    use rustls_pki_types::pem::PemObject;
    let fixture = tempfile::tempdir().unwrap();
    let root = fixture.path();
    let cert = root.join("server.pem");
    let key = root.join("key.pem");
    let authority = if cfg!(target_os = "macos") && trusted_certificate {
        let trusted = std::env::var_os("DEVHOST_HEALTH_TRUST_DIR")
            .map(PathBuf::from)
            .expect("macOS HTTPS health comparison requires a trusted isolated certificate fixture; see the Rust parity runbook");
        fs::copy(trusted.join("server.pem"), &cert).unwrap();
        fs::copy(trusted.join("server.key"), &key).unwrap();
        let authority = root.join("root.pem");
        fs::copy(trusted.join("root.pem"), &authority).unwrap();
        authority
    } else {
        // Keep certificate extensions independent of the platform openssl.cnf.
        let openssl_config = root.join("openssl.cnf");
        fs::write(
        &openssl_config,
        "[req]\nprompt=no\ndistinguished_name=subject\nx509_extensions=server\n[subject]\nCN=localhost\n[server]\nsubjectAltName=IP:127.0.0.1\nbasicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\n",
    )
    .unwrap();
        let generated = Command::new("openssl")
            .args([
                "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-config",
            ])
            .arg(&openssl_config)
            .arg("-keyout")
            .arg(&key)
            .arg("-out")
            .arg(&cert)
            .output()
            .unwrap();
        assert!(
            generated.status.success(),
            "{}",
            String::from_utf8_lossy(&generated.stderr)
        );
        cert.clone()
    };
    #[expect(
        deprecated,
        reason = "Verify health checks using the configured release TLS provider"
    )]
    let provider = rustls::crypto::ring::default_provider();
    let mut tls = rustls::ServerConfig::builder_with_provider(Arc::new(provider))
        .with_safe_default_protocol_versions()
        .unwrap()
        .with_no_client_auth()
        .with_single_cert(
            vec![rustls_pki_types::CertificateDer::from_pem_file(&cert).unwrap()],
            rustls_pki_types::PrivateKeyDer::from_pem_file(&key).unwrap(),
        )
        .unwrap();
    tls.alpn_protocols = vec![b"h2".to_vec()];
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    listener.set_nonblocking(true).unwrap();
    let (shutdown, done) = tokio::sync::oneshot::channel();
    let statuses = Arc::new(Mutex::new(Vec::new()));
    let observed = statuses.clone();
    let probe_times = Arc::new(Mutex::new(Vec::new()));
    let observed_times = probe_times.clone();
    let attempts = Arc::new(std::sync::atomic::AtomicUsize::new(0));
    let observed_attempts = attempts.clone();
    let server = thread::spawn(move || {
        tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap().block_on(async move {
            let listener = tokio::net::TcpListener::from_std(listener).unwrap();
            let acceptor = tokio_rustls::TlsAcceptor::from(Arc::new(tls));
            let mut connections = tokio::task::JoinSet::new();
            tokio::pin!(done);
            loop {
                tokio::select! {
                    _ = &mut done => break,
                    socket = listener.accept() => {
                        let (socket, _) = socket.unwrap();
                        observed_attempts.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
                        let acceptor = acceptor.clone();
                        let observed = observed.clone();
                        let observed_times = observed_times.clone();
                        connections.spawn(async move {
                            let Ok(socket) = acceptor.accept(socket).await else { return; };
                            assert_eq!(socket.get_ref().1.alpn_protocol(), Some(b"h2".as_slice()));
                            let service = hyper::service::service_fn(move |request: hyper::Request<hyper::body::Incoming>| {
                                let status = {
                                    let mut statuses = observed.lock().unwrap();
                                    let status = if request.uri().path() == "/ok" || (request.uri().path() == "/eventually" && statuses.len() >= 2) { 200 } else { 503 };
                                    statuses.push(status);
                                    status
                                };
                                observed_times.lock().unwrap().push(Instant::now());
                                async move { Ok::<_, std::convert::Infallible>(hyper::Response::builder().status(status).body(http_body_util::Empty::<hyper::body::Bytes>::new()).unwrap()) }
                            });
                            let _ = hyper::server::conn::http2::Builder::new(hyper_util::rt::TokioExecutor::new()).serve_connection(hyper_util::rt::TokioIo::new(socket), service).await;
                        });
                    }
                }
            }
            connections.shutdown().await;
        });
    });
    struct Server(
        Option<tokio::sync::oneshot::Sender<()>>,
        Option<thread::JoinHandle<()>>,
    );
    impl Drop for Server {
        fn drop(&mut self) {
            let _ = self.0.take().unwrap().send(());
            self.1.take().unwrap().join().unwrap();
        }
    }
    let _server = Server(Some(shutdown), Some(server));
    let caddy = LiveCaddyGuard::start(root);
    let config = write_config(root, &caddy.settings);
    let paths: &[&str] = if trusted_certificate {
        &["/ok", "/unavailable", "/eventually", "/deadline"]
    } else {
        &["/ok"]
    };
    for &path in paths {
        statuses.lock().unwrap().clear();
        probe_times.lock().unwrap().clear();
        let timing_case = matches!(path, "/eventually" | "/deadline");
        let interval = if timing_case { 300 } else { 50 };
        let timeout = match path {
            "/deadline" => 1200,
            "/eventually" => 5000,
            _ => 1000,
        };
        let retries = if timing_case { 0 } else { 1 };
        fs::write(root.join("devhost.toml"), format!("name='h2-health'\n[services.worker]\ncommand=['sleep','30']\nport='auto'\nhost='h2-health'\n[services.worker.health]\nhttp='https://127.0.0.1:{port}{path}'\ninterval={interval}\ntimeout={timeout}\nretries={retries}\n")).unwrap();
        let selected_authority = if trusted_certificate {
            authority.clone()
        } else {
            // Supply a valid, unrelated CA so rejection exercises the TLS
            // handshake rather than an unreadable trust configuration.
            caddy
                .caddy_dir
                .join("storage/pki/authorities/local/root.crt")
        };
        assert!(selected_authority.is_file());
        let mut process = ServeProcess(Some(
            Command::new(binary())
                .arg("start")
                .current_dir(root)
                .env("AGENT", "1")
                .env("SSL_CERT_FILE", &selected_authority)
                .env("SSL_CERT_DIR", root.join("empty-ca-directory"))
                .env("DEVHOST_CONFIG_DIR", config.parent().unwrap())
                .env("DEVHOST_STATE_DIR", root.join("state"))
                .env_remove("BASH_ENV")
                .env_remove("DEVHOST_MANIFEST")
                .stdout(fs::File::create(root.join("stdout")).unwrap())
                .stderr(fs::File::create(root.join("stderr")).unwrap())
                .process_group(0)
                .spawn()
                .unwrap(),
        ));
        assert!(
            wait_until(Duration::from_secs(8), || {
                if trusted_certificate {
                    statuses
                        .lock()
                        .unwrap()
                        .contains(&if matches!(path, "/ok" | "/eventually") {
                            200
                        } else {
                            503
                        })
                } else {
                    attempts.load(std::sync::atomic::Ordering::SeqCst) > 0
                }
            }),
            "stdout: {}\nstderr: {}",
            fs::read_to_string(root.join("stdout")).unwrap(),
            fs::read_to_string(root.join("stderr")).unwrap()
        );
        if trusted_certificate && matches!(path, "/ok" | "/eventually") {
            assert!(
                wait_until(Duration::from_secs(5), || {
                    caddy::stacks::read_live_stacks(&caddy.caddy_dir)
                        .unwrap()
                        .iter()
                        .any(|owner| {
                            ureq::get(format!(
                                "http://127.0.0.1:{}/__devhost__/stack-info",
                                owner.control_port
                            ))
                            .call()
                            .ok()
                            .and_then(|mut response| response.body_mut().read_to_string().ok())
                            .and_then(|body| serde_json::from_str::<serde_json::Value>(&body).ok())
                            .is_some_and(|snapshot| {
                                snapshot["starting"] == false
                                    && snapshot["services"][0]["state"] == "ready"
                            })
                        })
                }),
                "{}",
                fs::read_to_string(root.join("stdout")).unwrap()
            );
            assert_eq!(process.stop(libc::SIGINT).code(), Some(130));
        } else {
            // Health failures are errors, so they arrive on stderr.
            assert!(wait_until(Duration::from_secs(5), || fs::read_to_string(
                root.join("stderr")
            )
            .unwrap()
            .contains("startup health check failed")));
            if path == "/deadline" {
                assert!(
                    fs::read_to_string(root.join("stderr"))
                        .unwrap()
                        .contains(&format!("did not pass its health check within {timeout}ms"))
                );
                assert!(probe_times.lock().unwrap()[0].elapsed() >= Duration::from_millis(800));
            }
            assert!(wait_until(Duration::from_secs(8), || {
                caddy::stacks::read_live_stacks(&caddy.caddy_dir)
                    .unwrap()
                    .iter()
                    .any(|owner| {
                        ureq::get(format!(
                            "http://127.0.0.1:{}/__devhost__/stack-info",
                            owner.control_port
                        ))
                        .call()
                        .ok()
                        .and_then(|mut response| response.body_mut().read_to_string().ok())
                        .and_then(|body| serde_json::from_str::<serde_json::Value>(&body).ok())
                        .is_some_and(|snapshot| {
                            snapshot["starting"] == false
                                && snapshot["services"][0]["state"] != "ready"
                        })
                    })
            }));
            assert_eq!(
                process.stop(libc::SIGINT).code(),
                Some(130),
                "stdout: {}\nstderr: {}",
                fs::read_to_string(root.join("stdout")).unwrap(),
                fs::read_to_string(root.join("stderr")).unwrap()
            );
        }
        if !trusted_certificate {
            assert!(statuses.lock().unwrap().is_empty());
        }
        if timing_case {
            let times = probe_times.lock().unwrap();
            assert!(times.len() >= 3, "{path}: {times:?}");
            for pair in times[..3].windows(2) {
                assert!(
                    pair[1].duration_since(pair[0]) >= Duration::from_millis(250),
                    "{path}: probe interval was ignored: {times:?}"
                );
            }
            assert_eq!(
                &statuses.lock().unwrap()[..3],
                if path == "/eventually" {
                    &[503, 503, 200]
                } else {
                    &[503, 503, 503]
                }
            );
        }
        assert!(read_live_stack_owners(&caddy.caddy_dir).unwrap().is_empty());
    }
}
