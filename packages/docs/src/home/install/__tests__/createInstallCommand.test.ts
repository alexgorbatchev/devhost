import { expect, it } from "bun:test";

import { createInstallCommand } from "../createInstallCommand";

function readLastStep(command: string): string | undefined {
  return command.split("\n").at(-1);
}

it("grants Caddy port 443 on Linux only", () => {
  expect(readLastStep(createInstallCommand("darwin-arm64"))).toBe("devhost caddy download && devhost caddy start");
  expect(readLastStep(createInstallCommand("linux-x64"))).toBe(
    "devhost caddy download && devhost caddy privileged-ports && devhost caddy start",
  );
});

it("installs the archive of the chosen platform", () => {
  expect(createInstallCommand("linux-arm64").split("\n")[2]).toBe(
    'sudo install "devhost-$tag-linux-arm64/devhost" /usr/local/bin/devhost',
  );
});
