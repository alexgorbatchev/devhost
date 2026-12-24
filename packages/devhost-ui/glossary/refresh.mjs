#!/usr/bin/env node
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { difference, listMedia, moves, probe } from "./media.mjs";
import { launch, record, renderScenes } from "./record.mjs";

const help = `Photograph the application again and replace the glossary media that changed.

Usage: node refresh.mjs [CODE...] [options]

  CODE         Entries to photograph, such as P01 M02. All of them by default.
  --check      Write nothing. Report the media that no longer match the application.
  --offline    Only check that entries, captures, source paths and media files agree.
               Needs ffprobe, but neither the application nor a browser.
  --force      Replace media even when nothing visible changed.
  --jobs N     Captures to run at once (default 3). Interactions always run one at a time.
  --dir PATH   Glossary directory (default: the one holding this script).

Settings and captures live in captures.mjs, entries in site/entries.js.
Exit codes: 0 up to date or refreshed, 1 out of date or a capture failed, 2 wrong usage or setup.`;

class SetupError extends Error {}

async function load(directory) {
  const read = (name) => import(pathToFileURL(join(directory, name)).href);
  const [{ default: settings }, glossary] = await Promise.all([read("captures.mjs"), read("site/entries.js")]);
  const config = { scale: 2, fps: 20, ...settings, root: fileURLToPath(settings.root) };
  return { config, glossary, media: join(directory, "site/media") };
}

/** Problems that show without opening the application. */
function audit({ config, glossary }) {
  const { entries, groups, retired = [], size } = glossary;
  const problems = [];
  const pixels = [size.width * config.scale, size.height * config.scale];
  if (pixels.some((value) => !Number.isInteger(value) || value % 4)) {
    problems.push(`size × scale must be multiples of 4, not ${pixels.join("×")}`);
  }
  const codes = new Set();
  const names = new Set();
  for (const { code, name = "", description, adjustments = [], clip } of entries) {
    const report = (message) => problems.push(`${code}: ${message}`);
    if (!/^[A-Z]\d{2}$/.test(code)) report("a code is a capital letter and two digits");
    else if (!groups[code[0]]) report(`no group is called ${code[0]}`);
    if (retired.includes(code)) report("this code is retired. Pick a new one");
    if (codes.has(code)) report("code used twice");
    if (name && names.has(name.toLowerCase())) report("name used twice");
    codes.add(code);
    names.add(name.toLowerCase());
    if (!name || !description || !adjustments.length || adjustments.some(([term, meaning]) => !term || !meaning)) {
      report("needs a name, a description and at least one adjustment");
    }
    const capture = config.captures[code];
    if (!capture) {
      report("no capture");
      continue;
    }
    if (Boolean(clip) !== Boolean(capture.seconds)) report("`clip` and `seconds` disagree");
    const { scene, produce } = capture;
    if (scene) {
      const [runner, name] = scene.split("/");
      if (!config.scenes?.[runner] || !name)
        report(`scene ${scene} doesn't start with the name of a command in \`scenes\``);
    } else if (!produce && !capture.target) {
      report("needs `target`, `scene` or `produce`");
    }
    if (capture.seconds && !produce && !scene && Boolean(capture.act) === Boolean(capture.frame)) {
      report("a clip needs either `act` or `frame`");
    }
    const sources = [capture.source ?? []].flat();
    if (!sources.length) report("no `source`");
    for (const source of sources) {
      if (!existsSync(resolve(config.root, source))) report(`source ${source} doesn't exist`);
    }
  }
  for (const code of Object.keys(config.captures)) {
    if (!codes.has(code)) problems.push(`${code}: a capture without an entry`);
  }
  return problems;
}

