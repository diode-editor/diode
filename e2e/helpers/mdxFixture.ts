import { fileURLToPath } from "node:url";

// unifiedjs.vscode-mdx bundles its language server and a tsserver plugin: the TypeScript features of `.mdx` (JSX
// diagnostics, hover) come from the built-in TypeScript, which the extension wakes with `Extension.activate()`.

export const MDX_ID = "unifiedjs.vscode-mdx";

/**
 * `doc.mdx` imports `Button` from `Button.tsx` (with a doc comment), has `word` to toggle on line 5 and an expression
 * with an undefined name on line 9; `tsconfig.json` turns on `mdx.checkMdx`. No `node_modules`: TypeScript is the
 * editor's own.
 */
export const MDX_SAMPLE_DIR = fileURLToPath(new URL("../fixtures/mdxSample", import.meta.url));
