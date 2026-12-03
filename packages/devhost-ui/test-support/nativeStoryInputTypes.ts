export interface IStoryPoint {
  x: number;
  y: number;
}

export interface IStoryInputOptions {
  position?: IStoryPoint;
  sourcePosition?: IStoryPoint;
  targetPosition?: IStoryPoint;
  delta?: { x?: number; y?: number };
}

export interface IStoryInputRequest {
  action: "click" | "drag" | "wheel" | "fill" | "press" | "type" | "clipboard" | "mouse";
  target?: string;
  source?: string;
  options?: IStoryInputOptions;
  text?: string;
  phase?: "mousePressed" | "mouseMoved" | "mouseReleased";
  point?: IStoryPoint;
}
