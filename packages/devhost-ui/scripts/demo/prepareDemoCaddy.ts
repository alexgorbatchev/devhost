import { once } from "node:events";
import { connect } from "node:net";
import { join } from "node:path";
import { runCommand } from "./runCommand";
import type { IDemoRuntime } from "./types";

async function connectToListener(url: URL, signal: AbortSignal): Promise<void> {
  const socket = connect({ host: url.hostname, port: Number(url.port || 443) });
  try {
    await once(socket, "connect", { signal: AbortSignal.any([signal, AbortSignal.timeout(2_000)]) });
  } finally {
    socket.destroy();
  }
}

export async function prepareDemoCaddy(runtime: IDemoRuntime, signal: AbortSignal): Promise<void> {
  try {
    const response = await fetch(`http://${runtime.adminAddress}/config/`, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(2_000)]),
    });
    if (!response.ok) throw new Error(`Caddy admin returned HTTP ${response.status}`);
    await response.body?.cancel();
    const certificate = await runCommand(
      [join(runtime.repositoryPath, "apps/devhost/bin/devhost"), "caddy", "print-root-cert"],
      { env: runtime.env, signal },
    );
    await Bun.write(runtime.certificatePath, certificate);
    // The managed Caddy has no certificate for this host until the stack registers it, so only the listener can answer.
    await connectToListener(new URL(runtime.url), signal);
  } catch (error) {
    signal.throwIfAborted();
    throw new Error(
      `Recording requires managed Caddy at ${runtime.url}, with its admin endpoint at ${runtime.adminAddress}. Run 'devhost caddy start' before recording.`,
      { cause: error },
    );
  }
}
