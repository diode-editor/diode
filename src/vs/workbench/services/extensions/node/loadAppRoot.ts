// `vscode.env.appRoot`: Diode has no install directory, so the app root is a directory in the user cache with the
// parts of VS Code's layout that extensions look for there in `activate()`: rg (Todo Tree) and the TypeScript that
// VS Code ships with its built-in extensions (Astro and Volar take their `tsdk` from it).

import { mkdirSync, symlinkSync } from "node:fs";
import { dirname, join } from "node:path";

import { populateCacheDirSync } from "../../../../base/node/assets/extractBundleToCache.ts";
import { packagedAssetCacheDir } from "../../../../base/node/assets/packagedAsset.ts";
import { loadRipgrepAppRoot } from "../../search/node/loadRipgrep.ts";

import { bundledTsServerTarget } from "./loadTsServer.ts";

/** Where VS Code keeps its TypeScript inside the app root (`<appRoot>/extensions/node_modules/typescript/lib`). */
export const TYPESCRIPT_APP_ROOT_DIR = "extensions/node_modules/typescript";

/**
 * The rg app root plus a link to the TypeScript package. Without TypeScript (dev without devDeps) or without the rg
 * app root, and when the cache is not writable, the rg app root is the answer as before. Links, not copies: the rg
 * layout and the TypeScript package stay where they are; a junction needs no privileges on Windows.
 */
export function resolveAppRoot(rgAppRoot: string, typescriptDir: string | null, cacheRoot?: string): string {
    if (rgAppRoot === "" || typescriptDir === null) return rgAppRoot;
    try {
        const appRoot = packagedAssetCacheDir("app-root", Buffer.from(`${rgAppRoot}\0${typescriptDir}`), cacheRoot);
        populateCacheDirSync(
            appRoot,
            (tmpDir) => {
                symlinkSync(join(rgAppRoot, "node_modules"), join(tmpDir, "node_modules"), "junction");
                mkdirSync(join(tmpDir, dirname(TYPESCRIPT_APP_ROOT_DIR)), { recursive: true });
                symlinkSync(typescriptDir, join(tmpDir, TYPESCRIPT_APP_ROOT_DIR), "junction");
            },
            // Another diode links the same few entries in milliseconds; a stale lock must not hold the extension host
            // for the default 30 s when the rg app root is a fine answer.
            { waitTimeoutMs: 2_000 },
        );
        return appRoot;
    } catch {
        return rgAppRoot;
    }
}

let cached: string | undefined;

/**
 * The directory exists once this returns; `""` when even rg has no app root. Computed once per process. In a build
 * the TypeScript package is unpacked with the ts-server bundle right before the extension host spawns.
 */
export function loadAppRoot(): string {
    cached ??= resolveAppRoot(loadRipgrepAppRoot(), bundledTsServerTarget()?.typescriptDir ?? null);
    return cached;
}
