import { afterEach, describe, expect, it, vi } from "vitest";

import { makeLogger } from "../../../../../TestUtils/configurationLayersFixture.ts";
import {
    createSnippetsServiceFixture,
    type ISnippetsServiceFixture,
    SNIPPETS_HOME,
} from "../../../../../TestUtils/snippetsServiceFixture.ts";
import { Uri } from "../../../../base/common/uri.ts";
import { type ILanguageService, NULL_LANGUAGE_SERVICE } from "../../../../editor/common/languages/iLanguageService.ts";
import type { IExtension } from "../../../../platform/extensions/common/iExtension.ts";

import { SnippetSource } from "./snippetsFile.ts";

const LANGUAGES: ILanguageService = {
    ...NULL_LANGUAGE_SERVICE,
    getRegisteredLanguageIds: () => ["plaintext", "typescript", "javascript", "markdown"],
};

function snippets(entries: Record<string, { prefix: string; scope?: string }>): string {
    return JSON.stringify(
        Object.fromEntries(Object.entries(entries).map(([name, s]) => [name, { ...s, body: `${s.prefix} body` }])),
    );
}

const TS_JSON = `${SNIPPETS_HOME}/typescript.json`;
const WS = "/ws";
const WS_SNIPPETS = `${WS}/.diode`;

