import { describe, expect, it } from "bun:test";

import { readJugglePosition } from "../readJugglePosition";

const area = { width: 1000, height: 1000 };
const timing = { ballCount: 5, beat: 100, dwellBeats: 1 };

describe("readJugglePosition", () => {
  it("throws from the inside of one hand and lands on the outside of the other", () => {
    expect(readJugglePosition(0, 0, area, timing)).toEqual({ x: 360, y: 860 });
    expect(readJugglePosition(0, 200, area, timing).x).toBeCloseTo(610);
    expect(readJugglePosition(0, 200, area, timing).y).toBeCloseTo(100);
    expect(readJugglePosition(0, 400, area, timing)).toEqual({ x: 860, y: 860 });
  });

  it("carries the ball back to the inside and throws it from the other hand", () => {
    expect(readJugglePosition(0, 500, area, timing)).toEqual({ x: 640, y: 860 });
    expect(readJugglePosition(0, 900, area, timing).x).toBeCloseTo(140);
  });

  it("moves without a jump through throws and catches", () => {
    const steps = Array.from({ length: 1000 }, (_, index) => {
      const before = readJugglePosition(2, index, area, timing);
      const after = readJugglePosition(2, index + 1, area, timing);
      return Math.hypot(after.x - before.x, after.y - before.y);
    });
    expect(Math.max(...steps)).toBeLessThan(10);
  });

  it("keeps the balls apart in time, so no two are ever in the same place", () => {
    const distances = Array.from({ length: 1000 }, (_, time) => {
      const points = Array.from({ length: 5 }, (_unused, ball) => readJugglePosition(ball, time, area, timing));
      return Math.min(
        ...points.flatMap((a, index) => points.slice(index + 1).map((b) => Math.hypot(a.x - b.x, a.y - b.y))),
      );
    });
    expect(Math.min(...distances)).toBeGreaterThan(40);
  });
});
