import { fileURLToPath } from "node:url";

// astro-build.astro-vscode bundles its language server, TypeScript and Prettier; it takes the `tsdk` from
// `<env.appRoot>/extensions/node_modules/typescript/lib`, where Diode links its own TypeScript.

export const ASTRO_ID = "astro-build.astro-vscode";

/**
 * `astro.config.mjs` wakes the extension. `src/pages/index.astro` imports `Card.astro` and assigns a string to a
 * `number` in its frontmatter; `src/util.ts` imports the same component (the TypeScript plugin of the extension).
 * No `astro` in node_modules: the server warns `Couldn't find Astro in workspace` and works, as in VS Code.
 */
export const ASTRO_SAMPLE_DIR = fileURLToPath(new URL("../fixtures/astroSample", import.meta.url));
