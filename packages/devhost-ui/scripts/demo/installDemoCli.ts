import { chmod } from "node:fs/promises";
import { join } from "node:path";
import type { IDemoRuntime } from "./types";

// Puts the freshly compiled devhost first on the recording's PATH. Recordings show full .localhost hostnames, which
// devhost rejects on a machine whose configuration routes stacks through a relay, so every start here is a local one.
export async function installDemoCli(runtime: IDemoRuntime): Promise<string> {
  const executablePath = join(runtime.directoryPath, "bin/devhost");
  const compiledPath = join(runtime.repositoryPath, "apps/devhost/bin/devhost").replaceAll("'", "'\\''");
  await Bun.write(
    executablePath,
    [
      "#!/bin/sh",
      'if [ "$1" = start ]; then',
      "  shift",
      `  exec '${compiledPath}' start --local "$@"`,
      "fi",
      `exec '${compiledPath}' "$@"`,
      "",
    ].join("\n"),
  );
  await chmod(executablePath, 0o755);
  return executablePath;
}
