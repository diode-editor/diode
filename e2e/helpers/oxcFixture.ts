import * as fs from "node:fs";
import * as path from "node:path";

import { writeNpmProject } from "./npmProject.ts";

// oxc.oxc-vscode from the registry: the extension bundles neither tool, it runs `oxlint` and `oxfmt` from the
// project's `node_modules` with the `node` on PATH.

export const OXC_ID = "oxc.oxc-vscode";

/** `prefer-const` has a safe fix (Fix all applies it); `no-debugger` is on by default, its fix is only a suggestion. */
const OXLINTRC = '{ "rules": { "prefer-const": "warn" } }\n';

/** `let` for Fix all, `debugger` for the default rule, `return   greeting` without `;` for oxfmt. */
const APP_JS = 'let greeting = "hi";\nfunction greet() {\n  debugger;\n  return   greeting\n}\ngreet();\n';

/** `app.js` after Fix all (file) and Format Document. */
export const OXC_FIXED_AND_FORMATTED =
    'const greeting = "hi";\nfunction greet() {\n  debugger;\n  return greeting;\n}\ngreet();\n';

/** oxfmt is not the only JavaScript formatter in Diode: the language-scoped default picks it, as its readme says. */
export const OXC_SETTINGS = { "[javascript]": { "editor.defaultFormatter": OXC_ID } };

/** Writes the project with `oxlint` and `oxfmt` installed; returns the path of `app.js`. */
export function writeOxcProject(projectRoot: string): string {
    writeNpmProject(projectRoot, "oxlint", "oxfmt");
    fs.writeFileSync(path.join(projectRoot, ".oxlintrc.json"), OXLINTRC);
    const file = path.join(projectRoot, "app.js");
    fs.writeFileSync(file, APP_JS);
    return file;
}
