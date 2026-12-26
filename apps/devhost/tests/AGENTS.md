# Rust integration and behavioral tests (`apps/devhost/tests/`)

Local contributor rules for writing and maintaining native Rust tests in `apps/devhost/tests/`. Inherit build, test, and coverage commands from `../AGENTS.md`.

Load these references when relevant:

- Temporary directory ownership and cleanup (`test-support/runTests.sh`): [Test artifact ownership](../../../docs/internal/references/test-artifacts.md)
- Running macOS native HTTPS health tests locally: [Native HTTPS health fixture on macOS](../../../docs/internal/references/macos-https-health-fixture.md)

## Isolation and environment rules

- **Complete machine isolation:** Never touch the developer's shared Caddy, default ports, or real `ssh`, `sudo`, `codex`, or `claude` binaries. Isolate `HOME`, `XDG_CONFIG_HOME`, `XDG_STATE_HOME`, `DEVHOST_CONFIG_DIR`, and `DEVHOST_STATE_DIR` in dedicated temp directories with their own config files and unreachable/ephemeral Caddy admin addresses. Tests invoking privileged or remote commands must set `PATH` to a directory containing only test fakes. The one exception is `stop_leaves_and_names_a_descendant_running_as_root` in `src/services/stack.rs`: only the system can refuse a signal, so it runs `sudo -n` to start and end its own `sleep`, and returns early where `sudo` asks for a password.
- **Port reservation:** Reserve ports through `tests/support/ports.rs` or bind ephemeral `127.0.0.1:0` listeners owned for the fixture's lifetime—never bind, close, and hope a port stays free.
- **`TMPDIR` & Git fixtures:** `test-support/runTests.sh` exports the physical path of `/tmp/dht.XXXXXX` (`/private/tmp/dht.XXXXXX` on macOS) so Git, shell, and test path comparisons agree. Because `tempfile::tempdir()` can inherit a parent Git repo if `TMPDIR` is inside a checkout, verify repo identity or create an isolated Git fixture. `run_git` strips every `GIT_*` variable (so `GIT_CEILING_DIRECTORIES` has no effect); tests needing a non-Git path must place it under the filesystem root.
- **Shell launchers:**
  - Tests spawning non-interactive `bash` must drop `BASH_ENV` so user startup files cannot reorder `PATH`.
  - Fixture processes whose launch environment `devhost restart` captures must run via `tests/support/launch_shell.rs`, never `/bin/sh` (macOS 26 withholds environment variables of Apple platform binaries).
- **`fork` without `exec`:** Keep any test calling `fork` without `exec` in its own dedicated test binary (like `tests/files_inherited_listener.rs`), because Cargo runs test binaries serially while a forked child inside a shared binary inherits sibling tests' open listeners and breaks same-port restarts.
- **Explicit output mode:** Tests asserting on formatted failure or warning lines must set `AGENT` explicitly on spawned commands or pass `Mode` directly, because tests themselves may run under an agent.
- **Real stack records & RAII cleanup:** Tests needing running stack records must start a real isolated stack or owner process that writes real claims. Register RAII `Drop` cleanup (stop + join) _before_ waiting for readiness, and wait on observable stack events (registration, control listener, exit) rather than fixed sleeps.
- **Never race timers:** Use unreachable timeouts while attaching/inspecting, short timeouts only when testing expiration, long health timeouts for startup-crash tests so crashes fail by exit rather than slow-host timeouts, and inspect scheduled state directly instead of sleeping to prove nothing fired. Startup-crash tests observe service/repository recovery state and explicitly signal shutdown; a failed worktree switch does not emit the ordinary service-exit log message.
- **Capturing output:** Use `cliout::capture` in unit tests and `tests/support/log_buffer.rs` in integration tests.
- **macOS HTTPS health fixture:** Hosted macOS CI prepares a disposable CA via `test-support/macosHealthTrust.sh prepare` (which refuses contributor machines). Local macOS runs require an explicitly provisioned `DEVHOST_HEALTH_TRUST_DIR`; never install a CA implicitly.
