import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import type { IExtensionManifest } from "../vs/platform/extensions/common/iExtensionManifest.ts";
import type { IContributingExtension } from "../vs/workbench/contrib/tasks/common/problemMatcherRegistry.ts";

/** An extension of the repository's `extensions/` by folder name, as its manifest declares it. */
export function builtinExtension(name: string): IContributingExtension {
    const path = resolve(import.meta.dirname, "../../extensions", name, "package.json");
    return { id: `vscode.${name}`, manifest: JSON.parse(readFileSync(path, "utf8")) as IExtensionManifest };
}
