// Serves a made-up shop with the real devtools and status pages in it. `setup.mjs` answers for devhost.
import { join } from "node:path";
import { readStatusPage } from "./statusPages.mjs";

const repository = join(import.meta.dir, "../../../..");
const app = join(repository, "apps/devhost");
const port = Number(process.argv[2]);

const build = Bun.spawnSync(["bun", "run", join(app, "scripts/buildDevtoolsBundle.ts")], {
  cwd: app,
  stdout: "ignore",
  stderr: "inherit",
});
if (!build.success) process.exit(1);

// A development build, as a dev server would serve: component source and third-party devtools need one.
const shop = await Bun.build({
  entrypoints: [join(import.meta.dir, "shop.jsx")],
  define: { "process.env.NODE_ENV": JSON.stringify("development") },
  sourcemap: "inline",
  target: "browser",
});
const script = await shop.outputs[0].text();

/** The document devhost's Rust server writes around a status page, without its fallback for browsers without scripts. */
async function renderStatusPage(page) {
  const bundle = page.kind === "agent-activity" ? "agentActivity" : "statusPages";
  const [css, js, theme] = await Promise.all([
    Bun.file(join(app, `dist/statuspage/${bundle}.css`)).text(),
    Bun.file(join(app, `dist/statuspage/${bundle}.js`)).text(),
    Bun.file(join(app, "assets/statuspage/theme.js")).text(),
  ]);
  const inline = (text) => text.replaceAll("</script", "<\\/script");
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${page.title}</title>
    <script>${inline(theme)}</script>
    <style>${css}</style>
  </head>
  <body data-devhost-recovery="${page.kind}">
    <div id="devhost-status"></div>
    <script id="devhost-status-data" type="application/json">${JSON.stringify(page).replaceAll("<", "\\u003c")}</script>
    <script>${inline(js)}</script>
  </body>
</html>`;
}

const html = (text) => new Response(text, { headers: { "Content-Type": "text/html; charset=utf-8" } });

Bun.serve({
  hostname: "127.0.0.1",
  port,
  async fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === "/") return new Response(Bun.file(join(import.meta.dir, "shop.html")));
    if (pathname === "/shop.js") return new Response(script, { headers: { "Content-Type": "text/javascript" } });
    const page = pathname.startsWith("/pages/") && readStatusPage(pathname.slice("/pages/".length));
    if (page) return html(await renderStatusPage(page));
    if (pathname.startsWith("/__devhost__/") && !pathname.includes("..")) {
      const asset = Bun.file(join(app, "dist/devtools", pathname.slice("/__devhost__/".length)));
      if (await asset.exists()) return new Response(asset);
    }
    return new Response("Not found", { status: 404 });
  },
});
