// Makes a .feature file something Vitest can run (vitest.config.ts): Cucumber's own parser reads it, and run.ts runs it.
// A mistake in the Gherkin stops here, with its line.
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { read } from "./read.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const slashes = (file) => file.replaceAll("\\", "/");

/** @returns {import("vite").Plugin} */
export function features() {
  return {
    name: "showsteward-features",
    enforce: "pre",
    // What a feature file becomes depends on which files of sentences there are: a kept one would miss a new one.
    configureVitest: ({ defineCacheKeyGenerator }) => defineCacheKeyGenerator(({ id }) => (id.split("?")[0].endsWith(".feature") ? false : undefined)),
    transform(text, id) {
      const file = slashes(id.split("?")[0]);
      if (!file.endsWith(".feature")) return null;
      const feature = read(text, slashes(path.relative(path.join(here, "../../.."), file)));
      // The shared sentences, and those of the part it is in: another part's may say the same words of something else.
      const imports = ["shared", feature.file.split("/")[2]].flatMap((part) => {
        const steps = path.join(here, "../steps", part);
        if (!existsSync(steps)) return [];
        return readdirSync(steps)
          .filter((name) => name.endsWith(".ts"))
          .map((name) => `import ${JSON.stringify(slashes(path.join(steps, name)))};`);
      });
      const code = [...imports, `import { run } from ${JSON.stringify(slashes(path.join(here, "run.ts")))};`, `run(${JSON.stringify(feature)});`];
      return { code: code.join("\n"), map: { mappings: "" } };
    },
  };
}
