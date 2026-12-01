import * as fs from "node:fs";
import * as path from "node:path";

import { writeNpmProject } from "./npmProject.ts";

// stylelint.vscode-stylelint from the registry: the extension does not bundle the linter, its server loads
// `stylelint` from the project's `node_modules`, as ESLint does.

export const STYLELINT_ID = "stylelint.vscode-stylelint";

/** The rule both files break: `#ffffff` is expected to be `#fff`. */
export const STYLELINT_RULE = "color-hex-length";

/** The text of the opened file after Stylelint's autofix. */
export const STYLELINT_FIXED = "a {\n  color: #fff;\n}\n";

/**
 * Writes `styles.css` (the one to open) and `unopened.css` (only Stylelint: Lint All Files reports it), each
 * breaking {@link STYLELINT_RULE}; returns the path of `styles.css`.
 */
export function writeStylelintProject(projectRoot: string): string {
    writeNpmProject(projectRoot, "stylelint", "stylelint-config-standard");
    fs.writeFileSync(path.join(projectRoot, ".stylelintrc.json"), '{ "extends": ["stylelint-config-standard"] }\n');
    fs.writeFileSync(path.join(projectRoot, "unopened.css"), "b {\n  color: #aabbcc;\n}\n");
    const file = path.join(projectRoot, "styles.css");
    fs.writeFileSync(file, "a {\n  color: #ffffff;\n}\n");
    return file;
}
