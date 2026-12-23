export interface IPoint {
  x: number;
  y: number;
}

export interface IJuggleArea {
  width: number;
  height: number;
}

export interface IJuggleTiming {
  ballCount: number;
  // Milliseconds between one throw and the next.
  beat: number;
  // How many beats a hand holds a ball between catching and throwing it.
  dwellBeats: number;
}