describe("SnippetsService — user and workspace snippets", () => {
    let fixture: ISnippetsServiceFixture;

    afterEach(() => {
        fixture.dispose();
    });

    async function start(
        files: Record<string, string | null> = {},
        folders: readonly string[] = [],
    ): Promise<ISnippetsServiceFixture> {
        fixture = await createSnippetsServiceFixture(LANGUAGES, { files, folders });
        return fixture;
    }

    async function prefixes(languageId: string, path = "/p/file"): Promise<string[]> {
        return (await fixture.service.getSnippets(languageId, path)).map((snippet) => snippet.prefix);
    }

    it("creates the profile's snippets folder", async () => {
        const { files, service } = await start();
        await service.getSnippets("typescript", "/p/a.ts");
        expect(await files.exists(Uri.file(SNIPPETS_HOME))).toBe(true);
    });

    it("a user `<language>.json` serves exactly that language, as `User Snippet`", async () => {
        const { service } = await start({ [TS_JSON]: snippets({ Log: { prefix: "log", scope: "javascript" } }) });
        const [log] = await service.getSnippets("typescript", "/p/a.ts");
        expect(log).toMatchObject({
            prefix: "log",
            source: "User Snippet",
            snippetSource: SnippetSource.User,
            snippetIdentifier: "typescript.json/Log",
            // The file names the language; a `scope` in it means nothing.
            scopes: ["typescript"],
        });
        expect(await prefixes("javascript")).toEqual([]);
        // Upstream `_filepathSelect`: no `a.b` → `a` chain for a language file.
        expect(await prefixes("typescript.special")).toEqual([]);
    });

    it("a user `.code-snippets` serves the languages of `scope`, every language without one, as `Global User Snippet`", async () => {
        await start({
            [`${SNIPPETS_HOME}/mine.code-snippets`]: snippets({
                Scoped: { prefix: "scoped", scope: "typescript,javascript" },
                Everywhere: { prefix: "everywhere" },
            }),
        });
        expect(await prefixes("typescript")).toEqual(["everywhere", "scoped"]);
        expect(await prefixes("javascript")).toEqual(["everywhere", "scoped"]);
        expect(await prefixes("markdown")).toEqual(["everywhere"]);
        const [everywhere] = await fixture.service.getSnippets("markdown", "/p/a.md");
        expect(everywhere).toMatchObject({ source: "Global User Snippet", snippetSource: SnippetSource.User });
    });

    it("a workspace folder's `.diode/*.code-snippets` are `Workspace Snippet`; its other files are not snippets", async () => {
        await start(
            {
                [`${WS_SNIPPETS}/x.code-snippets`]: snippets({ Ws: { prefix: "ws", scope: "typescript,javascript" } }),
                [`${WS_SNIPPETS}/typescript.json`]: snippets({ Json: { prefix: "json" } }),
                [`${WS_SNIPPETS}/settings.json`]: "{}",
            },
            [WS],
        );
        expect(await prefixes("typescript")).toEqual(["ws"]);
        expect(await prefixes("javascript")).toEqual(["ws"]);
        expect(await prefixes("markdown")).toEqual([]);
        const [ws] = await fixture.service.getSnippets("typescript", "/ws/a.ts");
        expect(ws).toMatchObject({
            source: "Workspace Snippet",
            snippetSource: SnippetSource.Workspace,
            snippetIdentifier: "x.code-snippets/Ws",
        });
    });

    it("user snippets come first, then workspace ones, then those of extensions", async () => {
        const { service } = await start(
            {
                [TS_JSON]: snippets({ B: { prefix: "user" } }),
                [`${WS_SNIPPETS}/x.code-snippets`]: snippets({ A: { prefix: "workspace" } }),
            },
            [WS],
        );
        const extension: IExtension = {
            id: "a.ext",
            location: "ext/",
            isBuiltin: false,
            manifest: {
                name: "ext",
                displayName: "A",
                publisher: "a",
                version: "1.0.0",
                engines: { vscode: "*" },
                contributes: { snippets: [{ language: "typescript", path: "./s.json" }] },
            },
        };
        service.registerExtensionSnippets(
            [extension],
            () => Promise.resolve(snippets({ A: { prefix: "extension" } })),
            makeLogger(),
        );
        expect(await prefixes("typescript")).toEqual(["user", "workspace", "extension"]);
    });

    it("the window's own writes list the folder again: a new, a changed and a deleted file", async () => {
        const { files, write } = await start({}, [WS]);
        expect(await prefixes("typescript")).toEqual([]);

        await write(TS_JSON, snippets({ Log: { prefix: "log" } }));
        expect(await prefixes("typescript")).toEqual(["log"]);

        await write(TS_JSON, snippets({ Log: { prefix: "logged" } }));
        expect(await prefixes("typescript")).toEqual(["logged"]);

        await write(`${WS_SNIPPETS}/x.code-snippets`, snippets({ Ws: { prefix: "ws" } }));
        expect(await prefixes("typescript")).toEqual(["logged", "ws"]);

        await files.del(Uri.file(TS_JSON));
        expect(await prefixes("typescript")).toEqual(["ws"]);

        // The folder itself, deleted from the explorer.
        await files.del(Uri.file(WS_SNIPPETS), { recursive: true });
        expect(await prefixes("typescript")).toEqual([]);
    });

    it("a file renamed into the folder by the window is listed", async () => {
        const { files, write } = await start();
        await write("/elsewhere/typescript.json", snippets({ Log: { prefix: "log" } }));
        await files.move(Uri.file("/elsewhere/typescript.json"), Uri.file(TS_JSON));
        expect(await prefixes("typescript")).toEqual(["log"]);
    });

    it("a write outside the folders lists nothing again", async () => {
        const { service, write, writeOnDisk } = await start();
        await service.getSnippets("typescript", "/p/a.ts");
        await writeOnDisk(TS_JSON, snippets({ Log: { prefix: "log" } }));
        await write(`${SNIPPETS_HOME}-other/typescript.json`, "{}");
        expect(await prefixes("typescript")).toEqual([]);
    });

    it("a change on disk that the tree watcher reports lists the folder again", async () => {
        const { writeOnDisk, deleteOnDisk, changeOnDisk, watchedRoots } = await start();
        await vi.waitFor(() => {
            expect(watchedRoots().sort()).toEqual(["/user", SNIPPETS_HOME]);
        });

        await writeOnDisk(TS_JSON, snippets({ Log: { prefix: "log" } }));
        expect(await prefixes("typescript")).toEqual([]);
        changeOnDisk(SNIPPETS_HOME, [{ type: "created", path: TS_JSON }]);
        expect(await prefixes("typescript")).toEqual(["log"]);

        await deleteOnDisk(TS_JSON);
        changeOnDisk(SNIPPETS_HOME, [{ type: "deleted", path: TS_JSON }]);
        expect(await prefixes("typescript")).toEqual([]);
    });

    it("a missing `.diode` is awaited in its folder; once created, its children are watched", async () => {
        const { writeOnDisk, changeOnDisk, watchedRoots } = await start({ [WS]: null }, [WS]);
        await fixture.service.getSnippets("typescript", "/p/a.ts");
        await vi.waitFor(() => {
            expect(watchedRoots().sort()).toEqual(["/user", SNIPPETS_HOME, WS]);
        });

        // Another child of the folder is no reason to look.
        await writeOnDisk(`${WS_SNIPPETS}/x.code-snippets`, snippets({ Ws: { prefix: "ws" } }));
        changeOnDisk(WS, [{ type: "created", path: `${WS}/other` }]);
        expect(await prefixes("typescript")).toEqual([]);
        expect(watchedRoots().sort()).toEqual(["/user", SNIPPETS_HOME, WS]);

        // The folder among other changes of one batch.
        changeOnDisk(WS, [
            { type: "created", path: `${WS}/another` },
            { type: "created", path: WS_SNIPPETS },
        ]);
        expect(await prefixes("typescript")).toEqual(["ws"]);
        await vi.waitFor(() => {
            expect(watchedRoots().sort()).toEqual(["/user", SNIPPETS_HOME, WS, WS_SNIPPETS]);
        });
        // A missing folder is no error.
        expect(fixture.logger.error).not.toHaveBeenCalled();
    });

    it("a folder deleted and created again on disk is watched again", async () => {
        const { writeOnDisk, deleteOnDisk, changeOnDisk, watchedRoots } = await start(
            { [`${WS_SNIPPETS}/x.code-snippets`]: snippets({ X: { prefix: "x" } }) },
            [WS],
        );
        expect(await prefixes("typescript")).toEqual(["x"]);

        await deleteOnDisk(WS_SNIPPETS);
        changeOnDisk(WS, [{ type: "deleted", path: WS_SNIPPETS }]);
        expect(await prefixes("typescript")).toEqual([]);
        await vi.waitFor(() => {
            expect(watchedRoots()).not.toContain(WS_SNIPPETS);
        });

        await writeOnDisk(`${WS_SNIPPETS}/y.code-snippets`, snippets({ Y: { prefix: "y" } }));
        changeOnDisk(WS, [{ type: "created", path: WS_SNIPPETS }]);
        expect(await prefixes("typescript")).toEqual(["y"]);
        await vi.waitFor(() => {
            expect(watchedRoots()).toContain(WS_SNIPPETS);
        });
        await writeOnDisk(`${WS_SNIPPETS}/z.code-snippets`, snippets({ Z: { prefix: "z" } }));
        changeOnDisk(WS_SNIPPETS, [{ type: "created", path: `${WS_SNIPPETS}/z.code-snippets` }]);
        expect(await prefixes("typescript")).toEqual(["y", "z"]);
    });

    it("a change of the workspace folders drops the old folder's snippets and lists the new one's", async () => {
        const { setFolders, watchedRoots } = await start(
            {
                [`/a/.diode/a.code-snippets`]: snippets({ A: { prefix: "a" } }),
                [`/b/.diode/b.code-snippets`]: snippets({ B: { prefix: "b" } }),
            },
            ["/a"],
        );
        expect(await prefixes("typescript")).toEqual(["a"]);
        setFolders(["/b"]);
        expect(await prefixes("typescript")).toEqual(["b"]);
        await vi.waitFor(() => {
            expect(watchedRoots().sort()).toEqual(["/b", "/b/.diode", "/user", SNIPPETS_HOME]);
        });
        setFolders([]);
        expect(await prefixes("typescript")).toEqual([]);
        expect(watchedRoots().sort()).toEqual(["/user", SNIPPETS_HOME]);
    });

    it("a listing overtaken by a later one is dropped", async () => {
        const { files, write } = await start();
        await fixture.service.getSnippets("typescript", "/p/a.ts");
        const resolve = files.resolve.bind(files);
        let releaseFirst: () => void = () => undefined;
        const firstHeld = new Promise<void>((release) => {
            releaseFirst = release;
        });
        let calls = 0;
        vi.spyOn(files, "resolve").mockImplementation(async (uri) => {
            const stat = await resolve(uri);
            // The first listing (before the file) answers last.
            if (++calls === 1) await firstHeld;
            return stat;
        });
        await files.createFolder(Uri.file(`${SNIPPETS_HOME}/empty`));
        await write(TS_JSON, snippets({ Log: { prefix: "log" } }));
        await vi.waitFor(() => {
            expect(calls).toBeGreaterThanOrEqual(2);
        });
        releaseFirst();
        expect(await prefixes("typescript")).toEqual(["log"]);
    });

    it("logs to its own `Snippets` channel", async () => {
        await start();
        expect(fixture.createLogger).toHaveBeenCalledWith("snippets", { label: "Snippets" });
    });

    it("a broken file is logged; the other files still serve", async () => {
        const { logger } = await start({
            [TS_JSON]: '{ "Broken": { "prefix": "broken", "body": "x" ',
            [`${SNIPPETS_HOME}/javascript.json`]: snippets({ Fine: { prefix: "fine" } }),
        });
        expect(await prefixes("javascript")).toEqual(["fine"]);
        await prefixes("typescript");
        expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining(`JSON parse error in ${TS_JSON}`));
    });

    it("a folder that cannot be listed is logged and has no files", async () => {
        const { files, logger, write } = await start({ [WS_SNIPPETS]: null }, [WS]);
        await fixture.service.getSnippets("typescript", "/p/a.ts");
        vi.spyOn(files, "resolve").mockRejectedValue(new Error("EACCES"));
        await write(`${WS_SNIPPETS}/x.code-snippets`, snippets({ Ws: { prefix: "ws" } }));
        expect(await prefixes("typescript")).toEqual([]);
        expect(logger.error).toHaveBeenCalledWith(`Failed snippets from folder '${WS_SNIPPETS}'`, expect.any(Error));
    });

    it("a snippets folder that cannot be created is logged; the snippets still work", async () => {
        // A file where the folder should be: the folder is never there.
        const { logger } = await start({ [SNIPPETS_HOME]: "not a folder" });
        expect(await prefixes("typescript")).toEqual([]);
        expect(logger.error).toHaveBeenCalledWith(
            `Failed to create the snippets folder '${SNIPPETS_HOME}'`,
            expect.any(Error),
        );
    });

    it("the user and workspace files are those Configure Snippets lists; extension files are not", async () => {
        const { service } = await start(
            { [TS_JSON]: "{}", [`${WS_SNIPPETS}/x.code-snippets`]: "{}", [`${WS_SNIPPETS}/y.txt`]: "" },
            [WS],
        );
        service.registerExtensionSnippets(
            [
                {
                    id: "a.ext",
                    location: "ext/",
                    isBuiltin: false,
                    manifest: {
                        name: "ext",
                        publisher: "a",
                        version: "1.0.0",
                        engines: { vscode: "*" },
                        contributes: { snippets: [{ path: "./s.code-snippets" }] },
                    },
                },
            ],
            () => Promise.resolve("{}"),
            makeLogger(),
        );
        const files = await service.getUserSnippetFiles();
        expect(files.map((file) => [file.location, file.snippetSource]).sort()).toEqual([
            [TS_JSON, SnippetSource.User],
            [`${WS_SNIPPETS}/x.code-snippets`, SnippetSource.Workspace],
        ]);
    });

    it("disposed at once, it never watches and lists nothing", async () => {
        const { service, watchedRoots } = await start({ [TS_JSON]: snippets({ Log: { prefix: "log" } }) }, [WS]);
        service.dispose();
        expect(await service.getUserSnippetFiles()).toEqual([]);
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(watchedRoots()).toEqual([]);
    });

    it("disposed during a listing, it keeps none of its files", async () => {
        const { service, write } = await start();
        await service.getSnippets("typescript", "/p/a.ts");
        await write(TS_JSON, snippets({ Log: { prefix: "log" } }));
        service.dispose();
        expect(await service.getUserSnippetFiles()).toEqual([]);
    });

    it("disposed, it watches nothing and keeps no files", async () => {
        const { service, watchedRoots, write } = await start({}, [WS]);
        await vi.waitFor(() => {
            expect(watchedRoots()).toHaveLength(3);
        });
        service.dispose();
        expect(watchedRoots()).toEqual([]);
        // A write after the dispose lists nothing.
        await write(TS_JSON, snippets({ Log: { prefix: "log" } }));
        expect(await service.getUserSnippetFiles()).toEqual([]);
    });
});
