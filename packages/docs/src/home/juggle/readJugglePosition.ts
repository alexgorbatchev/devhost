import type { IJuggleArea, IJuggleTiming, IPoint } from "./types";

// Fractions of the area. Hands catch on the outside and throw from the inside, which keeps the paths from colliding.
const catchInset = 0.14;
const throwInset = 0.36;
const handHeight = 0.86;
const apexHeight = 0.1;
const scoopDepth = 0.07;

// Where a ball is in a cascade, the pattern an odd number of balls makes when each hand throws to the other in turn.
// The position depends on the time alone, so a frame can be drawn for any moment without simulating the ones before.
export function readJugglePosition(ball: number, time: number, area: IJuggleArea, timing: IJuggleTiming): IPoint {
  const { ballCount, beat, dwellBeats } = timing;
  const beats = time / beat - ball;
  const cycle = Math.floor(beats / ballCount);
  const progress = beats - cycle * ballCount;
  const flightBeats = ballCount - dwellBeats;
  const isThrownFromLeft = isEven(ball + cycle * ballCount);

  if (progress < flightBeats) {
    const flight = progress / flightBeats;
    const from = readHandX(isThrownFromLeft, throwInset);
    const to = readHandX(!isThrownFromLeft, catchInset);
    return {
      x: (from + (to - from) * flight) * area.width,
      y: (handHeight - (handHeight - apexHeight) * 4 * flight * (1 - flight)) * area.height,
    };
  }

  const hold = (progress - flightBeats) / dwellBeats;
  const from = readHandX(!isThrownFromLeft, catchInset);
  const to = readHandX(!isThrownFromLeft, throwInset);
  return {
    x: (from + (to - from) * hold) * area.width,
    y: (handHeight + scoopDepth * Math.sin(Math.PI * hold)) * area.height,
  };
}

function readHandX(isLeft: boolean, inset: number): number {
  return isLeft ? inset : 1 - inset;
}

function isEven(value: number): boolean {
  return Math.abs(value) % 2 === 0;
}
