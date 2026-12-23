import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { isProcessAlive } from "../../../../../TestUtils/fakeRipgrep.ts";
import type { IFileMatch, ITextSearchQuery } from "../common/textSearch.ts";

import { TextSearchService } from "./textSearchService.ts";

// A fake `rg` prints canned output, so an exact limit, cancellation mid-chunk and exit
// code 2 reproduce deterministically.

const QUERY: ITextSearchQuery = {
    pattern: "foo",
    isRegExp: false,
    isCaseSensitive: false,
    isWholeWord: false,
    includes: [],
    excludes: [],
    useIgnoreFiles: { local: true, parent: false, global: false },
};

function matchLine(file: string): string {
    return JSON.stringify({
        type: "match",
        data: {
            path: { text: file },
            lines: { text: "foo\n" },
            line_number: 1,
            absolute_offset: 0,
            submatches: [{ match: { text: "foo" }, start: 0, end: 3 }],
        },
    });
}

describe.skipIf(process.platform === "win32")("TextSearchService: against a fake rg", () => {
    let dir: string;
    let service: TextSearchService | null = null;

    beforeEach(() => {
        dir = mkdtempSync(path.join(tmpdir(), "diode-fake-rg-"));
    });
    afterEach(() => {
        service?.dispose();
        service = null;
        rmSync(dir, { recursive: true, force: true });
    });

    function fakeRg(options: { stdoutLines?: string[]; stderr?: string; code?: number; hang?: boolean }): string {
        const out = path.join(dir, "stdout.txt");
        writeFileSync(out, (options.stdoutLines ?? []).map((line) => `${line}\n`).join(""));
        const err = path.join(dir, "stderr.txt");
        writeFileSync(err, options.stderr ?? "");
        const script = path.join(dir, "rg");
        writeFileSync(
            script,
            `#!/bin/sh\ncat '${out}'\ncat '${err}' >&2\n${options.hang === true ? "exec sleep 30\n" : ""}exit ${String(options.code ?? 0)}\n`,
        );
        chmodSync(script, 0o755);
        return script;
    }

    async function run(rg: string, onResult: (match: IFileMatch) => void = () => undefined) {
        service = new TextSearchService(rg);
        return service.search([{ ...QUERY, folder: dir }], onResult).complete;
    }

    it("exactly the match limit: limitHit, and no more than the limit", async () => {
        const lines = Array.from({ length: 10_001 }, (_, i) => matchLine(path.join(dir, `f${String(i)}.ts`)));

        const atLimit = await run(fakeRg({ stdoutLines: lines.slice(0, 10_000) }));
        expect(atLimit.limitHit).toBe(true);
        expect(atLimit.matchCount).toBe(10_000);

        // The extra line in the same chunk comes after cancellation and is not counted.
        const overLimit = await run(fakeRg({ stdoutLines: lines }));
        expect(overLimit.matchCount).toBe(10_000);
        expect(overLimit.fileCount).toBe(10_000);
    });

    it("cancel from the callback: lines of the same chunk after it are not delivered", async () => {
        const results: IFileMatch[] = [];
        service = new TextSearchService(
            fakeRg({ stdoutLines: [matchLine(path.join(dir, "a.ts")), matchLine(path.join(dir, "b.ts"))] }),
        );
        const handle = service.search([{ ...QUERY, folder: dir }], (match) => {
            results.push(match);
            handle.cancel();
        });

        const complete = await handle.complete;

        expect(results.map((m) => path.basename(m.absolutePath))).toEqual(["a.ts"]);
        expect(complete.error).toBeUndefined();
    });

    it("code 2 is an rg error from stderr (truncated); code 1 `no matches` and code 0 have no error", async () => {
        expect((await run(fakeRg({ stderr: "regex parse error\n", code: 2 }))).error).toBe("regex parse error");
        expect((await run(fakeRg({ stderr: "noise\n", code: 1 }))).error).toBeUndefined();
        expect((await run(fakeRg({ stdoutLines: [matchLine(path.join(dir, "a.ts"))] }))).error).toBeUndefined();
    });

    it("a cancelled search with code 2 does not count as an error", async () => {
        service = new TextSearchService(fakeRg({ stderr: "killed\n", code: 2 }));
        const handle = service.search([{ ...QUERY, folder: dir }], () => undefined);
        handle.cancel();

        expect((await handle.complete).error).toBeUndefined();
    });

    it("dispose kills a hanging rg: the search completes instead of waiting for it forever", async () => {
        service = new TextSearchService(fakeRg({ hang: true }));
        const handle = service.search([{ ...QUERY, folder: dir }], () => undefined);

        service.dispose();
        service = null;

        await expect(handle.complete).resolves.toMatchObject({ matchCount: 0 });
    });

    describe("several folders", () => {
        const folders = (...names: string[]) =>
            names.map((name) => {
                const folder = path.join(dir, name);
                mkdirSync(folder);
                return { ...QUERY, folder };
            });

        /** Every folder's rg prints `<folder>/out` and, with `hang`, stays. */
        function perFolderRg(options: { hang?: boolean } = {}): string {
            const script = path.join(dir, "rg");
            const tail = options.hang === true ? "exec sleep 30\n" : "";
            writeFileSync(script, `#!/bin/sh\necho $$ > pid\ncat out 2>/dev/null\n${tail}exit 0\n`);
            chmodSync(script, 0o755);
            return script;
        }

        const write = (folder: string, count: number): void => {
            const lines = Array.from({ length: count }, (_, i) => matchLine(path.join(folder, `f${String(i)}.ts`)));
            writeFileSync(path.join(folder, "out"), lines.map((line) => `${line}\n`).join(""));
        };

        async function pidOf(folder: string): Promise<number> {
            const file = path.join(folder, "pid");
            await vi.waitFor(() => {
                expect(existsSync(file) && readFileSync(file, "utf8")).toMatch(/\d+\n/u);
            });
            return Number(readFileSync(file, "utf8"));
        }

        async function expectDead(...pids: number[]): Promise<void> {
            await vi.waitFor(() => {
                expect(pids.filter(isProcessAlive)).toEqual([]);
            });
        }

        it("all are searched, the totals are common", async () => {
            const queries = folders("a", "b");
            write(queries[0].folder, 2);
            write(queries[1].folder, 3);
            const seen: string[] = [];
            service = new TextSearchService(perFolderRg());
            const complete = await service.search(queries, (m) =>
                seen.push(path.basename(path.dirname(m.absolutePath))),
            ).complete;
            expect(seen.sort()).toEqual(["a", "a", "b", "b", "b"]);
            expect(complete).toEqual({ matchCount: 5, fileCount: 5, limitHit: false, error: undefined });
        });

        it("the limit is common, and reaching it stops every process", async () => {
            const queries = folders("a", "b", "c");
            write(queries[0].folder, 6000);
            write(queries[1].folder, 6000);
            service = new TextSearchService(perFolderRg({ hang: true }));
            const handle = service.search(queries, () => undefined);
            const pids = await Promise.all(queries.map(({ folder }) => pidOf(folder)));

            const complete = await handle.complete;
            expect(complete).toMatchObject({ matchCount: 10_000, limitHit: true });
            await expectDead(...pids);
        });

        it("cancel stops every process", async () => {
            const queries = folders("a", "b");
            service = new TextSearchService(perFolderRg({ hang: true }));
            const handle = service.search(queries, () => undefined);
            const pids = await Promise.all(queries.map(({ folder }) => pidOf(folder)));
            expect(pids.every(isProcessAlive)).toBe(true);

            handle.cancel();
            await expect(handle.complete).resolves.toMatchObject({ matchCount: 0, limitHit: false });
            await expectDead(...pids);
        });

        it.each<[string, (folder: string) => void]>([
            ["is missing", () => undefined],
            [
                "is a file",
                (folder) => {
                    writeFileSync(folder, "");
                },
            ],
        ])("a folder that %s does not stop the others", async (_title, prepare) => {
            const [good] = folders("good");
            write(good.folder, 1);
            const bad = { ...QUERY, folder: path.join(dir, "bad") };
            prepare(bad.folder);
            service = new TextSearchService(perFolderRg());
            for (const queries of [
                [bad, good],
                [good, bad],
            ]) {
                const complete = await service.search(queries, () => undefined).complete;
                expect(complete.matchCount).toBe(1);
                expect(complete.error).toContain("spawn");
            }
        });

        it("no folders or an invalid regex: completes at once, rg is not started", async () => {
            service = new TextSearchService("/no/such/rg");
            const invalid = { ...QUERY, folder: dir, pattern: "(", isRegExp: true };
            await expect(service.search([invalid], () => undefined).complete).resolves.toEqual({
                matchCount: 0,
                fileCount: 0,
                limitHit: false,
            });
            await expect(service.search([], () => undefined).complete).resolves.toEqual({
                matchCount: 0,
                fileCount: 0,
                limitHit: false,
            });
        });
    });
});
