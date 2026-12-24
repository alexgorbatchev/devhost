import { spawn } from "node:child_process";
import { readdir } from "node:fs/promises";
import { basename, join } from "node:path";

const clipFormat = ["-c:v", "libvpx-vp9", "-crf", "30", "-b:v", "0", "-row-mt", "1", "-pix_fmt", "yuv420p"];
const visible = 16; // least change of a colour channel, out of 255, that counts

/** Run a command and return its output. `input` is an iterable of buffers. */
export async function run(command, args, { input, ...options } = {}) {
  const child = spawn(command, args, { ...options, stdio: [input ? "pipe" : "ignore", "pipe", "pipe"] });
  const output = [];
  let errors = "";
  child.stdout.on("data", (data) => output.push(data));
  child.stderr.on("data", (data) => (errors = (errors + data).slice(-2000)));
  const closed = new Promise((resolve, reject) => {
    child.on("error", (error) =>
      reject(error.code === "ENOENT" ? new Error(`${command} is not installed or not on PATH`) : error),
    );
    child.on("close", resolve);
  });
  closed.catch(() => {});
  if (input) {
    child.stdin.on("error", () => {}); // The exit code below explains a closed pipe.
    try {
      for await (const data of input) {
        if (!child.stdin.write(data)) {
          await Promise.race([new Promise((resolve) => child.stdin.once("drain", resolve)), closed]);
        }
      }
    } catch (error) {
      child.kill();
      await closed.catch(() => {});
      throw error;
    }
    child.stdin.end();
  }
  const status = await closed;
  if (status !== 0) throw new Error(`${command} failed (${status}): ${errors.trim()}`);
  return Buffer.concat(output);
}

const ffmpeg = (args, input) => run("ffmpeg", ["-v", "error", "-y", ...args], { input });

/** Crop a picture, dim everything but the spotlit part, and fit the rest into the frame. */
function filters({ pixels: { width, height }, crop, spotlight, background = "black@0" }) {
  const steps = [];
  if (crop) steps.push(`crop=${crop.width}:${crop.height}:${crop.x}:${crop.y}`);
  if (spotlight) {
    const { x, y } = spotlight;
    const [right, bottom] = [x + spotlight.width, y + spotlight.height];
    const shade = (...box) => `drawbox=${box.join(":")}:black@0.45:fill`;
    // A height or width of 0 would mean all of it, so leave those boxes out.
    if (y > 0) steps.push(shade(0, 0, "iw", y));
    steps.push(shade(0, bottom, "iw", "ih"));
    if (x > 0) steps.push(shade(0, y, x, spotlight.height));
    steps.push(shade(right, y, "iw", spotlight.height));
    steps.push(`drawbox=${x - 6}:${y - 6}:${spotlight.width + 12}:${spotlight.height + 12}:0x4da3ff:6`);
  }
  steps.push(`scale=${width}:${height}:force_original_aspect_ratio=decrease:flags=lanczos`, "format=rgba");
  steps.push(`pad=${width}:${height}:-1:-1:color=${background}`);
  return steps.join(",");
}

/** Write a picture as WebP. Without `quality` it is lossless, which keeps interface text sharp. */
export async function writeStill(source, target, { quality, ...picture }) {
  const format = quality === undefined ? ["-lossless", "1"] : ["-quality", String(quality)];
  await ffmpeg(["-i", source, "-frames:v", "1", "-vf", filters(picture), "-c:v", "libwebp", ...format, target]);
}

/** Encode PNG frames, or a finished movie at `source`, as a silent VP9 clip. */
export async function writeClip({ frames, source }, target, { fps, background = "black", ...picture }) {
  const input = source ? ["-i", source] : ["-f", "image2pipe", "-framerate", String(fps), "-c:v", "png", "-i", "-"];
  const filter = `${filters({ ...picture, background })},fps=${fps}`;
  const plain = ["-fflags", "+bitexact", "-flags:v", "+bitexact"]; // Leave out random identifiers.
  await ffmpeg([...input, "-an", "-vf", filter, ...clipFormat, ...plain, target], frames);
}

