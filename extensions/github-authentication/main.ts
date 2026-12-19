// Built-in GitHub Authentication: upstream's `vscode.github-authentication` as is. Its sources in `src/` are a vendored
// copy (scripts/import-vscode-editor.mjs); this file is only the entry `build-extensions.mjs` compiles.
export { activate } from "./src/extension.ts";
