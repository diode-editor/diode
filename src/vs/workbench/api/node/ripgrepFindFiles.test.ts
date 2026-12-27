import * as fs from "node:fs";
import * as path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
    type IFakeRipgrep,
    type IFakeRipgrepOptions,
    isProcessAlive,
    writeFakeRipgrep,
} from "../../../../TestUtils/fakeRipgrep.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../../TestUtils/TempWorkspace.ts";
import { waitUntil } from "../../../../TestUtils/timing.ts";
import {
    CancellationTokenNone,
    CancellationTokenSource,
    type ICancellationToken,
} from "../../../base/common/cancellation.ts";
import { DisposableStore, toDisposable } from "../../../base/common/lifecycle.ts";
import { type IFindFilesRequest, walkForFiles } from "../common/findFiles.ts";

import { createNodeExtHostDisk, createNodeFindFilesScanner } from "./extHostDisk.ts";

let ws: ITempWorkspace;
const warn = vi.fn<(message: string) => void>();

beforeEach(() => {
    ws = createTempWorkspace({ prefix: "diode-rg-find-" });
    warn.mockClear();
});

afterEach(() => {
    ws.dispose();
});

function request(include: string, overrides: Partial<IFindFilesRequest> = {}): IFindFilesRequest {
    return { base: ws.dir, include, excludes: [], followSymlinks: true, ...overrides };
}

async function find(include: string, overrides: Partial<IFindFilesRequest> = {}): Promise<string[]> {
    const found = await createNodeExtHostDisk({ logger: { warn } }).findFiles(
        request(include, overrides),
        CancellationTokenNone,
    );
    return found.toSorted();
}

describe("findFiles over the real rg", () => {
    it("[api:workspace.findFiles] finds a file past 6000 directories", async () => {
        for (let i = 0; i < 6000; i++) fs.mkdirSync(ws.path(`dirs/d${String(i)}`), { recursive: true });
        ws.writeFile("dirs/d5999/deep/x/target.txt", "");

        await expect(find("**/target.txt")).resolves.toEqual(["dirs/d5999/deep/x/target.txt"]);
        expect(warn).not.toHaveBeenCalled();
    });

    it("[api:workspace.findFiles] selects the same files as our own glob dialect", async () => {
        const files = ["tsconfig.json", "jsconfig.json", "a1.txt", ".hidden/a2.txt", "src/a.js", "src/lib/b.ts"];
        for (const file of [...files, "node_modules/dep/b.ts", "src/node_modules/c.ts"]) ws.writeFile(file, "");
        const cases: [include: string, exclude: string][] = [
            ["[tj]sconfig.json", ""],
            ["**/a[0-9].txt", ""],
            ["**/*.{js,ts}", "**/node_modules"],
            ["**/*.ts", "**/node_modules/**"],
            ["{**/a1.txt,src/*.js}", ""],
            ["**/*", "{**/node_modules,src/lib/**}"],
            ["src/**", "*.js"],
            ["src", ""],
            ["*", ""],
            ["*/*.js", ""],
            ["", ""],
        ];
        for (const [include, exclude] of cases) {
            const own = await walkForFiles(
                createNodeFindFilesScanner(),
                request(include, { excludes: [exclude] }),
                CancellationTokenNone,
            );
            await expect(find(include, { excludes: [exclude] }), include).resolves.toEqual(own.toSorted());
        }
        expect(warn).not.toHaveBeenCalled();
    });

    it("[api:workspace.findFiles] `.gitignore` does not hide a file", async () => {
        ws.writeFile(".gitignore", "build/\n");
        ws.writeFile("build/pom.xml", "");
        await expect(find("**/pom.xml")).resolves.toEqual(["build/pom.xml"]);
    });

    it.skipIf(process.platform === "win32")("symlinks are followed only when asked; a loop ends", async () => {
        ws.writeFile("real/pom.xml", "");
        fs.symlinkSync(ws.path("real"), ws.path("link"));
        fs.symlinkSync(ws.dir, ws.path("real/loop"));

        await expect(find("**/pom.xml")).resolves.toEqual(["link/pom.xml", "real/pom.xml"]);
        await expect(find("**/pom.xml", { followSymlinks: false })).resolves.toEqual(["real/pom.xml"]);
        expect(warn).not.toHaveBeenCalled();
    });

    it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
        "[api:workspace.findFiles] an unreadable directory is skipped, the rest is found",
        async () => {
            ws.writeFile("closed/pom.xml", "");
            ws.writeFile("open/pom.xml", "");
            fs.chmodSync(ws.path("closed"), 0o000);
            try {
                await expect(find("**/pom.xml")).resolves.toEqual(["open/pom.xml"]);
                expect(warn).not.toHaveBeenCalled();
            } finally {
                fs.chmodSync(ws.path("closed"), 0o755);
            }
        },
    );

    it("a glob rg rejects is searched by our own walk, with the reason in the log", async () => {
        ws.writeFile("sub/we[ird.txt", "");
        await expect(find("**/we[ird.txt")).resolves.toEqual(["sub/we[ird.txt"]);
        expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("error parsing glob"));
    });

    it("a missing base or a file as the base has no files, and nothing is logged", async () => {
        ws.writeFile("file.txt", "");
        await expect(find("**/*", { base: ws.path("gone") })).resolves.toEqual([]);
        await expect(find("**/*", { base: ws.path("file.txt") })).resolves.toEqual([]);
        expect(warn).not.toHaveBeenCalled();
    });
});

