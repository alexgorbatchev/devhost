---
created_on: 2026-12-26 05:23
last_modified: 2026-12-27 17:56
status: current
---

# Devtools Shadow DOM styling, tokens, and top-layer mechanics

Maintained internal reference for `packages/devhost-ui/src/devtools/`. Covers Shadow DOM CSS isolation, `:host` resets, `@property` and `@font-face` escape hatches, `@alexgorbatchev/shadcn` token mapping, `DevtoolsTopLayer` / `AnnotationTopLayer` promotion, z-index token constraints, and keyboard event retargeting.

## Shadow DOM stylesheet delivery and resets

- The injected devtools UI mounts inside its own Shadow DOM root.
- Styling uses the Tailwind v4 entry stylesheet at `shared/devtools.css`, installed into the active Shadow DOM root via `shared/devtoolsStyles.ts`. CSS text comes from `shared/devtoolsCssText.ts` (an empty placeholder replaced at build time by `apps/devhost/scripts/buildDevtoolsBundle.ts` for shipped runtime, `inlineDevtoolsStylesheet` in the Bun Storybook configuration for Storybook, and `transform` in `browser-test.config.ts` for browser tests). Never read the stylesheet from the host document.
- Tailwind Preflight is allowed only inside the devtools Shadow DOM root. Never load the devtools stylesheet into host-page globals or add CSS modules / document-global CSS.
- `:host` is reset with `all: initial !important`, `display: contents`, and `pointer-events: none`. Host-page rules matching the host element still beat plain `:host` rules and inherit into the shadow tree; only an inner-context `!important` wins. Base typography therefore lives on `:host > *` (not `:host`), and every interactive surface opts back in with `pointer-events-auto`.
- Keep every theme size in `px` (`--spacing`, `--text-*`, radii): `rem` resolves against the host document's root font size and would rescale with the host page.
- Browsers ignore `@property` inside a shadow root, leaving Tailwind v4's `--tw-*` variables undefined so border, ring, shadow, and transform utilities compute to nothing in production. `shared/devtoolsStyles.ts` restates every registered property's initial value in `@layer properties` when installing into a shadow root. Storybook's preview also loads `devtools.css` into the main document (masking this); the `ShadowRootWithoutDocumentStyles` App story covers it inside a clean iframe.
- Browsers ignore `@font-face` inside a shadow root. `shared/registerDevtoolsFonts.ts` registers the devtools font with `document.fonts` under the namespaced `devhost JetBrains Mono` family (the documented document-level escape hatch for fonts). Bun emits `.woff2` subsets as content-hashed files under `/__devhost__/assets/`; the Rust server embeds and serves them with immutable caching.

## Library tokens and density

- `@alexgorbatchev/shadcn` declares its defaults (`--ag-*` sizing and font, `--radius`, `--faint-foreground`, `--destructive-soft`, `--terminal-background`, sidebar colors) on `:root`, which never matches inside a shadow root. `shared/devtools.css` therefore declares the complete library token contract on `:host`, mapped onto `--dh-*` with compact density so library components never inherit host-page tokens. Add any new library token there too.
- `DensityProvider` subtrees override density tokens via `[data-density]`. `DevtoolsDensity` wraps both top layers: compact on desktop, touch density below `48rem` or with a coarse pointer. Size hand-built controls with density utilities (`h-control`, `w-control`, `min-h-control-lg`) plus `relative touch-target` (never fixed heights), and pass `touchOnMobile` to any nested `DensityProvider`. `LibraryControlsIgnoreHostTokens` covers host-token isolation in a clean frame.
- Text sizes use the library scale: `text-xs` (11px), `text-sm` (12px, controls and body), `text-base` (density body), `text-lg` (density heading, 13px compact). `devtools.css` sets only compact line heights—never redefine `--text-*` sizes there.
- Tailwind discovers `@alexgorbatchev/shadcn` classes via `@alexgorbatchev/shadcn/sources/core.css` plus one `sources/<entry>.css` per optional entry point. Whenever a bundle imports another entry point, import its source list in that bundle's stylesheet (`src/devtools/shared/devtools.css`, `src/statusPages/statusPages.css`, or `src/statusPages/agentActivity.css`); a missing list silently leaves components unstyled.

## Top-layer management and promotion

