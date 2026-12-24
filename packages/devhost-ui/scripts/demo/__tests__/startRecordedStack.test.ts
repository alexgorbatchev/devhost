import { afterEach, beforeEach, expect, it } from "bun:test";
import { chmod, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "bun";
import { prepareDemoCaddy } from "../prepareDemoCaddy";
import { startDemoStack } from "../startDemoStack";
import { stopProcess } from "../stopProcess";
import type { IDemoRuntime } from "../types";

let directoryPath: string;
let caddy: Server<undefined>;
let playground: Server<undefined>;
let runtime: IDemoRuntime;

beforeEach(async () => {
  directoryPath = await mkdtemp(join(tmpdir(), "recorded-stack-"));
  caddy = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
  // The playground fails until the stand-in devhost writes the file it serves.
  const pagePath = join(directoryPath, "page");
  playground = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: async () => new Response(await Bun.file(pagePath).bytes()),
    error: () => new Response(null, { status: 503 }),
  });
  runtime = {
    directoryPath,
    repositoryPath: directoryPath,
    manifestPath: join(directoryPath, "devhost.toml"),
    adminAddress: `127.0.0.1:${caddy.port}`,
    certificatePath: join(directoryPath, "caddy-root.crt"),
    url: `http://127.0.0.1:${playground.port}`,
    env: { PATH: process.env.PATH },
  };
  await Bun.write(runtime.certificatePath, "");
});

afterEach(async () => {
  await Promise.all([caddy.stop(true), playground.stop(true)]);
  await rm(directoryPath, { recursive: true, force: true });
});

async function writeExecutable(path: string, script: string): Promise<void> {
  await mkdir(join(path, ".."), { recursive: true });
  await Bun.write(path, `#!/bin/sh\n${script}\n`);
  await chmod(path, 0o755);
}

it("records a stack that runs this checkout's build", async () => {
  await writeExecutable(join(directoryPath, "bin/devhost"), "echo started; touch page; exec sleep 30");
  const stack = await startDemoStack(runtime, new AbortController().signal);
  expect(stack.exitCode).toBeNull();
  await stopProcess(stack);
});

it("refuses to record a stack that another devhost build runs", async () => {
  await writeExecutable(
    join(directoryPath, "bin/devhost"),
    `echo 'devhost [1.0.0] uses a different executable; run "devhost restart" to switch to this binary.'; touch page; exec sleep 30`,
  );
  await expect(startDemoStack(runtime, new AbortController().signal)).rejects.toThrow(
    "Another devhost build runs this machine's stacks",
  );
});

it("accepts a Caddy that has no certificate for the recorded host yet", async () => {
  await writeExecutable(join(directoryPath, "apps/devhost/bin/devhost"), "echo certificate");
  // The listener answers TCP but not TLS, as the managed Caddy does for a host no stack has registered.
  await prepareDemoCaddy({ ...runtime, url: `https://127.0.0.1:${caddy.port}` }, new AbortController().signal);
  expect(await Bun.file(runtime.certificatePath).text()).toBe("certificate\n");
});

it("names the missing Caddy when nothing listens for the recorded host", async () => {
  await writeExecutable(join(directoryPath, "apps/devhost/bin/devhost"), "echo certificate");
  const closed = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
  const url = `https://127.0.0.1:${closed.port}`;
  await closed.stop(true);
  await expect(prepareDemoCaddy({ ...runtime, url }, new AbortController().signal)).rejects.toThrow(
    `Recording requires managed Caddy at ${url}`,
  );
});
