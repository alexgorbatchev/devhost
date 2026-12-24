import { afterEach, beforeEach, expect, it } from "bun:test";
import { chmod, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { installDemoCli } from "../installDemoCli";
import { runCommand } from "../runCommand";
import type { IDemoRuntime } from "../types";

let directoryPath: string;
let executablePath: string;

beforeEach(async () => {
  directoryPath = await mkdtemp(join(tmpdir(), "demo-cli-"));
  const repositoryPath = join(directoryPath, "an owner's checkout");
  const compiledPath = join(repositoryPath, "apps/devhost/bin/devhost");
  await mkdir(join(repositoryPath, "apps/devhost/bin"), { recursive: true });
  await Bun.write(compiledPath, "#!/bin/sh\nprintf '<%s>' \"$@\"\n");
  await chmod(compiledPath, 0o755);
  const runtime: IDemoRuntime = {
    directoryPath,
    repositoryPath,
    manifestPath: join(directoryPath, "devhost.toml"),
    adminAddress: "127.0.0.1:1",
    certificatePath: join(directoryPath, "caddy-root.crt"),
    url: "https://demo.localhost",
    env: {},
  };
  executablePath = await installDemoCli(runtime);
});

afterEach(async () => {
  await rm(directoryPath, { recursive: true, force: true });
});

it("starts recorded stacks locally on a machine that routes stacks through a relay", async () => {
  expect(await runCommand([executablePath, "start", "web service"])).toBe("<start><--local><web service>");
});

it("passes every other command through unchanged", async () => {
  expect(await runCommand([executablePath, "caddy", "start"])).toBe("<caddy><start>");
});
