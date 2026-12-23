import { expect, it } from "bun:test";

import { readPageView } from "../readPageView";
import { createStackHarness } from "./helpers";

it("shows a crashed dependency on the page that needs it and leaves unrelated pages alone", () => {
  const harness = createStackHarness();
  harness.stack.start();
  expect(readPageView(harness.readState(), "web")).toEqual({ kind: "starting", service: "web" });
  harness.advance(700);
  harness.advance(700);
  harness.advance(700);
  expect(readPageView(harness.readState(), "web")).toEqual({ kind: "app", service: "web" });

  harness.stack.crash("api");
  expect(readPageView(harness.readState(), "web")).toEqual({ kind: "exited", service: "api" });
  expect(readPageView(harness.readState(), "api")).toEqual({ kind: "exited", service: "api" });
  expect(readPageView(harness.readState(), "admin")).toEqual({ kind: "app", service: "admin" });
});
