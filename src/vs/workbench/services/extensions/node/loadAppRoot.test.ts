import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import * as path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createTempWorkspace, type ITempWorkspace } from "../../../../../TestUtils/TempWorkspace.ts";

import { RIPGREP_APP_ROOT_DIR } from "../../search/node/loadRipgrep.ts";

import { loadAppRoot, resolveAppRoot, TYPESCRIPT_APP_ROOT_DIR } from "./loadAppRoot.ts";

describe("resolveAppRoot", () => {
    let workspace: ITempWorkspace;
    let root: string;
    let rgAppRoot: string;
    let typescriptDir: string;
    let cacheRoot: string;

    beforeEach(() => {
        workspace = createTempWorkspace({ prefix: "diode-app-root-" });
        root = workspace.dir;
        rgAppRoot = path.join(root, "rg");
        workspace.writeFile(`rg/${RIPGREP_APP_ROOT_DIR}/rg`, "rg");
        typescriptDir = path.join(root, "typescript");
        workspace.writeFile("typescript/package.json", '{"version":"5.9.3"}');
        mkdirSync(path.join(typescriptDir, "lib"));
        cacheRoot = path.join(root, "cache");
    });

    afterEach(() => {
        workspace.dispose();
    });

    it("holds rg and the TypeScript package at VS Code's paths", () => {
        const appRoot = resolveAppRoot(rgAppRoot, typescriptDir, cacheRoot);
        expect(appRoot.startsWith(path.join(cacheRoot, "app-root"))).toBe(true);
        expect(readFileSync(path.join(appRoot, RIPGREP_APP_ROOT_DIR, "rg"), "utf8")).toBe("rg");
        expect(readFileSync(path.join(appRoot, TYPESCRIPT_APP_ROOT_DIR, "package.json"), "utf8")).toBe(
            '{"version":"5.9.3"}',
        );
        // A link, not a copy: the bundled TypeScript unpacked after this call shows up under the app root.
        writeFileSync(path.join(typescriptDir, "lib", "typescript.js"), "");
        expect(existsSync(path.join(appRoot, TYPESCRIPT_APP_ROOT_DIR, "lib", "typescript.js"))).toBe(true);
    });

    it("is the same directory for the same parts and another one for another TypeScript", () => {
        const appRoot = resolveAppRoot(rgAppRoot, typescriptDir, cacheRoot);
        expect(resolveAppRoot(rgAppRoot, typescriptDir, cacheRoot)).toBe(appRoot);
        const other = path.join(root, "typescript-next");
        mkdirSync(other);
        expect(resolveAppRoot(rgAppRoot, other, cacheRoot)).not.toBe(appRoot);
    });

    it("is the rg app root without TypeScript, without rg and with an unwritable cache", () => {
        expect(resolveAppRoot(rgAppRoot, null, cacheRoot)).toBe(rgAppRoot);
        expect(resolveAppRoot("", typescriptDir, cacheRoot)).toBe("");
        const file = path.join(root, "not-a-directory");
        writeFileSync(file, "");
        expect(resolveAppRoot(rgAppRoot, typescriptDir, file)).toBe(rgAppRoot);
        expect(existsSync(cacheRoot)).toBe(false);
    });

    it("a stale lock of another diode costs a short wait and the rg app root, not the default 30 s", () => {
        // The key is the two paths: the directory's name comes from a build in a scratch cache.
        const scratch = resolveAppRoot(rgAppRoot, typescriptDir, path.join(root, "scratch"));
        mkdirSync(path.join(cacheRoot, "app-root", `${path.basename(scratch)}.lock`), { recursive: true });
        const started = Date.now();
        expect(resolveAppRoot(rgAppRoot, typescriptDir, cacheRoot)).toBe(rgAppRoot);
        expect(Date.now() - started).toBeLessThan(4_000);
    });
});

describe("loadAppRoot", () => {
    it("links the project's TypeScript in dev, once per process", () => {
        const appRoot = loadAppRoot();
        const { version } = createRequire(import.meta.url)("typescript/package.json") as { version: string };
        const linked = JSON.parse(
            readFileSync(path.join(appRoot, TYPESCRIPT_APP_ROOT_DIR, "package.json"), "utf8"),
        ) as { version: string };
        expect(linked.version).toBe(version);
        expect(loadAppRoot()).toBe(appRoot);
    });
});
