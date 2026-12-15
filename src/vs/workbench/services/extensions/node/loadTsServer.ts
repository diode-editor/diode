import { createRequire } from "node:module";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

import { extractBundleToCache } from "../../../../base/node/assets/extractBundleToCache.ts";
import { packagedAssetCacheDirByName, readPackagedAssetView } from "../../../../base/node/assets/packagedAsset.ts";

/** In lockstep with scripts/pack-ts-server.mjs and build-*. */
const ASSET_NAME = "ts-server.bundle";

/** In lockstep with scripts/pack-ts-server.mjs. */
const SERVER_ENTRY = "typescript-language-server/lib/run-cli.cjs";
const TYPESCRIPT_ENTRY = "node_modules/typescript";
const TSSERVER_ENTRY = `${TYPESCRIPT_ENTRY}/lib/tsserver.js`;
/** The HTML server shares the bundle for its TypeScript (the `<script>` mode); in lockstep with scripts/pack-ts-server.mjs. */
const HTML_SERVER_ENTRY = "html-language-features/server/out/node/htmlServerMain.mjs";
/** The JSON server only shares the bundle's unpacking; in lockstep with scripts/pack-ts-server.mjs. */
const JSON_SERVER_ENTRY = "json-language-features/server/out/node/jsonServerMain.mjs";

export interface ITsServerPaths {
    /** A CJS shim: works both under node and under diode-as-node. */
    readonly serverPath: string;
    readonly tsserverPath: string;
    /** The TypeScript package (`lib/`, `package.json`) that holds `tsserverPath`; `env.appRoot` links it. */
    readonly typescriptDir: string;
    /** The vendored HTML language server (`extensions/html-language-features`), an ESM file. */
    readonly htmlServerPath: string;
    /** The vendored JSON language server (`extensions/json-language-features`), an ESM file. */
    readonly jsonServerPath: string;
}

interface IBundleSource {
    readonly cacheDir: string;
}

let cachedTarget: ITsServerPaths | null | undefined;
let cachedSource: IBundleSource | null | undefined;
let ensurePromise: Promise<void> | null = null;

/**
 * Doesn't wait for extraction: the cache directory is deterministic, and the entry appears only whole
 * (directory rename is atomic), so `existsSync` checks readiness. `null` in dev without devDeps.
 */
export function bundledTsServerTarget(): ITsServerPaths | null {
    if (cachedTarget !== undefined) return cachedTarget;
    cachedTarget = computeTarget();
    return cachedTarget;
}

/** Never throws: extraction is fire-and-forget, a failure shows as the bundled candidate never passing existsSync. */
export function ensureTsServer(onError?: (err: unknown) => void): Promise<void> {
    if (ensurePromise !== null) return ensurePromise;
    ensurePromise = (async () => {
        const source = bundleSource();
        if (source === null) return; // dev: node_modules, nothing to extract
        const bundle = readPackagedAssetView(ASSET_NAME);
        // Stryker disable next-line all: file is outside coverage (the bundle source depends on SEA/self-extract); the source logic is covered by packagedAsset (units), the whole path by e2e lspBundled
        if (bundle === null) return;
        await extractBundleToCache(bundle, source.cacheDir);
    })().catch((err: unknown) => {
        onError?.(err);
    });
    return ensurePromise;
}

function computeTarget(): ITsServerPaths | null {
    const source = bundleSource();
    if (source !== null) {
        return {
            serverPath: path.join(source.cacheDir, ...SERVER_ENTRY.split("/")),
            tsserverPath: path.join(source.cacheDir, ...TSSERVER_ENTRY.split("/")),
            typescriptDir: path.join(source.cacheDir, ...TYPESCRIPT_ENTRY.split("/")),
            htmlServerPath: path.join(source.cacheDir, ...HTML_SERVER_ENTRY.split("/")),
            jsonServerPath: path.join(source.cacheDir, ...JSON_SERVER_ENTRY.split("/")),
        };
    }
    // Dev: real node needs no shim, hand out cli.mjs as is.
    try {
        const require_ = createRequire(import.meta.url);
        return {
            serverPath: require_.resolve("typescript-language-server/lib/cli.mjs"),
            tsserverPath: require_.resolve("typescript/lib/tsserver.js"),
            typescriptDir: path.dirname(require_.resolve("typescript/package.json")),
            // `npm run build:extensions` (and `prestart`) builds it in the repo.
            htmlServerPath: fileURLToPath(
                new URL(`../../../../../../extensions/${HTML_SERVER_ENTRY}`, import.meta.url),
            ),
            jsonServerPath: fileURLToPath(
                new URL(`../../../../../../extensions/${JSON_SERVER_ENTRY}`, import.meta.url),
            ),
        };
    } catch {
        return null;
    }
}

/**
 * Doesn't read the bundle bytes, the key is the build-time digest: paths are handed out on the way to the first
 * frame.
 */
function bundleSource(): IBundleSource | null {
    if (cachedSource !== undefined) return cachedSource;
    // Stryker disable all: file is outside coverage (the bundle source depends on SEA/self-extract); the source logic is covered by packagedAsset (units), the whole path by e2e lspBundled
    const cacheDir = packagedAssetCacheDirByName("ts-server", ASSET_NAME);
    cachedSource = cacheDir === null ? null : { cacheDir };
    // Stryker restore all
    return cachedSource;
}
