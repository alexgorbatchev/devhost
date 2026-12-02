import { fileURLToPath } from "node:url";
import tailwindPlugin from "bun-plugin-tailwind";

const packageURL = new URL("../../../packages/devhost-ui/package.json", import.meta.url);
const outputDirectoryPath = fileURLToPath(new URL("../dist/statuspage/", import.meta.url));

/** One self-contained page script and its stylesheet, both inlined into the documents that use them. */
async function buildPage(exportName: string, stylesheetPath: string, name: string): Promise<void> {
  const result = await Bun.build({
    entrypoints: [fileURLToPath(import.meta.resolve(`@alexgorbatchev/devhost-ui/${exportName}`, packageURL.href))],
    target: "browser",
    format: "iife",
    minify: true,
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    outdir: outputDirectoryPath,
    naming: `${name}.js`,
  });
  if (!result.success) throw new Error(`Failed to build ${name}: ${result.logs.map(String).join("\n")}`);
  const stylesheet = await Bun.build({
    entrypoints: [
      fileURLToPath(new URL(`../../../packages/devhost-ui/src/statusPages/${stylesheetPath}`, import.meta.url)),
    ],
    plugins: [tailwindPlugin],
    minify: true,
    outdir: outputDirectoryPath,
    naming: `${name}.css`,
  });
  if (!stylesheet.success) throw new Error(`Failed to build ${name} styles: ${stylesheet.logs.map(String).join("\n")}`);
}

export async function buildStatusPages(): Promise<void> {
  await buildPage("status-pages", "statusPages.css", "statusPages");
  // The live agent activity page carries the chat UI, which the other status pages, inlined into every 404 and
  // recovery document, should not.
  await buildPage("agent-activity", "agentActivity.css", "agentActivity");
}
