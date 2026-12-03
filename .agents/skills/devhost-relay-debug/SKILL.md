---
name: devhost-relay-debug
description: Use when diagnosing devhost remote preview routing, Chisel connector enrollment or reconnects, missing leased hosts, or latency and throughput differences between a relay URL and localhost.
author: alexgorbatchev
metadata:
  created_on: 2026-12-03 10:36
  last_modified: 2026-12-03 10:36
  status: current
---

## Identify the running route

Start with the exact URL devhost printed, including the service path. On the serving machine, in the stack's state-directory environment, run `AGENT=1 devhost stack find "$preview_url"`. A match prints the PID and absolute manifest path. An empty result also exits zero. `devhost stack list --sessions` lists standalone serve sessions separately. Match the host to the lease below before attributing a response to this machine.

In the documented gateway deployment a preview request takes this path, even from a browser on the serving machine:

```text
browser → public preview hostname → Cloudflare edge → cloudflared / preview gateway
        → Chisel server's machine-specific reverse listener
        → Chisel channel on the machine's existing SSH-over-WebSocket session
        → devhost _remote-worker → loopback preview proxy in that same process
        → verified HTTPS to managed Caddy → selected host/path route → service
```

Trace the two gateway rules separately. The connector dials `[remote].serverURL` to establish the tunnel. The gateway sends browser requests to `[remote].remotePort` with the public Host intact. In the example Compose network the former goes to `relay:8080` and the latter to the machine's allocated port on `relay`. Those listeners are internal to that network. If the connector endpoint also resolves through the public edge, traffic between the machine and Chisel traverses that edge on the established tunnel. Verify the endpoint and route as seen from the serving machine before counting network round trips. A direct service port skips the gateway, connector, Caddy, and devtools routing.

## Read the worker's evidence

Set `preview_host` to the lowercase hostname from the printed URL, without scheme, port, or path. Use the state root of the affected process, which can differ from the current shell's default. The following commands read the worker record and select matching leases:

```sh
state_dir=${DEVHOST_STATE_DIR:-${XDG_STATE_HOME:-$HOME/.local/state}/devhost}
remote_dir="$state_dir/remote"
jq '{owner,adminAddress,stopping}' "$remote_dir/worker.json"
find "$remote_dir/leases" -name '*.json' -type f -exec jq --arg host "$preview_host" \
  'select(.hosts | index($host)) | {manifestPath,owner,hosts,backend}' {} +
tail -n 60 "$remote_dir/connector.log"
```

- The lease identifies the owning stack by `manifestPath`, PID **and** `startIdentity`. Its `backend.address` is Caddy's loopback listener. Its `backend.rootCertificatePath` is the trust root the worker uses with the preview hostname as TLS server name. The stack's startup output gives its separate log path.
- `worker.json` identifies the shared connector. It can briefly have an owner without an `adminAddress` while starting. Once published, probe from the same machine using the recorded address verbatim. The handler requires that exact Host, waits up to 45 seconds for enrollment, and returns 200 when Chisel accepts the reverse mapping. A 503 on this listener means readiness expired or the connector closed.

```sh
admin_address=$(jq -er '.adminAddress | select(length > 0)' "$remote_dir/worker.json") &&
  curl --noproxy '*' -sS -i --max-time 50 "http://$admin_address/ready"
```

- The ephemeral admin listener serves only `GET /ready`. The worker opens a **different** ephemeral listener for preview traffic. Readiness covers neither the browser login nor the public hostname's gateway mapping.
- One worker serves all live remote leases in this state directory. Its log is appended across worker replacements. Match the current worker PID and startup attempt before interpreting old warnings. A newly installed CLI can coexist with an older running worker.

## Follow the symptom

- Startup stalls, readiness fails, the hostname is missing, or the preview returns an unexpected page, error, or stale content: use [Enrollment, ownership, and response signatures](references/routing.md).
- The reported URL works but is slow, uploads trail downloads, or HMR stalls: use [Same-route measurements and relay regressions](references/performance.md).
- If the correct app arrives through the public route and only its injected controls fail, switch to [devhost-diagnose](../devhost-diagnose/SKILL.md).

After a repair, repeat the original public request with its normal gateway login, route path, and expected app content or WebSocket exchange. If public access is unavailable, name the furthest hop actually verified and the remaining boundary.
