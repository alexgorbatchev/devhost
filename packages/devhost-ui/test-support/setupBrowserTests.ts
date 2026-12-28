import { page } from "@alexgorbatchev/bun-browser-test/browser";
import { afterEach, beforeEach, expect, vi } from "@alexgorbatchev/bun-browser-test/runtime";
import { cleanup } from "@testing-library/react";

type ConsoleErrorSpy = ReturnType<typeof vi.spyOn<Console, "error">>;

let consoleError: ConsoleErrorSpy;

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

// React reports a state update outside `act`, and its other development warnings, through `console.error`. The
// runner prints those and passes anyway, so a test that causes one fails here.
beforeEach(async (): Promise<void> => {
  await page.viewport(1024, 768);
  consoleError = vi.spyOn(console, "error");
});

afterEach((): void => {
  cleanup();
  document.body.replaceChildren();

  const reportedErrors: unknown[][] = consoleError.mock.calls;

  consoleError.mockRestore();
  expect(reportedErrors).toEqual([]);
});
