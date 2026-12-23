import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "bun:test";

const docsPackagePath = new URL("../..", import.meta.url);

describe("docs sync script", () => {
  it("writes the manifest reference and the favicon", () => {
    const syncResult = Bun.spawnSync(["bun", "sync.ts"], {
      cwd: docsPackagePath.pathname,
      stderr: "pipe",
      stdout: "pipe",
    });

    expect(syncResult.exitCode).toBe(0);

    const manifest = readFileSync(join(docsPackagePath.pathname, "../../apps/devhost/devhost.example.toml"), "utf8");
    const reference = readFileSync(
      join(docsPackagePath.pathname, "src/content/docs/reference/devhost-example.md"),
      "utf8",
    );
    expect(reference).toStartWith('---\ntitle: "Manifest reference"\n---\n');
    expect(reference).toEndWith(`\`\`\`toml\n${manifest.trimEnd()}\n\`\`\`\n`);
    expect(readFileSync(join(docsPackagePath.pathname, "public/favicon.svg"), "utf8")).toStartWith("<svg ");
  });
});
