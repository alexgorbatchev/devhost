import { useLayoutEffect } from "react";

/** The rounding between a fractional scroll offset and the whole-pixel sizes the DOM reports. */
const TOLERANCE = 1;

/**
 * Opens a scroll area at its end and keeps it there while its content grows or rewraps. A reader who scrolls back
 * keeps their place until they return to the end.
 */
export function useFollowLatest(viewport: HTMLElement | null, content: HTMLElement | null): void {
  useLayoutEffect(() => {
    if (viewport === null || content === null) return;
    let isFollowing = true;
    let followedTop = 0;
    const follow = (): void => {
      if (!isFollowing) return;
      viewport.scrollTop = viewport.scrollHeight;
      followedTop = viewport.scrollTop;
    };
    const track = (): void => {
      const isAtEnd = viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop <= TOLERANCE;
      // The event for `follow`'s own scroll can arrive after more content has moved the end further down.
      const hasStayed = viewport.scrollTop >= followedTop - TOLERANCE;
      isFollowing = isAtEnd || (isFollowing && hasStayed);
    };
    follow();
    const resizes = new ResizeObserver(follow);
    resizes.observe(viewport);
    resizes.observe(content);
    viewport.addEventListener("scroll", track, { passive: true });
    return () => {
      resizes.disconnect();
      viewport.removeEventListener("scroll", track);
    };
  }, [content, viewport]);
}
