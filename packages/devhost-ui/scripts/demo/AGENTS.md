# Demo and guide recording (`packages/devhost-ui/scripts/demo/`)

Local contributor rules for recording the promo video, single scenes, and public guide films. Inherit package commands and boundaries from `../../AGENTS.md`.

Before recording, re-timing, editing narration, or publishing media, load [Refreshing the devhost demo](../../../../docs/internal/references/demo-recording.md) for prerequisites, artifact paths, and the Demo coverage table.

## Commands

- Record scenes and render promo (Linux for published media): `just demo record` (or `just demo record <scene>` for one silent captioned scene)
- Re-render promo from latest/named recording: `just demo promo [path]`
- Regenerate promo ElevenLabs narration (bills `ELEVENLABS_API_KEY`): `just demo audio`
- Record and render all/one guide film: `just demo guides [guide-slug]`
- Re-render one guide film from latest recording: `just demo guide-film <guide-slug>`
- Generate guide ElevenLabs narration (unchanged takes reused; append `retake` to re-speak): `just demo audio-guides [guide-slug] [retake]`
- Unit tests (also in `just ui check`): `just demo test`

## Recording and fixture invariants

- **Real playground & Caddy:** Capture real playground interactions through the compiled `devhost` and existing managed Caddy on port 443 using portless HTTPS URLs. Inherit the devhost state directory, remove only the recording manifest's routes, stop owned processes on success and failure, and leave the shared Caddy running. Concurrent runs must use distinct `.localhost` hostnames. Omit `BASH_ENV` in recording subprocesses so shell launchers preserve runtime binary selection.
- **Isolated playground copy:** Keep edits inside a per-run copy under ignored `.tmp/demos/`, retain actual edits in `agent-changes.json`, and restore copied source during cleanup. Never edit or reset checkout source.
- **Readiness & navigation:** Wait for a stack with `isDemoStackReady.ts` (sends `Sec-Fetch-Dest: document`; plain requests report readiness while browser navigations still get the startup page). Load the playground and wait for UI/fonts before starting capture; reuse that page across browser scenes, keep real HMR and client-side Query navigation visible, and fail on unexpected full-page navigations. Fixed pauses are allowed only for viewer pacing.
- **Browser sequence & capture scale:** Keep the promo sequence service logs -> toolbar/worktrees -> selected page context/native chat/live fix -> TanStack Query -> minimize Query and end. Capture promo scenes and browser guides at scale 2 via Chromium's `--force-device-scale-factor` (Playwright's emulated `deviceScaleFactor` does not reach screencast); keep single scenes at scale 1. Request reduced motion and use click rings without action text labels.
- **Native Codex annotation recording:** Preserve configured CLI auth, settings, and model defaults. Let the browser accept its own tab-share request (`--auto-accept-this-tab-capture`); never simulate capture or automate permission decisions (`waitForAgent` stops if the agent asks). Scope the recording manifest's chat `prompt` to the copied layout.
- **Terminal guides:** Each terminal guide is one VHS recording that clears the screen out of sight before every step. `findGuideStepWindows.ts` slices steps at empty-screen frames—never time steps from tape pauses (2x VHS runs faster than real time). Keep step output brighter than an empty screen.
- **Special guide scenes:** Source-highlight uses the running stack's native source-locator API with DOM-match diagnostics; Docker uses a per-run container cleaned up afterward; shared-listener owns an isolated Caddy state/admin/ports and stops only that Caddy.

## HyperFrames projects, narration, and media publishing

- **`promo/` vs `guide/`:** `promo/` is a HyperFrames project whose `package.json` pins HyperFrames and must stay outside root `workspaces`. `guide/` has no `package.json` and shares `promo/`'s pinned HyperFrames and `film.css`. Neither promo nor guides have music—narration is the only sound. Request real footage with `data-footage` on `<video>` (never rebuild devhost UI in HTML) and read colors from staged `--dh-*` tokens. Never commit staged footage, fonts, GSAP, or tokens.
- **Narration & timings:** Tracked ElevenLabs audio lives under `promo/assets/audio/` and `guide/assets/audio/` so renders need no API key. `guide/assets/audio/timings.json` hashes each line's ElevenLabs request so `generateGuideAudio.ts` speaks only changed/missing lines—edit `guide/narration.json` and run `just demo audio-guides`; never edit `timings.json` or replace MP3s by hand. Change guide steps, `guide/narration.json`, and audio together (`planGuideFilm.ts` requires exact clip matching). Promo `just demo audio` speaks every line; re-time `promo/index.html` and frames to the updated `timings.json`.
- **Bun 1.4 stream quirk:** Read ElevenLabs SDK streams to bytes before `Bun.write` (`Bun.write(path, new Response(stream))` hangs on Bun 1.4).
- **Published media:** Track WebP posters, VTT captions, README `promo-preview.webp`, and `packages/docs/src/promoDemo.html`; never commit `*.mp4` (`packages/docs/demo-media.json` pins SHA-256 assets on the non-version `media` GitHub release). Publish only reviewed media (`just docs publish-media`) with complete HTTPS docs URLs.
- **Demo browser env:** `launchDemoBrowser` uses the environment built by `createDemoRuntime` (not test-support's `createOwnedBrowserEnvironment`).