async function auditMedia({ config, glossary, media }) {
  const { entries, size } = glossary;
  const problems = [];
  const expected = new Set(entries.flatMap(({ code, clip }) => [`${code}.webp`, ...(clip ? [`${code}.webm`] : [])]));
  const files = (await listMedia(media)).map((path) => basename(path));
  for (const name of expected) if (!files.includes(name)) problems.push(`${name}: missing`);
  await Promise.all(
    files.map(async (name) => {
      if (!expected.has(name)) return problems.push(`${name}: belongs to no entry. Delete it`);
      try {
        const { width, height, frames } = await probe(join(media, name));
        if (width !== size.width * config.scale || height !== size.height * config.scale) {
          problems.push(`${name}: is ${width}×${height}`);
        }
        const { seconds } = config.captures[name.slice(0, 3)] ?? {};
        if (name.endsWith("webm") && seconds && Math.abs(frames - seconds * config.fps) > 1) {
          problems.push(`${name}: is ${frames / config.fps} seconds long`);
        }
      } catch (error) {
        problems.push(`${name}: ${error.message}`);
      }
    }),
  );
  return problems.sort();
}

const answers = (url) =>
  fetch(url, { signal: AbortSignal.timeout(2000) }).then(
    () => true,
    () => false,
  );

/** Start the application unless it already runs. Returns a function that stops it. */
async function serve({ url, serve: command, root }) {
  if (await answers(url)) return async () => {};
  if (!command) {
    throw new SetupError(`Nothing answers at ${url}. Start the application, or set \`serve\` in captures.mjs`);
  }
  // A process group of its own, so that stopping it also stops what it started.
  const child = spawn(command[0], command.slice(1), { cwd: root, detached: true, stdio: ["ignore", "ignore", "pipe"] });
  let log = "";
  let ended = false;
  child.stderr.on("data", (data) => (log = (log + data).slice(-2000)));
  child.on("error", (error) => {
    ended = true;
    log += error.message;
  });
  child.on("exit", () => (ended = true));
  const signal = (name) => {
    try {
      return process.kill(-child.pid, name);
    } catch {
      return false; // The whole group has ended.
    }
  };
  const interrupted = () => {
    signal("SIGTERM");
    process.exit(130);
  };
  process.once("SIGINT", interrupted).once("SIGTERM", interrupted);
  const stop = async () => {
    process.off("SIGINT", interrupted).off("SIGTERM", interrupted);
    if (!child.pid) return;
    signal("SIGTERM");
    for (let i = 0; i < 50 && signal(0); i++) await wait(100);
    signal("SIGKILL");
  };
  for (let i = 0; i < 240 && !ended; i++) {
    if (await answers(url)) return stop;
    await wait(250);
  }
  const reason = ended ? "exited before anything answered" : "ran for a minute, but nothing answered";
  await stop();
  throw new SetupError(`\`${command.join(" ")}\` ${reason} at ${url}\n${log}`);
}

async function pool(items, jobs, work) {
  const queue = [...items];
  const worker = async () => {
    while (queue.length) await work(queue.shift());
  };
  await Promise.all(Array.from({ length: jobs }, worker));
}

/** Compare new media with the current ones: Infinity when there are none. */
async function compare(code, { config, media }, directory) {
  const { seconds, tolerance = seconds ? 0.002 : 0.0001 } = config.captures[code];
  const names = seconds ? [`${code}.webm`, `${code}.webp`] : [`${code}.webp`];
  if (seconds && !(await moves(join(directory, names[0])))) throw new Error("Nothing moves in this clip");
  let change = Infinity;
  if (names.every((name) => existsSync(join(media, name)))) {
    // The poster of an interaction shifts with its timing, so the clip decides for both.
    // An unreadable old file needs replacing as well.
    change = await difference(join(media, names[0]), join(directory, names[0])).catch(() => 1);
  }
  return { names, change, isChanged: change > tolerance };
}

