// Turns one text into another from left to right. `progress` runs from 0, all of `from`, to 1, all of `to`.
export function scrambleText(from: string, to: string, progress: number): string {
  if (progress <= 0) return from;
  if (progress >= 1) return to;
  const length = Math.round(from.length + (to.length - from.length) * progress);
  const settled = Math.floor(to.length * progress);
  return (to.slice(0, settled) + from.slice(settled)).padEnd(length, "·").slice(0, Math.max(length, settled));
}
