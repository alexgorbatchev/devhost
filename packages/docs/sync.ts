import fs from "node:fs";
import path from "node:path";

import { DESIGN_TOKENS } from "@alexgorbatchev/devhost-design";

import { createFaviconSvg } from "./src/favicon/createFaviconSvg";

const docsPackagePath = import.meta.dir;
const repositoryRootPath = path.resolve(docsPackagePath, "../..");
const docsContentPath = path.join(docsPackagePath, "src/content/docs");
const manifestReferenceSourcePath = path.join(repositoryRootPath, "apps/devhost/devhost.example.toml");
// Starlight links every page to `favicon.svg` at the site root, which `public/` supplies.
const faviconPath = path.join(docsPackagePath, "public/favicon.svg");

syncDocsSite();

function syncDocsSite(): void {
  fs.mkdirSync(docsContentPath, { recursive: true });
  syncManifestReference();
  // Earlier versions generated a landing page here. A checkout that still holds it would serve it in place of the
  // home page, src/pages/index.astro.
  fs.rmSync(path.join(docsContentPath, "index.mdx"), { force: true });
  fs.writeFileSync(faviconPath, createFaviconSvg(DESIGN_TOKENS));
}

function syncManifestReference(): void {
  const manifestReferenceContents: string = fs.readFileSync(manifestReferenceSourcePath, "utf8");
  const manifestReferencePagePath: string = path.join(docsContentPath, "reference/devhost-example.md");
  const manifestReferencePageBody: string = [
    "Configure a repeatable development stack with HTTPS routes, service dependencies, and health checks. Copy the sections you need from this annotated manifest and adapt commands and paths to your project.",
    "",
    "```toml",
    manifestReferenceContents.trimEnd(),
    "```",
  ].join("\n");

  fs.mkdirSync(path.dirname(manifestReferencePagePath), { recursive: true });
  fs.writeFileSync(manifestReferencePagePath, createMarkdownPage("Manifest reference", manifestReferencePageBody));
}

function createMarkdownPage(title: string, body: string): string {
  const trimmedBody: string = body.trim();

  return `---\ntitle: ${JSON.stringify(title)}\n---\n\n${trimmedBody}\n`;
}
