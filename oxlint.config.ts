import createOxlintConfig from "@alexgorbatchev/typescript-ai-policy/oxlint-config";

export default createOxlintConfig(() => ({
  ignorePatterns: [
    "**/coverage/**",
    "apps/devhost/dist/**",
    "apps/devhost/target/**",
    "apps/devhost/vendor/**",
    // The glossary's own tool, which updates replace as a whole, and what its refresh writes.
    "packages/devhost-ui/glossary/changes.mjs",
    "packages/devhost-ui/glossary/media.mjs",
    "packages/devhost-ui/glossary/record.mjs",
    "packages/devhost-ui/glossary/refresh.mjs",
    "packages/devhost-ui/glossary/site/glossary.js",
    "packages/devhost-ui/glossary/site/labels.js",
    "packages/devhost-ui/glossary/site/previews.js",
    "packages/devhost-ui/glossary/site/screens.js",
    "packages/devhost-ui/glossary/site/search.js",
    "packages/devhost-ui/glossary/site/theme.js",
    "packages/devhost-ui/glossary/site/viewer.js",
    "packages/devhost-ui/glossary/sources.mjs",
    "packages/playground/**",
  ],
}));