/** Take the picture shown before a clip plays from the clip itself. */
export async function writePoster(clip, target, { at, seconds, fps, ...options }) {
  const total = Math.round(seconds * fps);
  const frame = Math.min(Math.round(at * total), total - 1);
  const still = `${target}.png`;
  await ffmpeg(["-i", clip, "-vf", `select=eq(n\\,${frame})`, "-frames:v", "1", still]);
  await writeStill(still, target, options);
}

export async function probe(path) {
  const fields = "stream=codec_name,width,height,nb_read_packets,r_frame_rate";
  const args = [
    "-v",
    "error",
    "-count_packets",
    "-select_streams",
    "v:0",
    "-show_entries",
    fields,
    "-of",
    "json",
    path,
  ];
  const stream = JSON.parse(await run("ffprobe", args)).streams[0];
  if (!stream?.width) throw new Error(`${basename(path)} holds no picture`);
  const [a, b] = stream.r_frame_rate.split("/").map(Number);
  return { width: stream.width, height: stream.height, frames: Number(stream.nb_read_packets), fps: a / b };
}

async function decode(path, { width, height }) {
  const filter = `scale=${width}:${height}:flags=area`;
  const raw = ["-fps_mode", "passthrough", "-pix_fmt", "rgb24", "-f", "rawvideo", "-"];
  const data = await ffmpeg(["-i", path, "-vf", filter, ...raw]);
  const length = 3 * width * height;
  return Array.from({ length: data.length / length }, (_, i) => data.subarray(i * length, (i + 1) * length));
}

/** Share of the pixels that visibly differ between two frames. */
export function share(a, b) {
  let count = 0;
  for (let i = 0; i < a.length; i += 3) {
    if (
      Math.abs(a[i] - b[i]) > visible ||
      Math.abs(a[i + 1] - b[i + 1]) > visible ||
      Math.abs(a[i + 2] - b[i + 2]) > visible
    )
      count++;
  }
  return (3 * count) / a.length;
}

// Interactions recorded in real time never land on exactly the same frames. While something
// moves, a pixel passes through the values it had just before and after, so accept any value
// within the range the other clip covers in the surrounding half second.
function unmatched(from, to, fps) {
  const reach = Math.ceil(fps / 4);
  let worst = 0;
  for (let i = 0; i < from.length; i += Math.ceil(fps / 2)) {
    const around = to.slice(Math.max(0, i - reach), i + reach + 1);
    const nearest = Buffer.from(from[i]);
    for (let k = 0; k < nearest.length; k++) {
      let low = 255;
      let high = 0;
      for (const frame of around) {
        if (frame[k] < low) low = frame[k];
        if (frame[k] > high) high = frame[k];
      }
      nearest[k] = Math.min(Math.max(nearest[k], low), high);
    }
    worst = Math.max(worst, share(from[i], nearest));
  }
  return worst;
}

/** Largest visible difference between two files, from 0 to 1. A different shape or length is 1. */
export async function difference(before, after) {
  const [a, b] = await Promise.all([probe(before), probe(after)]);
  if (a.width !== b.width || a.height !== b.height || a.frames !== b.frames) return 1;
  // Half size is enough to compare clips and takes a quarter of the memory.
  const size = a.frames > 1 ? { width: a.width / 2, height: a.height / 2 } : a;
  const [x, y] = await Promise.all([decode(before, size), decode(after, size)]);
  if (a.frames === 1) return share(x[0], y[0]);
  return Math.max(unmatched(x, y, a.fps), unmatched(y, x, a.fps));
}

/** Whether anything visibly moves in a clip. */
export async function moves(path) {
  const { width, height, fps } = await probe(path);
  const frames = await decode(path, { width: width / 2, height: height / 2 });
  return frames.some((frame, i) => i % Math.ceil(fps / 4) === 0 && share(frames[0], frame) > 0);
}

export async function listMedia(directory) {
  try {
    return (await readdir(directory)).filter((name) => /\.web[mp]$/.test(name)).map((name) => join(directory, name));
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}
