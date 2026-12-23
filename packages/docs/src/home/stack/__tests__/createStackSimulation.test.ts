import { describe, expect, it } from "bun:test";

import { INITIAL_HOSTS } from "../constants";
import type { IStackHarness } from "./helpers";
import { createStackHarness } from "./helpers";

function createRunningStack(): IStackHarness {
  const harness = createStackHarness();
  harness.stack.start();
  harness.advance(700);
  harness.advance(700);
  harness.advance(700);
  return harness;
}

describe("createStackSimulation", () => {
  it("starts the API before the web app that depends on it, then prints the URLs in manifest order", () => {
    const harness = createStackHarness();
    harness.stack.start();
    expect(harness.readPhases()).toEqual(["web starting", "api starting", "admin starting"]);
    harness.advance(700);
    expect(harness.readPhases()).toEqual(["web starting", "api ready", "admin starting"]);
    harness.advance(700);
    harness.advance(700);
    expect(harness.readPhases()).toEqual(["web ready", "api ready", "admin ready"]);
    expect(harness.readLog()).toEqual([
      "$ devhost start",
      "[api:48211] INFO listening on :4000",
      "[web:48229] INFO listening on :3000",
      "[admin:48247] INFO listening on :5000",
      "[web] INFO https://shop.localhost (primary)",
      "[api] INFO https://api-shop.localhost",
      "[admin] INFO https://admin-shop.localhost",
    ]);
  });

  it("keeps the other services running when one crashes, and restarts only that one", () => {
    const harness = createRunningStack();
    harness.stack.crash("api");
    expect(harness.readPhases()).toEqual(["web ready", "api exited", "admin ready"]);
    harness.stack.restart("api");
    expect(harness.readPhases()).toEqual(["web ready", "api starting", "admin ready"]);
    harness.advance(700);
    expect(harness.readPhases()).toEqual(["web ready", "api ready", "admin ready"]);
    expect(harness.readLog(7)).toEqual([
      "[api:48211] ERROR TypeError: ducks.map is not a function",
      "[api] ERROR Exited with code 1; devhost is waiting for a restart.",
      "[api] INFO Restarting service.",
      "[api:48265] INFO listening on :4000",
    ]);
  });

  it("restarts a renamed service and its dependents, and nothing else", () => {
    const harness = createRunningStack();
    harness.stack.save({ ...INITIAL_HOSTS, api: "ducks" });
    expect(harness.readPhases()).toEqual(["web starting", "api starting", "admin ready"]);
    harness.advance(700);
    harness.advance(700);
    expect(harness.readPhases()).toEqual(["web ready", "api ready", "admin ready"]);
    expect(harness.readState().hosts.api).toBe("ducks");
    expect(harness.readLog(9)).toEqual(["[shop] INFO configuration reloaded: devhost.toml"]);
  });

  it("keeps running with the accepted hosts when an edit is rejected, until the edit is fixed", () => {
    const harness = createRunningStack();
    harness.stack.save({ ...INITIAL_HOSTS, web: "my shop" });
    expect(harness.readPhases()).toEqual(["web ready", "api ready", "admin ready"]);
    expect(harness.readState().hosts).toEqual(INITIAL_HOSTS);
    expect(harness.readState().rejection).toBe("services.web.host must be a valid hostname, received: my shop");
    expect(harness.readLog(7)).toEqual([
      "[shop] ERROR configuration reload rejected: services.web.host must be a valid hostname, received: my shop",
    ]);
    harness.stack.save(INITIAL_HOSTS);
    expect(harness.readState().rejection).toBeUndefined();
    expect(harness.readPhases()).toEqual(["web ready", "api ready", "admin ready"]);
  });

  it("finishes a launch that was already under way when another one is asked for", () => {
    const harness = createRunningStack();
    harness.stack.crash("api");
    harness.stack.crash("admin");
    harness.stack.restart("api");
    harness.stack.restart("admin");
    harness.advance(700);
    harness.advance(700);
    expect(harness.readPhases()).toEqual(["web ready", "api ready", "admin ready"]);
  });

  it("stops during startup without a service coming up later, and starts again", () => {
    const harness = createStackHarness();
    harness.stack.start();
    harness.stack.stop();
    harness.advance(5000);
    expect(harness.readPhases()).toEqual(["web stopped", "api stopped", "admin stopped"]);
    harness.stack.start();
    harness.advance(700);
    expect(harness.readPhases()).toEqual(["web starting", "api ready", "admin starting"]);
  });

  it("logs a request only while the service can answer it", () => {
    const harness = createRunningStack();
    harness.stack.request("api", "POST /cart 201");
    harness.stack.crash("api");
    harness.stack.request("api", "POST /cart 201");
    expect(harness.readLog(7)).toEqual([
      "[api:48211] INFO POST /cart 201",
      "[api:48211] ERROR TypeError: ducks.map is not a function",
      "[api] ERROR Exited with code 1; devhost is waiting for a restart.",
    ]);
  });
});
