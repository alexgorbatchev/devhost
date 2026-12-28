import "../../../../../test-support/setupBrowserTests";
import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "@alexgorbatchev/bun-browser-test/runtime";

import { useFollowLatest } from "../useFollowLatest";

interface IFollowLatestProps {
  target: HTMLElement | null;
}

let viewport: HTMLDivElement;
let content: HTMLDivElement;

function readDistanceFromEnd(): number {
  return viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop;
}

async function scrollTo(top: number): Promise<void> {
  const scrolled = new Promise((resolve) => viewport.addEventListener("scroll", resolve, { once: true }));
  viewport.scrollTop = top;
  await scrolled;
}

/** Resizes the content and waits until a later frame, by which time the hook has seen the new size. */
async function resizeContent(height: number): Promise<void> {
  content.style.height = `${height}px`;
  await new Promise(requestAnimationFrame);
  await new Promise(requestAnimationFrame);
}

beforeEach(() => {
  viewport = document.createElement("div");
  viewport.style.cssText = "height: 100px; width: 100px; overflow: auto;";
  content = document.createElement("div");
  content.style.height = "500px";
  viewport.append(content);
  document.body.append(viewport);
});

afterEach(() => viewport.remove());

test("opens at the end and stays there while the content grows and shrinks", async () => {
  renderHook(() => useFollowLatest(viewport, content));
  expect(viewport.scrollTop).toBe(400);
  await resizeContent(700);
  await vi.waitFor(() => expect(viewport.scrollTop).toBe(600));
  await resizeContent(300);
  await vi.waitFor(() => expect(viewport.scrollTop).toBe(200));
});

test("keeps following when content grows before the event for its own scroll arrives", async () => {
  renderHook(() => useFollowLatest(viewport, content));
  content.style.height = "700px";
  await vi.waitFor(() => expect(readDistanceFromEnd()).toBe(0));
});

test("leaves a reader who scrolled back in place until they return to the end", async () => {
  renderHook(() => useFollowLatest(viewport, content));
  await scrollTo(50);
  await resizeContent(700);
  expect(viewport.scrollTop).toBe(50);
  await scrollTo(600);
  await resizeContent(900);
  await vi.waitFor(() => expect(viewport.scrollTop).toBe(800));
});

test("does nothing without a scroll area, and stops following when it unmounts", async () => {
  const initialProps: IFollowLatestProps = { target: null };
  const hook = renderHook(({ target }: IFollowLatestProps) => useFollowLatest(target, content), { initialProps });
  expect(viewport.scrollTop).toBe(0);
  hook.rerender({ target: viewport });
  expect(viewport.scrollTop).toBe(400);
  hook.unmount();
  await resizeContent(700);
  expect(viewport.scrollTop).toBe(400);
});
