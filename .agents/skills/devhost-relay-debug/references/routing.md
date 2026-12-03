## Startup and enrollment

Read machine enrollment from `config.toml` under `DEVHOST_CONFIG_DIR`, otherwise `${XDG_CONFIG_HOME:-$HOME/.config}/devhost`. The worker reads its effective enrollment from `<state>/remote/settings.json` at startup. Compare `serverURL`, `remotePort`, `domainSuffix`, `fingerprint`, and the resolved `credentialFile` path. A relative credential path resolves beside machine configuration. Keep the credential file's contents out of diagnostic output.

A configured `[remote]` selects remote mode. `--remote` requires enrollment, `--local` uses the top-level local suffix, and a failed remote start has no local fallback. Compare the actual host (including aliases) against the selected services and remote suffix. Remote mode requires a single-label manifest host. Repeating detached startup in the same mode and with the same selection reports the existing manifest stack. Changing modes requires stopping that stack first.

Use the final cause in `connector.log` and the stack's startup log to identify the failed stage. The implementation is in [transport.rs](../../../../apps/devhost/src/remote/transport.rs) and [settings.rs](../../../../apps/devhost/src/remote/settings.rs).

| Observation | Check in this deployment |
| --- | --- |
| Credential-file error before a worker becomes ready | devhost expects a regular owner-private file (documented mode 0600), at most 4096 bytes, with a single UTF-8 `username:password` entry. Check the path and metadata first. |
| `invalid remote WebSocket handshake` | Trace the **connector hostname** to the Chisel control listener. The native client requests `chisel-v3` over HTTP/1.1. It requires a valid WebSocket 101, accepts the subprotocol being omitted or echoed exactly, and rejects negotiated extensions. Browser login HTML or a redirect here identifies the wrong gateway policy. |
| `remote fingerprint mismatch` | Compare the machine pin with the complete base64 SHA-256 fingerprint from the intended relay's persistent host key, including padding. Verify the relay identity before changing a pin. The public HTTPS certificate and the local Caddy root authenticate different hops. |
| `remote authentication failed` | The SSH password stage failed. Check the machine's assigned Chisel account and which credential file this worker loaded. The preview gateway's browser session is independent of that account. |
| `remote enrollment rejected` | Authentication succeeded and the relay rejected the reverse mapping. Check the Chisel server log for reverse support, the assigned listener already in use, and the credential rule for exactly `R:0.0.0.0:<remotePort>`. Use this machine's allocation. |
| `remote keepalive failed` or repeated disconnects | The native connector sends a Chisel ping every 25 seconds and checks the reply at the next tick. Correlate timestamps with the gateway's WebSocket and relay logs. A living worker retries from 100 ms up to 10 s and resets the delay after connecting. An exited worker needs a remote stack restart to launch a replacement. |
| Settings changed or host already belongs to another stack | Compare active leases and `settings.json` with the requested enrollment. The lease manager rejects differing settings while a worker or leases are live, and rejects overlapping host claims. Failed updates restore the previous lease or withdraw a new one. |

## Connected worker, failing preview

For a manifest-backed remote stack, the recorded backend uses HTTPS even with Caddy's HTTP listener enabled. To reproduce the worker's Caddy hop on the serving machine, set `lease_file` to the matching lease, `preview_host` to its public host, and `route_path` to the original path and optional query, beginning with a slash. This preserves SNI, certificate verification, Host, forwarding headers, and the actual Caddy port.

```sh
backend_address=$(jq -er '.backend.address' "$lease_file")
caddy_root=$(jq -er '.backend.rootCertificatePath' "$lease_file")
curl --noproxy '*' --http1.1 --connect-to "$preview_host:443:$backend_address" \
  --cacert "$caddy_root" -H 'X-Forwarded-Proto: https' \
  -H "X-Forwarded-Host: $preview_host" -sS -i "https://$preview_host$route_path"
```

Compare the body as well as the status. For a route with devtools enabled, `/__devhost__/config.json` identifies `stackName` and `projectRootPath`. A login page, a different stack's configuration, and the devhost recovery page call for different repairs. For an app asset or an HMR complaint, also verify the original asset or socket path.

| Response observed through the connector | Where it originates and what to check |
| --- | --- |
| 404 with plain `404 page not found` | The preview proxy lowercases Host, accepts a bare host or explicit `:443`, and searches live leases for an exact match. A Host rewritten to the relay's internal name or suffixed with its reverse port misses. If the host is leased here, check which machine the gateway selected. Compare Caddy's response to distinguish a downstream 404 with similar text. |
| 503 with `Remote preview route is unavailable.` | Ordinary HTTP reaches this branch when the worker cannot complete its locked lease lookup. A malformed lease can fail the read for other hosts too. Inspect lease readability and the current worker log. On an upgrade the same body can mean the worker could not queue the upgraded pair. |
| 502 with `The local preview certificate is unavailable.` | Backend connector construction failed. Check that the leased root path is readable by the worker and contains usable certificates. |
| 502 with `The local preview is unavailable.` | Probe Caddy using the leased address, public TLS name and root above. A valid but unrelated root reaches this branch during TLS verification. Other causes include a failed dial, TLS handshake, response-header timeout, or mismatched upgrade response. Check `<state>/caddy/caddy.runtime.log` and the owning stack log for the same request window. |
| 403 with `Configuration editing is available on the local machine.` | The preview connector intentionally limits `/__devhost__/config` and its descendants to GET, HEAD and OPTIONS. Use the local machine editor for an intended change. |
| Old preview content after a restart | Compare the same asset and its cache headers at Caddy and the authenticated public origin. Managed Caddy normally sets `CDN-Cache-Control: no-store`. With `[caddy] cdnCache = true` the app's header passes through. Connector-generated errors always carry `no-store`. Browser caching still follows `Cache-Control`, and a CDN-specific header or explicit edge rule can override the shared CDN directive. |

The worker reaps leases whose PID/start identity no longer matches and retires after the last live lease goes away. A manifest reload, service selection change, or worktree switch can change the host set. Compare the lease after the transition. Leave other stacks' leases, the worker lock, and shared Caddy in place. Replacing the shared worker after a binary upgrade requires coordinating the stop of **all remote stacks in that state directory** and starting them with the intended binary.

The [remote preview guide](../../../../packages/docs/src/content/docs/stacks/remote-previews.md) owns the gateway mappings. [lease.rs](../../../../apps/devhost/src/remote/lease.rs), [worker.rs](../../../../apps/devhost/src/remote/worker.rs), and [proxy.rs](../../../../apps/devhost/src/remote/proxy.rs) own lifecycle, readiness, and response bodies respectively.
