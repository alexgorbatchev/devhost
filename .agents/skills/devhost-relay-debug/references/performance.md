## Time the same devhost route

Use a known small asset on the affected host and path. A browser document navigation may trigger devtools HTML injection, and a login redirect can be considerably faster than the app. Record the expected status, body size, and content once before timing. Keep the same representation, including content encoding. Compare these measurements from the indicated vantage points:

| Measurement | What the request includes |
| --- | --- |
| Direct service listener on the serving machine | App baseline. Use the upstream path Caddy actually forwards, accounting for the service's route prefix. |
| Managed Caddy on that machine | Same public hostname, path, TLS name, and local root as the worker. Use the Caddy probe in the [routing reference](routing.md#connected-worker-failing-preview). Force HTTP/1.1 for comparison with the worker. |
| Worker preview listener on the serving machine | Lease lookup and the worker's per-request backend connection, then Caddy and the app. Skips the Chisel session. |
| Reverse listener in an isolated devhost relay fixture | Chisel channel, worker, lease lookup, local HTTPS to Caddy, and app. Use HTTP with the leased Host. The gateway and its public TLS are absent. |
| Printed public URL from the affected client | The entire deployed route, including the browser-facing edge and the machine's established outbound tunnel. Use the normal preview login. Record edge cache status when supplied. |

To locate the worker hop, take `.owner.pid` and `.adminAddress` from the same live `worker.json`. Run `lsof -nP -a -p "$worker_pid" -iTCP -sTCP:LISTEN`. Match the recorded admin address, then identify the second loopback listener opened by `worker::serve`. For the command below set `probe_address` to that preview listener or, when measuring the fixture tunnel, to the fixture's private Chisel reverse address. Both receive plain HTTP and require the public Host. Use the same timing format for the Caddy and public probes.

```sh
timing='status=%{http_code} bytes=%{size_download} connect=%{time_connect} first=%{time_starttransfer} total=%{time_total}\n'
curl --noproxy '*' --http1.1 -sS -o /dev/null -w "$timing" \
  -H "Host: $preview_host" "http://$probe_address$route_path"
```

A slow app baseline carries through every later probe. A fast Caddy response and slow **loopback fixture** reverse request put the extra time inside the relay span. A fast loopback fixture cannot establish the deployed tunnel's latency. To isolate the deployed gateway increment, compare measurements from its private network and its public side for the same deployment and state which hops each includes. A client-side connect time measures the connection the client opened. It excludes setup of devhost's already-established tunnel.

## Recognize the measured regressions

| Symptom | Reproduction and implementation evidence |
| --- | --- |
| Small requests acquire a roughly 40 ms floor, including on reused browser connections | Compare one small object at direct Caddy and through a loopback reverse listener. The preview proxy creates a new backend client per request with zero idle connections. TLS 1.3 handshake completion and the first request produce consecutive small writes. Check `TCP_NODELAY` on all four devhost sockets: relay WebSocket dial (`tunnel_connector`), channel-to-proxy dial (`connect_preview_proxy`), worker accept (`accept_preview`), and Caddy dial (`backend_connector`). Reusing the browser connection does not reuse the worker-to-Caddy TLS connection. |
| Single requests are fast but parallel asset loads stall in roughly 50 ms steps | Every host lookup takes `remote/state.lock` and reads live leases. Compare the same batch of 200 small requests at concurrency 1, 6 and 32 on an isolated fixture. Inspect `state::contention_delay`: the first retry waits 100–200 µs, then the jittered delay grows to a 50 ms ceiling. The separate fixed 50 ms startup poll is still intentional. |
| Large uploads lag downloads predominantly as tunnel RTT increases | Use a fixture endpoint that consumes and counts the request body. Compare an incompressible 100 MiB download with an upload of the same bytes. Put any simulated delay only between the connector and Chisel, keeping it identical in both directions. The receiver on the devhost side governs traffic **toward the app**. `channel_config().recv_window_max` is 2 MiB per SSH channel, raised from 500,000 bytes. `forward`'s 32 KiB copy buffer is a separate quantity. |
| Upload starts normally and ends in a 502 | The worker allows 10 s for the local TCP connect and a separate 10 s for local TLS. The 30 s response-header deadline starts after the request body finishes. Compare the time of the final upload byte with the time of failure. An app may answer before the client finishes uploading. |
| HMR or devtools stops updating while normal GETs still work | The connector's own WebSocket and the app's upgraded connection have independent lifetimes. Test the actual preview socket after login, including a message in each direction. In the fixture, `proxy_preserves_origin_and_forwarding_headers_upgrades_and_reports_backend_errors` checks an echo and closure on stack stop. The worker requires a matching upstream 101 upgrade, then copies both directions. A relay reconnect restores reachability for new requests but an existing socket may need to reconnect. |
| Existing previews stall under many open streams yet `/ready` answers | The tunnel handles up to 128 concurrent Chisel channel tasks. The worker gates preview accepts at 128 connection tasks and handles readiness separately (up to 32 admin connections). Upgraded streams also occupy connection tasks. Use the saturation test below to distinguish the data path from readiness. |

Historical calibration, using the real Chisel loopback fixture: the small request dropped from 43.0 ms to 1.1 ms after the socket and lock fixes. At 6 and 32 concurrent requests the corresponding 200-request batches dropped from 1629/600 ms to 52/42 ms. With 50 ms simulated **tunnel** RTT, the 100 MiB upload rose from 8.1 to 38.4 MB/s alongside a 38.0 MB/s download. These values describe the experiments in commits `3996ce99` and `7dbaf6fd`. Use the relative signatures when diagnosing another machine.

## Reproduce with the checked-in fixtures

Run from the devhost repository root. Select the fixture that exercises the failing boundary:

```sh
just devhost test --lib remote::
just devhost test --test remote_transport native_chisel_reverse_http_and_rejected_enrollment
just devhost test --test remote_transport saturated_preview_connections_leave_readiness_and_new_leases_available
just devhost test --test remote_transport
```

The [transport fixture](../../../../apps/devhost/tests/remote_transport.rs) runs pinned Chisel 1.12.0 with a disposable identity and reverse allocation. The [lifecycle fixture](../../../../apps/devhost/tests/remote_transport/lifecycle.rs) starts isolated machine config, state, and Caddy listeners. It exercises shared-worker ownership, offline reload and reconnect, verified local HTTPS, bidirectional upgrades, and deadlines. The [socket, window, and lock tests](../../../../apps/devhost/src/remote/tests.rs) and [backend socket test](../../../../apps/devhost/src/remote/proxy/backend.rs) check implementation properties. These tests exercise regressions without assigning a speed target to CI.

For before/after throughput measurements, use binaries built with `just devhost build-release` and the same fixture topology. Give a manual fixture its own `DEVHOST_STATE_DIR`, `DEVHOST_CONFIG_DIR`, Caddy ports, Chisel port, and reverse listener in a private network namespace or container network. Stop the fixture's stack and Caddy using those same directories and retire its Chisel process. Compare the running worker executable for each sample. Rebuilding the CLI while the first worker still owns the leases measures the first binary again.