- Ordinary devtools surfaces share `DevtoolsTopLayer`, a passive manual popover above host stacking contexts and clipping ancestors, ordered by `--devhost-z-*`.
- Chat and annotation controls share `AnnotationTopLayer`, a separate manual popover above native host and devhost popups.
- Selection highlights and the drawing canvas follow the chat target:
  - With `devhost` target, devhost's UI is the subject: they join chat's layer above every devhost surface, and devhost controls are selectable (`usePageSelection`'s `canSelectDevtools`).
  - With `project` target, a second `AnnotationTopLayer` with `placement="below-devtools"` holds them: it re-enters above host popovers and modal dialogs, then re-enters the root and chat's layer (`coverReference`) above itself (`shared/promoteAnnotationTopLayer.ts`). It ignores devhost's own toggles, follows host popups only, and keeps devhost controls working during selection.
  - `App` keys `PageChat` by target so placement is fixed for each mounted chat. Never add independent top-layer entries to individual surfaces (entry order overrides z-index relationships).
- Host popovers and modal dialogs opened later enter the top layer above `DevtoolsTopLayer`, so `shared/promoteDevtoolsTopLayer.ts` re-enters (hides and shows within one task to preserve focus, scroll offsets, and transitions) after every host `toggle` event observed on the document. Popovers inside host shadow roots emit none, so `HighlightOverlay` and React Highlight also re-enter when showing host markers.
- Open annotation layers inside the root do not hold `DevtoolsTopLayer`: the root re-enters, then layers placed above it re-enter in the same task, while a `below-devtools` layer stays beneath it. `DevtoolsTopLayer` ignores its annotation layers' own toggles.
- Re-entry waits while a devtools popover or dialog is open, and while a closing popover still has computed `overlay: auto` (otherwise a toolbar panel loses its anchor when its trigger re-enters above it; `:popover-open` alone stops matching before the exit fade finishes). Retry on overlay transition completion or cancellation.
- A host modal makes ordinary controls outside it inert (promotion changes paint order only). `observeAnnotationTopLayer` moves only the owned annotation mount into the active modal/popover (preserving target node, anchor, and open state; auto/hint popover ancestry prevents annotation clicks from light-dismissing the target). When the target lives in a different tree, the mount uses an owned shadow host with the compiled stylesheet and source root's color scheme. Observe document and accessible shadow-root toggles directly, discover added shadow trees, and return the mount when targets close or disappear. Never patch host platform methods or reparent host panels.
- Toolbar panels use the Popover API (`ToolbarPopover`) plus CSS anchor positioning for native light-dismiss and single-open coordination. Other floating surfaces stay mounted and toggle `hidden`/`inert`; both use `devhost-fade` for enter/exit transitions, and `useRetainedValue` keeps their last content while fading out.

## Z-index layering and CSS minifier constraints

- Layering uses `--devhost-z-*` tokens in `shared/devtools.css`, bottom to top:
  1. `overlay` — cursor highlights
  2. `popover` — component-source menu
  3. `dock` — toolbar
  4. `edge` — chat panel
  5. `modal` — modal windows (config editor, and chat dialog container when `devhost` target has marks or an armed tool so dialogs can be marked)
  6. `annotation` — element selection and drawings (in chat's layer with `devhost` target; with `project` target they use their own `below-devtools` top-layer entry)
  7. `annotation-controls` — floating tools and hint
  8. `annotation-modal` — chat's own dialogs (backdrop dims floating tools unless dropped to `modal` for marking)
- Ending annotation with `Escape` must prevent the target's default close request; a later `Escape` resumes native dismissal.
- `position: fixed` always creates a stacking context: put `--devhost-z-*` on the outermost fixed element of a surface, not on a child inside a fixed wrapper.
- Bun's CSS minifier rounds numbers to six significant digits. Keep z-index and other large numeric token values within six significant digits or neighboring layers collapse into one and fall back to DOM order. Storybook uses Vite and does not catch this; `apps/devhost/tests/devtools_assets_injection.rs` verifies the shipped bundle.

## Component styling, ANSI contrast, and keyboard retargeting

- Direct JSX `style={...}` props are permitted only for dynamic geometry (measured top/left/width/height). Static visual values belong in Tailwind classes or semantic CSS variables.
- Shared lint policy bans `className`/`style` on components, single-component wrapper styling elements, and `[&...]` child selectors. Expose typed props on the owning component instead:
  - Icons render through `components/ui/Icon` (`glyph`, `size`, `tone`, `isSpinning`); `Icon` marks the Lucide glyph with data attributes styled by `[data-slot="icon"]` in `shared/devtools.css`.
  - Icon-only raw buttons use a visually hidden `sr-only` text child rather than `aria-label`.
  - Children reacting to parent state use `group` variants on the child, not parent selectors.
  - Use `shared/components/FloatingSurface` for viewport-coordinate popups, `shared/components/PanelActions` for panel-level actions, and the library's `ButtonGroup` for joined neighbors. Compose library controls directly, using `IconText` for labeled icons and `Kbd aria-hidden="true"` for a button's shortcut hint.
- Exception (ANSI service logs): `LogAnsiFragment` receives dynamic ANSI foreground/background colors, measures the rendered background before paint, and uses `use-color` to adjust only the foreground to 4.5:1 while keeping ANSI backgrounds opaque and dimming text only. Recompute when the theme changes.
- Exception (Redux monitor): the upstream Redux DevTools App owns its Emotion styles inside its separate monitor window document; never load them into the host document or restyle the upstream panel.
- Keyboard retargeting: keyboard events leaving the shadow root retarget to its host, so host shortcuts cannot tell a devtools field has focus. `DevtoolsTopLayer` stops propagation of every `keydown`, `keypress`, and `keyup` from inside devtools at the shadow root. Devtools listeners on `document` or `window` that must see those keys (e.g. `Escape` ending selection or cancelling a drawing move) must listen in the capture phase. Third-party document listeners reading `event.target` see the shadow host and must read `composedPath()[0]` instead.
