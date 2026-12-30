import { init, parse } from "es-module-lexer";

export const eagerDevtoolsImports: Bun.BunPlugin = {
  name: "devhost-eager-devtools-imports",
  setup(builder) {
    builder.onLoad({ filter: /\/node_modules\/@tanstack\/[^/]*devtools[^/]*\/.*\.m?js$/ }, async ({ path }) => {
      const source = await Bun.file(path).text();
      await init;
      const [imports] = parse(source, path);
      const declarations: string[] = [];
      let end = 0;
      let rewritten = "";
      for (const entry of imports) {
        if (entry.type !== "dynamic" || entry.specifier === null || entry.attributes !== null) continue;
        const binding = `__devhost_eager_import_${declarations.length}`;
        declarations.push(`import * as ${binding} from ${JSON.stringify(entry.specifier)};`);
        rewritten += source.slice(end, entry.importStart) + `Promise.resolve(${binding})`;
        end = entry.importEnd;
      }
      if (!declarations.length) return;
      return { contents: `${declarations.join("\n")}\n${rewritten}${source.slice(end)}`, loader: "js" };
    });
  },
};
