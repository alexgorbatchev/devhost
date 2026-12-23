import assert from "node:assert/strict";

import { createStackSimulation } from "../createStackSimulation";
import type { IStackSimulation, IStackState } from "../types";

interface ITimer {
  callback: () => void;
  at: number;
}

export interface IStackHarness {
  stack: IStackSimulation;
  readState: () => IStackState;
  readPhases: () => string[];
  // Log lines as a terminal shows them, from the given line on.
  readLog: (from?: number) => string[];
  advance: (duration: number) => void;
}

// Drives a simulation with a clock the test moves.
export function createStackHarness(): IStackHarness {
  let now = 0;
  let timers: ITimer[] = [];
  let state: IStackState | undefined;
  const stack = createStackSimulation({
    schedule: (callback, delay) => {
      const timer: ITimer = { callback, at: now + delay };
      timers.push(timer);
      return () => {
        timers = timers.filter((other) => other !== timer);
      };
    },
    onChange: (next) => {
      state = next;
    },
  });
  const readState = (): IStackState => {
    assert(state, "The simulation has not changed yet");
    return state;
  };
  return {
    stack,
    readState,
    readPhases: () => Object.entries(readState().services).map(([name, service]) => `${name} ${service.phase}`),
    readLog: (from = 0) =>
      readState()
        .log.slice(from)
        .map(({ source, level, text }) => (source === undefined ? `$ ${text}` : `[${source}] ${level} ${text}`)),
    advance: (duration) => {
      now += duration;
      let due = timers.find((timer) => timer.at <= now);
      while (due !== undefined) {
        const { callback } = due;
        timers = timers.filter((timer) => timer !== due);
        callback();
        due = timers.find((timer) => timer.at <= now);
      }
    },
  };
}