describe.skipIf(process.platform === "win32")("findFiles against a fake rg", () => {
    let fake: IFakeRipgrep;
    const searches = new DisposableStore();

    afterEach(() => {
        searches.clear();
        fake.dispose();
    });

    function start(options: IFakeRipgrepOptions, overrides: Partial<IFindFilesRequest> = {}, include = "**/*") {
        fake = writeFakeRipgrep(options);
        const source = new CancellationTokenSource();
        const disk = createNodeExtHostDisk({ logger: { warn }, searches, ripgrepPath: () => fake.path });
        return { source, run: (token = source.token) => disk.findFiles(request(include, overrides), token) };
    }

    async function waitForDeath(): Promise<void> {
        await waitUntil("rg death", () => !isProcessAlive(fake.onlyPid()));
    }

    it("maxResults: exactly that many files, and the hanging rg is killed", async () => {
        const { run } = start({ stdoutLines: ["a", "b", "c"], hang: true }, { maxResults: 2 });
        await expect(run()).resolves.toEqual(["a", "b"]);
        await waitForDeath();
    });

    it("cancellation mid-search answers at once and kills rg", async () => {
        const { source, run } = start({ hang: true });
        const pending = run();
        await waitUntil("rg start", () => fake.pids().length === 1);
        source.cancel();
        await expect(pending).resolves.toEqual([]);
        await waitForDeath();
    });

    it("a finished search leaves no listener on the token: one token serves many searches", async () => {
        const { source, run } = start({ stdoutLines: ["a"] });
        let listeners = 0;
        const counting: ICancellationToken = {
            isCancellationRequested: false,
            onCancellationRequested: (listener) => {
                listeners++;
                const subscription = source.token.onCancellationRequested(listener);
                return toDisposable(() => {
                    listeners--;
                    subscription.dispose();
                });
            },
        };
        await expect(run(counting)).resolves.toEqual(["a"]);
        expect(listeners).toBe(0);
    });

    it("disposing the searches (the host exits) kills a running rg", async () => {
        const { run } = start({ hang: true });
        void run();
        await waitUntil("rg start", () => fake.pids().length === 1);
        searches.clear();
        await waitForDeath();
    });

    it("lines that arrive after the exit of rg are in the answer", async () => {
        // rg itself exits at once, while a child that inherited its stdout prints a line later.
        const script = ws.writeFile("rg", "#!/bin/sh\necho a.ts\n(sleep 0.3; echo late.ts) &\nexit 0\n");
        fs.chmodSync(script, 0o755);
        const disk = createNodeExtHostDisk({ logger: { warn }, ripgrepPath: () => script });
        await expect(disk.findFiles(request("**/*"), CancellationTokenNone)).resolves.toEqual(["a.ts", "late.ts"]);
    });

    it("the depth is limited only for a pattern without `**`", async () => {
        await start({}, {}, "*/pom.xml").run();
        expect(fake.lastArgs().join(" ")).toContain("--max-depth 2");
        fake.dispose();
        await start({}).run();
        expect(fake.lastArgs()).not.toContain("--max-depth");
    });

    it("rg that breaks (a foreign exit code) → a warning and our own walk", async () => {
        ws.writeFile("sub/pom.xml", "");
        await expect(start({ stdoutLines: ["partial"], code: 127 }).run()).resolves.toEqual(["sub/pom.xml"]);
        expect(warn).toHaveBeenCalledExactlyOnceWith(
            `findFiles: ripgrep failed in ${ws.dir}, walking the folder: Error: rg ended with 127`,
        );
    });

    it("rg killed from outside → a warning and our own walk", async () => {
        ws.writeFile("pom.xml", "");
        const pending = start({ hang: true }).run();
        await waitUntil("rg start", () => fake.pids().length === 1);
        process.kill(fake.onlyPid(), "SIGKILL");
        await expect(pending).resolves.toEqual(["pom.xml"]);
        expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("rg ended with SIGKILL"));
    });
});

describe("findFiles without rg", () => {
    it("rg is not started for a cancelled token or a zero limit", async () => {
        // The path is asked for right before the spawn; a pid file would miss an rg killed before its first line.
        const ripgrepPath = vi.fn(() => "rg");
        const disk = createNodeExtHostDisk({ logger: { warn }, ripgrepPath });
        const source = new CancellationTokenSource();
        source.cancel();
        await expect(disk.findFiles(request("**/*"), source.token)).resolves.toEqual([]);
        await expect(disk.findFiles(request("**/*", { maxResults: 0 }), CancellationTokenNone)).resolves.toEqual([]);
        expect(ripgrepPath).not.toHaveBeenCalled();
    });

    it.each([
        ["the binary is missing", () => path.join(ws.dir, "no-such-rg")],
        [
            "the binary cannot be unpacked",
            () => {
                throw new Error("no rg.bundle");
            },
        ],
    ])("%s → a warning and our own walk", async (_name, ripgrepPath) => {
        ws.writeFile("sub/pom.xml", "");
        const disk = createNodeExtHostDisk({ logger: { warn }, ripgrepPath });
        await expect(disk.findFiles(request("**/pom.xml"), CancellationTokenNone)).resolves.toEqual(["sub/pom.xml"]);
        expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/ENOENT|no rg\.bundle/u));
    });
});
