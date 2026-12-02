import { expect, test } from "bun:test";
import { readSharedPrefix } from "../readSharedPrefix";

test("drops the project name a harness puts before every session name", () => {
  expect(readSharedPrefix(["devhost: fix heading", "devhost: relay latency"])).toBe("devhost: ");
});

test("keeps labels that share no whole leading part", () => {
  expect(readSharedPrefix(["fix heading", "fix footer"])).toBe("");
  expect(readSharedPrefix(["devhost: a", "dev: b"])).toBe("");
});

test("cuts at the last separator the labels share", () => {
  expect(readSharedPrefix(["app: ui: header", "app: ui: footer"])).toBe("app: ui: ");
  expect(readSharedPrefix(["Codex · 12", "Codex · 14"])).toBe("Codex · ");
});

test("a single label, or a label that is all prefix, keeps its words", () => {
  expect(readSharedPrefix(["devhost: fix heading"])).toBe("");
  expect(readSharedPrefix([])).toBe("");
  expect(readSharedPrefix(["devhost: ", "devhost: fix"])).toBe("");
});
