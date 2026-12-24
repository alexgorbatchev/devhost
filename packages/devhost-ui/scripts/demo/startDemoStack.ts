import { join } from "node:path";
import type { Subprocess } from "bun";
import { isDemoStackReady } from "./isDemoStackReady";
import type { IDemoRuntime } from "./types";
import { stopProcess } from "./stopProcess";

export async function startDemoStack(runtime: IDemoRuntime, signal: AbortSignal): Promise<Subprocess> {
  const certificate = await Bun.file(runtime.certificatePath).text();
  const outputPath = join(runtime.directoryPath, "stack.stdout.log");
  const subprocess = Bun.spawn([join(runtime.directoryPath, "bin/devhost"), "start"], {
    cwd: runtime.directoryPath,
    env: runtime.env,
    stdin: "ignore",
    stdout: Bun.file(outputPath),
    stderr: Bun.file(join(runtime.directoryPath, "stack.stderr.log")),
  });
  try {
    for (let attempt = 0; attempt < 150; attempt += 1) {
      signal.throwIfAborted();
      if (subprocess.exitCode !== null) {
        throw new Error(`Demo stack exited (${subprocess.exitCode}). Inspect stack.stdout.log and stack.stderr.log`);
      }
      const isReady = await isDemoStackReady(runtime.url, signal, certificate).catch(() => false);
      if (isReady) {
        // One daemon runs every stack of a machine and serves their devtools, so a daemon started by another devhost
        // would put that build's interface in the recording.
        if ((await Bun.file(outputPath).text()).includes("uses a different executable")) {
          throw new Error(
            "Another devhost build runs this machine's stacks, so the recording would not show this checkout. Stop those stacks, or record on a machine without them.",
          );
        }
        return subprocess;
      }
      await Bun.sleep(100);
    }
    throw new Error("Demo stack did not become healthy within its startup deadline");
  } catch (error) {
    await stopProcess(subprocess);
    throw error;
  }
}