async function capture(codes, project, { jobs, directory }) {
  const { config, glossary } = project;
  const usesPage = codes.some((code) => !config.captures[code].produce && !config.captures[code].scene);
  const scenes = await renderScenes(codes, { config, directory }).catch((error) => {
    throw new SetupError(error.message);
  });
  const stop = usesPage ? await serve(config) : async () => {};
  const outcomes = new Map();
  let browser;
  const work = async (code) => {
    try {
      // On a busy machine an interaction can start late or stutter. Only a change that shows in
      // every recording comes from the application.
      let attempts = config.captures[code].act ? 3 : 1;
      let outcome;
      do {
        await record(code, { browser, scenes, config, size: glossary.size, directory });
        outcome = await compare(code, project, directory);
      } while (--attempts && outcome.isChanged && outcome.change !== Infinity);
      outcomes.set(code, outcome);
    } catch (error) {
      outcomes.set(code, { error });
    }
  };
  try {
    if (usesPage) browser = await launch(config.launch);
    // Interactions are recorded as they happen. Other work would make them stutter.
    const isLive = (code) => Boolean(config.captures[code].act);
    await pool(
      codes.filter((code) => !isLive(code)),
      jobs,
      work,
    );
    await pool(codes.filter(isLive), 1, work);
  } finally {
    await browser?.close();
    await stop();
  }
  return outcomes;
}

function describe({ error, change, isChanged }) {
  if (error) return `failed   ${error.message.split("\n")[0]}`;
  if (change === Infinity) return "new";
  if (!isChanged) return "same";
  const percent = 100 * change;
  return `changed  ${percent.toFixed(2)}% of pixels`;
}

async function refresh(codes, project, { jobs, check, force }) {
  const { media } = project;
  // Moving a file into place needs the same disk, which the system's temporary directory may not be on.
  const directory = await mkdtemp(join(check ? tmpdir() : dirname(media), ".glossary-"));
  try {
    const outcomes = await capture(codes, project, { jobs, directory });
    for (const code of codes) console.log(`${code}  ${describe(outcomes.get(code))}`);
    const results = [...outcomes.values()];
    if (results.some(({ error }) => error)) {
      console.error("A capture failed, so no media were replaced.");
      return 1;
    }
    if (check) return results.some(({ isChanged }) => isChanged) ? 1 : 0;
    await mkdir(media, { recursive: true });
    for (const { names, isChanged } of results) {
      if (!isChanged && !force) continue;
      for (const name of names) await rename(join(directory, name), join(media, name));
    }
    return 0;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function parse(args) {
  try {
    return parseArgs({
      args,
      allowPositionals: true,
      options: {
        check: { type: "boolean" },
        offline: { type: "boolean" },
        force: { type: "boolean" },
        jobs: { type: "string", default: "3" },
        dir: { type: "string", default: dirname(fileURLToPath(import.meta.url)) },
        help: { type: "boolean", short: "h" },
      },
    });
  } catch (error) {
    throw new SetupError(error.message);
  }
}

async function main(args) {
  const { values, positionals } = parse(args);
  if (values.help) {
    console.log(help);
    return 0;
  }
  const jobs = Number(values.jobs);
  if (!Number.isInteger(jobs) || jobs < 1) throw new SetupError("--jobs takes a whole number from 1");
  const project = await load(resolve(values.dir));
  const problems = audit(project);
  if (values.offline) problems.push(...(await auditMedia(project)));
  if (problems.length) {
    console.error(problems.join("\n"));
    return values.offline ? 1 : 2;
  }
  if (values.offline) {
    console.log("Entries, captures and media agree.");
    return 0;
  }
  const available = Object.keys(project.config.captures);
  const chosen = [...new Set(positionals.map((code) => code.toUpperCase()))];
  const unknown = chosen.filter((code) => !available.includes(code));
  if (unknown.length) throw new SetupError(`Unknown code: ${unknown.join(", ")}`);
  const status = await refresh(chosen.length ? chosen : available, project, { ...values, jobs });
  if (chosen.length || status) return status;
  // A full run also finds the files of removed entries.
  const left = await auditMedia(project);
  if (left.length) console.error(left.join("\n"));
  return left.length ? 1 : 0;
}

main(process.argv.slice(2)).then(
  (status) => (process.exitCode = status),
  (error) => {
    console.error(error instanceof SetupError ? error.message : (error.stack ?? error));
    process.exitCode = 2;
  },
);
