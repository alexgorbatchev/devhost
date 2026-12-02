import { expect, test } from "bun:test";
import { summarizeToolInput } from "../summarizeToolInput";

test("the summary is the argument a reader recognizes the call by, on one line", () => {
  expect(summarizeToolInput({ description: "List", command: "ls\n  -la" })).toBe("ls -la");
  expect(summarizeToolInput({ file_path: "/a.ts", limit: "10" })).toBe("/a.ts");
  expect(summarizeToolInput({ anything: "value" })).toBe("value");
  expect(summarizeToolInput({ count: 3 })).toBe("");
  expect(summarizeToolInput({})).toBe("");
});

test("a shell command's summary starts at its first step that does something", () => {
  expect(summarizeToolInput({ command: "S=/tmp/x; bash $S/run.sh shot" })).toBe("bash $S/run.sh shot");
  expect(summarizeToolInput({ command: "cd /repo && A=1 && just test | tail" })).toBe("just test | tail");
  expect(summarizeToolInput({ command: "git log | head" })).toBe("git log | head");
  expect(summarizeToolInput({ command: "cd /repo" })).toBe("cd /repo");
  expect(summarizeToolInput({ command: "cd /repo &&" })).toBe("cd /repo &&");
});

test("long paths inside a command keep their start and their file", () => {
  expect(summarizeToolInput({ command: "bash /tmp/claude-1000/project/session/scratchpad/shots.sh v5" })).toBe(
    "bash /tmp/claude-1000/…/scratchpad/shots.sh v5",
  );
  expect(summarizeToolInput({ command: "cat ./a/b/c.ts" })).toBe("cat ./a/b/c.ts");
  expect(summarizeToolInput({ command: "ls /aaaaaaaaaaaaaaaaaaaa/bbbbbbbbbbbbbbbbbbbbbbbbb" })).toBe(
    "ls /aaaaaaaaaaaaaaaaaaaa/bbbbbbbbbbbbbbbbbbbbbbbbb",
  );
});

test("a long summary ends in an ellipsis", () => {
  const summary = summarizeToolInput({ command: `echo ${"x".repeat(200)}` });
  expect(summary).toHaveLength(64);
  expect(summary.endsWith("…")).toBe(true);
});
