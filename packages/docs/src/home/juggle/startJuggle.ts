import { readRequiredElement } from "../readRequiredElement";
import { JUGGLE_TIMING } from "./constants";
import { readJugglePosition } from "./readJugglePosition";
import { scrambleText } from "./scrambleText";
import type { IJuggleArea, IPoint } from "./types";

interface IBall {
  element: HTMLElement;
  label: HTMLElement;
  port: string;
  url: string;
  // 0 while the ball is juggled, 1 once it rests in the list.
  settled: number;
  offset: IPoint;
  velocity: IPoint;
}

const settleDuration = 650;
const settleStagger = 90;
const juggledScale = 1.15;
const pushRadius = 130;
const pushStrength = 0.09;
const springStiffness = 0.00009;
const springDamping = 0.0055;
const longestFrame = 40;
const traceSteps = 48;
const probeLength = 20;

// Juggles the ports until the visitor runs `devhost start`, which lines them up under their hostnames.
export function startJuggle(root: HTMLElement): void {
  const stage = readRequiredElement(root, "[data-juggle-stage]", HTMLElement);
  const trace = readRequiredElement(root, "[data-juggle-trace]", SVGPathElement);
  const button = readRequiredElement(root, "[data-juggle-toggle]", HTMLButtonElement);
  const command = readRequiredElement(button, "[data-juggle-command]", HTMLElement);
  const status = readRequiredElement(root, "[data-juggle-status]", HTMLElement);
  const balls = Array.from(stage.querySelectorAll<HTMLElement>("[data-port]"), createBall);
  const motion = matchMedia("(prefers-reduced-motion: reduce)");

  let area: IJuggleArea = { width: 0, height: 0 };
  let characterWidth = 0;
  let padding = 0;
  let rowHeight = 0;
  let isRunning = false;
  let changedAt = Number.NEGATIVE_INFINITY;
  let clock = 0;
  let previousFrame = 0;
  let frame = 0;
  let pointer: IPoint | undefined;

  const measure = (): void => {
    const styles = getComputedStyle(balls[0].element);
    area = { width: stage.clientWidth, height: stage.clientHeight };
    padding = Number.parseFloat(styles.paddingLeft);
    rowHeight = Number.parseFloat(styles.height);
    // The font is monospaced, so one measured width gives every label's width without a layout read per frame.
    const probe = document.createElement("span");
    probe.textContent = "0".repeat(probeLength);
    balls[0].element.append(probe);
    characterWidth = probe.offsetWidth / probeLength;
    probe.remove();
    trace.setAttribute("d", createTracePath(area));
  };

  const draw = (now: number): void => {
    const elapsed = Math.min(now - previousFrame, longestFrame);
    previousFrame = now;
    if (!motion.matches) clock += elapsed;
    balls.forEach((ball, index) => {
      const target = isRunning ? 1 : 0;
      const isWaiting = now - changedAt < index * settleStagger;
      if (motion.matches) ball.settled = target;
      else if (!isWaiting) ball.settled = approach(ball.settled, target, elapsed / settleDuration);
      drawBall(ball, index, elapsed);
    });
    const isResting = motion.matches || (isRunning && balls.every((ball) => ball.settled === 1));
    frame = isResting ? 0 : requestAnimationFrame(draw);
  };

  const drawBall = (ball: IBall, index: number, elapsed: number): void => {
    const progress = easeInOut(ball.settled);
    const text = scrambleText(ball.port, ball.url, progress);
    if (ball.label.textContent !== text) ball.label.textContent = text;
    ball.element.toggleAttribute("data-settled", ball.settled > 0.5);

    const path = readJugglePosition(index, clock, area, JUGGLE_TIMING);
    if (!motion.matches) push(ball, path, elapsed);
    const width = characterWidth * text.length + padding * 2;
    const listTop = (area.height - rowHeight * balls.length) / 2;
    const longest = Math.max(...balls.map(({ url }) => url.length)) * characterWidth + padding * 2;
    const listLeft = Math.max(0, (area.width - longest) / 2);
    const x = mix(path.x + ball.offset.x - width / 2, listLeft, progress);
    const y = mix(path.y + ball.offset.y - rowHeight / 2, listTop + index * rowHeight, progress);
    const tilt = mix(Math.max(-14, Math.min(14, ball.velocity.x * 16 + (index - 2) * 3)), 0, progress);
    ball.element.style.width = `${width}px`;
    ball.element.style.transform = `translate(${x}px, ${y}px) rotate(${tilt}deg) scale(${readScale(progress)})`;
  };

  // A pointer shoves nearby balls off their path and a spring brings them back to it.
  const push = (ball: IBall, path: IPoint, elapsed: number): void => {
    if (pointer !== undefined && !isRunning) {
      const awayX = path.x + ball.offset.x - pointer.x;
      const awayY = path.y + ball.offset.y - pointer.y;
      const distance = Math.hypot(awayX, awayY);
      if (distance > 0 && distance < pushRadius) {
        const force = (pushStrength * (1 - distance / pushRadius) * elapsed) / 10;
        ball.velocity.x += (awayX / distance) * force;
        ball.velocity.y += (awayY / distance) * force;
      }
    }
    const damping = Math.exp(-springDamping * elapsed);
    ball.velocity.x = (ball.velocity.x - ball.offset.x * springStiffness * elapsed) * damping;
    ball.velocity.y = (ball.velocity.y - ball.offset.y * springStiffness * elapsed) * damping;
    ball.offset.x += ball.velocity.x * elapsed;
    ball.offset.y += ball.velocity.y * elapsed;
  };

  const requestDraw = (): void => {
    if (frame !== 0) return;
    previousFrame = performance.now();
    frame = requestAnimationFrame(draw);
  };

  button.addEventListener("click", () => {
    isRunning = !isRunning;
    changedAt = performance.now();
    root.toggleAttribute("data-running", isRunning);
    command.textContent = isRunning ? "devhost stop" : "devhost start";
    status.textContent = isRunning ? "Five services running, each on its own hostname." : "Five ports in the air.";
    requestDraw();
  });
  stage.addEventListener("pointermove", (event) => {
    const bounds = stage.getBoundingClientRect();
    pointer = { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  });
  stage.addEventListener("pointerleave", () => {
    pointer = undefined;
  });
  motion.addEventListener("change", requestDraw);
  new ResizeObserver(() => {
    measure();
    requestDraw();
  }).observe(stage);
  new IntersectionObserver(([entry]) => {
    if (entry.isIntersecting) return requestDraw();
    cancelAnimationFrame(frame);
    frame = 0;
  }).observe(stage);
  void document.fonts.ready.then(() => {
    measure();
    requestDraw();
  });

  measure();
  root.toggleAttribute("data-ready", true);
  requestDraw();
}

function createBall(element: HTMLElement): IBall {
  return {
    element,
    label: readRequiredElement(element, "[data-juggle-label]", HTMLElement),
    port: `:${element.dataset.port}`,
    url: `https://${element.dataset.host}.localhost`,
    settled: 0,
    offset: { x: 0, y: 0 },
    velocity: { x: 0, y: 0 },
  };
}

// One ball's whole path, which every ball follows.
function createTracePath(area: IJuggleArea): string {
  const duration = JUGGLE_TIMING.beat * JUGGLE_TIMING.ballCount * 2;
  const points = Array.from({ length: traceSteps * 2 }, (_, step) => {
    const { x, y } = readJugglePosition(0, (step / (traceSteps * 2)) * duration, area, JUGGLE_TIMING);
    return `${x.toFixed(1)} ${y.toFixed(1)}`;
  });
  return `M${points.join("L")}Z`;
}

function readScale(settled: number): number {
  return mix(juggledScale, 1, settled);
}

function approach(value: number, target: number, step: number): number {
  return value < target ? Math.min(target, value + step) : Math.max(target, value - step);
}

function easeInOut(value: number): number {
  return value < 0.5 ? 4 * value ** 3 : 1 - (-2 * value + 2) ** 3 / 2;
}

function mix(from: number, to: number, amount: number): number {
  return from + (to - from) * amount;
}
