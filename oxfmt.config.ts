import createOxfmtConfig from "@alexgorbatchev/typescript-ai-policy/oxfmt-config";

export default createOxfmtConfig(() => ({
  ignorePatterns: [
    ".agents/**",
    ".cache/**",
    "**/node_modules/**",
    "apps/devhost/dist/**",
    "apps/devhost/target/**",
    "apps/devhost/vendor/**",
    "docs/internal/architecture/**/*.html",
    "docs/internal/ux-flows/*.html",
    // The glossary's own tool, which updates replace as a whole, and what its refresh writes.
    "packages/devhost-ui/glossary/changes.mjs",
    "packages/devhost-ui/glossary/media.mjs",
    "packages/devhost-ui/glossary/record.mjs",
    "packages/devhost-ui/glossary/refresh.mjs",
    "packages/devhost-ui/glossary/seen.json",
    "packages/devhost-ui/glossary/site/glossary.css",
    "packages/devhost-ui/glossary/site/glossary.js",
    "packages/devhost-ui/glossary/site/index.html",
    "packages/devhost-ui/glossary/site/labels.js",
    "packages/devhost-ui/glossary/site/previews.js",
    "packages/devhost-ui/glossary/site/screens.js",
    "packages/devhost-ui/glossary/site/search.js",
    "packages/devhost-ui/glossary/site/theme.js",
    "packages/devhost-ui/glossary/site/viewer.js",
    "packages/devhost-ui/glossary/sources.mjs",
    "packages/devhost-ui/glossary/tool.json",
    "packages/playground/**",
  ],
}));
