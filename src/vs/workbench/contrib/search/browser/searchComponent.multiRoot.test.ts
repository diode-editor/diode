import { Size } from "@tuidom/core/common/geometryPromitives";
import { TUIKeyboardEvent } from "@tuidom/core/dom/events/tuiKeyboardEvent";
import type { InputElement } from "@tuidom/elements/inputbox/inputElement";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TestApp } from "../../../../../TestUtils/TestApp.ts";
import { createTestConfigurationService } from "../../../../../TestUtils/testConfigurationService.ts";
import { Uri } from "../../../../base/common/uri.ts";
import type { IInMemoryFolderSettings } from "../../../../platform/configuration/common/inMemoryConfigurationService.ts";
import { ContextKeyService } from "../../../../platform/contextkey/common/contextKeyService.ts";
import { NULL_STATE_SERVICE } from "../../../../platform/state/common/nullStateService.ts";
import { StaticProductIconService } from "../../../../platform/theme/common/productIconService.ts";
import { WorkspaceContextService } from "../../../../platform/workspace/common/workspaceContextService.ts";
import type { ViewsService } from "../../../browser/parts/views/viewsService.ts";
import { NULL_JUMP_RECORDER } from "../../../services/history/browser/historyService.ts";
import type { IFileMatch, IFolderTextQuery, ITextSearchService } from "../../../services/search/common/textSearch.ts";

import { SearchComponent } from "./searchComponent.ts";

// The search is driven by hand: which folder answers first, and when, is up to the test.
class ManualSearch implements ITextSearchService {
    public readonly runs: {
        readonly queries: readonly IFolderTextQuery[];
        readonly emit: (match: IFileMatch) => void;
        readonly finish: () => void;
        cancelled: boolean;
    }[] = [];

    public search(queries: readonly IFolderTextQuery[], onResult: (match: IFileMatch) => void) {
        const { promise, resolve } = Promise.withResolvers<{
            matchCount: number;
            fileCount: number;
            limitHit: boolean;
        }>();
        const run = {
            queries,
            emit: onResult,
            finish: () => {
                resolve({ matchCount: 0, fileCount: 0, limitHit: false });
            },
            cancelled: false,
        };
        this.runs.push(run);
        return {
            complete: promise,
            cancel: () => {
                run.cancelled = true;
                run.finish();
            },
        };
    }

    public get last() {
        return this.runs[this.runs.length - 1];
    }
}

function match(absolutePath: string, ...lines: number[]): IFileMatch {
    return {
        absolutePath,
        matches: lines.map((lineNumber) => ({
            lineNumber,
            startColumn: 0,
            endColumn: 3,
            preview: { before: "", inside: "foo", after: "" },
        })),
    };
}

type FolderEntry = readonly [path: string, name: string];
const WEB: FolderEntry = ["/w/web", "web"];
const API: FolderEntry = ["/w/api", "backend"];

describe("SearchComponent: several workspace folders", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    function make(entries: readonly FolderEntry[], folderSettings: readonly IInMemoryFolderSettings[] = []) {
        const workspace = new WorkspaceContextService();
        const setFolders = (next: readonly FolderEntry[]): void => {
            workspace.setWorkspaceFile("/w/x.code-workspace", {
                folders: next.map(([path, name]) => ({ path, name })),
            });
        };
        setFolders(entries);
        const search = new ManualSearch();
        const opened: string[] = [];
        const contextKeys = new ContextKeyService();
        const component = new SearchComponent(
            search,
            workspace,
            {
                openUri: (uri) => opened.push(uri.fsPath),
                getActiveEditor: () => ({ goToPosition: () => undefined, revealRange: () => undefined }),
            },
            NULL_STATE_SERVICE,
            contextKeys,
            { registerContainer: () => undefined, registerView: () => undefined } as unknown as ViewsService,
            NULL_JUMP_RECORDER,
            createTestConfigurationService({}, folderSettings),
            new StaticProductIconService(false),
        );
        component.toggleQueryDetails(true, false);
        const app = TestApp.createWithContent(component.view, new Size(50, 24));

        const type = (field: 0 | 1 | 2, text: string): void => {
            const input = component.view.querySelectorAll("InputElement")[field] as InputElement;
            input.inputState.value = text;
            input.onChange?.(text);
            vi.advanceTimersByTime(200);
        };
        const lines = (): string[] => {
            vi.advanceTimersByTime(100); // the rebuild throttle
            app.render();
            return app.backend
                .screenToString()
                .split("\n")
                .slice(6) // the query, the two fields and their underlines
                .map((line) => line.trimEnd())
                .filter((line) => line !== "");
        };
        return {
            component,
            search,
            opened,
            contextKeys,
            setFolders,
            type,
            /** The count line. */
            count: () => lines()[0]?.trim() ?? "",
            /** The visible result rows, indented, without the tree chevrons. */
            rows: () =>
                lines()
                    .slice(1)
                    .map((line) => line.replace(/[^\x20-\x7e]/gu, " ").trimEnd()),
            cursor: () => component.results.getCursorElement()?.id,
        };
    }

    /** Row texts without the indent. */
    const trimmed = (rows: string[]): string[] => rows.map((row) => row.trim());

    it("one search over every folder, each with its own settings", () => {
        const t = make(
            [WEB, API],
            [
                { uri: Uri.file("/w/web"), settings: { "files.exclude": { gen: true } } },
                {
                    uri: Uri.file("/w/api"),
                    settings: { "search.exclude": { tmp: true }, "search.useIgnoreFiles": false },
                },
            ],
        );
        t.type(0, "foo");

        expect(t.search.runs).toHaveLength(1);
        const [web, api] = t.search.last.queries;
        expect([web.folder, api.folder]).toEqual(["/w/web", "/w/api"]);
        expect([web.pattern, api.pattern]).toEqual(["foo", "foo"]);
        expect([web.excludes.includes("gen"), web.excludes.includes("tmp")]).toEqual([true, false]);
        expect([api.excludes.includes("gen"), api.excludes.includes("tmp")]).toEqual([false, true]);
        expect([web.useIgnoreFiles.local, api.useIgnoreFiles.local]).toEqual([true, false]);
    });

    it("equal files of two folders: each under its folder, in workspace order, with match counts", () => {
        const t = make([WEB, API]);
        t.type(0, "foo");
        // The second folder answers first.
        t.search.last.emit(match("/w/api/README.md", 1, 2));
        t.search.last.emit(match("/w/web/README.md", 7));

        const rows = t.rows();
        expect(trimmed(rows)).toEqual([
            "web  1",
            "README.md  1",
            "7  foo",
            "backend  2",
            "README.md  2",
            "1  foo",
            "2  foo",
        ]);
        const indent = (row: string): number => row.length - row.trimStart().length;
        expect(indent(rows[1])).toBeGreaterThan(indent(rows[0]));
        expect(indent(rows[3])).toBe(indent(rows[0]));
        expect(t.count()).toBe("3 results in 2 files");
    });

    it("matches in one folder only: no folder row", () => {
        const t = make([WEB, API]);
        t.type(0, "foo");
        t.search.last.emit(match("/w/api/README.md", 1));
        expect(trimmed(t.rows())).toEqual(["README.md  1", "1  foo"]);
    });

    it("tree mode: the directories of a folder are under its row", () => {
        const t = make([WEB, API]);
        t.component.setViewMode("tree");
        t.type(0, "foo");
        t.search.last.emit(match("/w/web/src/a.ts", 1));
        t.search.last.emit(match("/w/api/src/a.ts", 2));
        expect(trimmed(t.rows())).toEqual([
            "web  1",
            "src",
            "a.ts  1",
            "1  foo",
            "backend  1",
            "src",
            "a.ts  1",
            "2  foo",
        ]);

        t.component.results.toggleCollapsed("dir:/w/web/src");
        expect(trimmed(t.rows())).toEqual(["web  1", "src", "backend  1", "src", "a.ts  1", "2  foo"]);
    });

    it("Enter on a folder row folds it", () => {
        const t = make([WEB, API]);
        t.type(0, "foo");
        t.search.last.emit(match("/w/web/a.ts", 1));
        t.search.last.emit(match("/w/api/b.ts", 2));
        t.rows();
        t.component.results.setCursorTo("root:/w/web");
        t.component.results.dispatchEvent(new TUIKeyboardEvent("keypress", { key: "Enter" }));
        expect(trimmed(t.rows())).toEqual(["web  1", "backend  1", "b.ts  1", "2  foo"]);
    });

    it("the second folder arrives midway: no row is lost, the cursor and the folds stay", () => {
        const t = make([WEB, API]);
        t.type(0, "foo");
        t.search.last.emit(match("/w/api/a.ts", 1));
        t.search.last.emit(match("/w/api/b.ts", 2));
        t.component.results.setCollapsed("file:/w/api/a.ts", true);
        t.component.results.setCursorTo("file:/w/api/b.ts");

        t.search.last.emit(match("/w/web/c.ts", 3));
        t.search.last.emit(match("/w/api/b.ts", 4));

        expect(trimmed(t.rows())).toEqual([
            "web  1",
            "c.ts  1",
            "3  foo",
            "backend  3",
            "a.ts  1",
            "b.ts  2",
            "2  foo",
            "4  foo",
        ]);
        expect(t.cursor()).toBe("file:/w/api/b.ts");

        // A folded folder row survives the next rebuild too.
        t.component.results.setCollapsed("root:/w/web", true);
        t.search.last.emit(match("/w/web/d.ts", 5));
        expect(trimmed(t.rows()).slice(0, 2)).toEqual(["web  2", "backend  3"]);
        expect(t.cursor()).toBe("file:/w/api/b.ts");
    });

    it("the end of the search shows the last rows without waiting for the throttle", async () => {
        const t = make([WEB, API]);
        t.type(0, "foo");
        t.search.last.emit(match("/w/web/a.ts", 1));
        t.search.last.emit(match("/w/api/b.ts", 2));
        expect(t.component.results.rowCount).toBe(2);
        t.search.last.finish();
        await Promise.resolve();
        await Promise.resolve();
        expect(t.component.results.rowCount).toBe(6);
    });

    it("a file of a nested folder belongs to the deepest one", () => {
        const t = make([
            ["/w", "all"],
            ["/w/web", "web"],
            ["/w/webapp", "webapp"],
        ]);
        t.type(0, "foo");
        expect(t.search.last.queries[0].excludes).toEqual(expect.arrayContaining(["web", "webapp"]));
        t.search.last.emit(match("/w/x.ts", 1));
        t.search.last.emit(match("/w/web/a.ts", 2));
        // The name only starts the same.
        t.search.last.emit(match("/w/webapp/a.ts", 3));
        expect(trimmed(t.rows())).toEqual([
            "all  1",
            "x.ts  1",
            "1  foo",
            "web  1",
            "a.ts  1",
            "2  foo",
            "webapp  1",
            "a.ts  1",
            "3  foo",
        ]);
    });

    it("Next/Previous Result walk the folders in display order", () => {
        const t = make([WEB, API]);
        t.type(0, "foo");
        t.search.last.emit(match("/w/api/a.ts", 1));
        t.search.last.emit(match("/w/web/a.ts", 1));
        t.rows();
        t.component.results.setCursorTo("root:/w/web");

        t.component.focusNextResult();
        t.component.focusNextResult();
        t.component.focusNextResult();
        t.component.focusPreviousResult();
        expect(t.opened).toEqual(["/w/web/a.ts", "/w/api/a.ts", "/w/web/a.ts", "/w/api/a.ts"]);
    });

    describe("`./name` in the fields", () => {
        it("include: only that folder is searched", () => {
            const t = make([WEB, API]);
            t.type(1, "./backend/src");
            t.type(0, "foo");
            expect(t.search.last.queries).toMatchObject([{ folder: "/w/api", includes: ["src", "src/**"] }]);
        });

        it("exclude: comes after the settings of the folder", () => {
            const t = make([WEB, API], [{ uri: Uri.file("/w/api"), settings: { "files.exclude": { tmp: true } } }]);
            t.type(2, "./backend/gen, ./web");
            t.type(0, "foo");
            const [api, ...rest] = t.search.last.queries;
            expect(rest).toEqual([]);
            expect(api.folder).toBe("/w/api");
            expect(api.excludes).toContain("tmp");
            expect(api.excludes.slice(-2)).toEqual(["gen", "gen/**"]);
        });

        it("an unknown name: the count line says so and nothing is searched, until it is fixed", () => {
            const t = make([WEB, API]);
            t.type(0, "foo");
            t.search.last.emit(match("/w/web/a.ts", 1));
            t.type(1, "./nope");
            expect(t.search.runs).toHaveLength(1);
            expect(t.search.last.cancelled).toBe(true);
            expect(t.count()).toBe("Workspace folder does not exist: nope");
            expect(t.rows()).toEqual([]);

            // The folders of the search before it do not matter any more.
            t.setFolders([API]);
            expect(t.count()).toBe("Workspace folder does not exist: nope");
            t.setFolders([WEB, API]);

            t.type(1, "./web");
            expect(t.search.runs).toHaveLength(2);
            expect(t.count()).toBe("Searching…");
        });

        it("without a query there is no complaint", () => {
            const t = make([WEB, API]);
            t.type(1, "./nope");
            expect(t.count()).toBe("");
        });

        it("a lone `./` finds nothing", async () => {
            const t = make([WEB, API]);
            t.type(1, "./");
            t.type(0, "foo");
            expect(t.search.last.queries).toEqual([]);
            t.search.last.finish();
            await vi.advanceTimersByTimeAsync(0);
            expect(t.count()).toBe("No results");
        });
    });

    describe("the folders of the workspace change", () => {
        it("the results of a removed folder go, the rest stay, and one folder left loses its row", () => {
            const t = make([WEB, API]);
            t.type(0, "foo");
            t.search.last.emit(match("/w/web/a.ts", 1));
            t.search.last.emit(match("/w/api/b.ts", 2, 3));
            t.rows();

            t.setFolders([API]);
            expect(trimmed(t.rows())).toEqual(["b.ts  2", "2  foo", "3  foo"]);
            expect(t.count()).toBe("2 results in 1 file");
            // The search still runs for the folder that is left; late matches of the removed one are dropped.
            expect(t.search.last.cancelled).toBe(false);
            t.search.last.emit(match("/w/web/late.ts", 1));
            t.search.last.emit(match("/w/api/b.ts", 4));
            expect(trimmed(t.rows())).toEqual(["b.ts  3", "2  foo", "3  foo", "4  foo"]);
        });

        it("the last searched folder is removed: the search stops, the view is empty", async () => {
            const t = make([WEB]);
            t.type(0, "foo");
            t.search.last.emit(match("/w/web/a.ts", 1));
            vi.advanceTimersByTime(100);
            expect(t.contextKeys.get("hasSearchResult")).toBe(true);

            t.setFolders([API]);
            await vi.advanceTimersByTimeAsync(100);
            expect(t.search.last.cancelled).toBe(true);
            expect(t.rows()).toEqual([]);
            // Not "No results": the new folder has not been searched.
            expect(t.count()).toBe("");
            expect(t.contextKeys.get("hasSearchResult")).toBe(false);
        });

        it("the last searched folder is removed after the search: its answer goes too", async () => {
            const t = make([WEB]);
            t.type(0, "foo");
            t.search.last.finish();
            await vi.advanceTimersByTimeAsync(0);
            expect(t.count()).toBe("No results");
            t.setFolders([API]);
            expect(t.count()).toBe("");
        });

        it("a finished search stays finished: its answer is not turned back into a running one", async () => {
            const t = make([WEB, API]);
            t.type(0, "foo");
            t.search.last.emit(match("/w/web/a.ts", 1));
            t.search.last.finish();
            await vi.advanceTimersByTimeAsync(0);
            t.setFolders([API]);
            expect(t.count()).toBe("No results");
        });

        it("a running search of the folder that is left goes on", () => {
            const t = make([WEB, API]);
            t.type(0, "foo");
            t.search.last.emit(match("/w/web/a.ts", 1));
            t.setFolders([API]);
            expect(t.count()).toBe("Searching…");
        });

        it("the next search sees an added folder", () => {
            const t = make([WEB]);
            t.type(0, "foo");
            t.setFolders([WEB, API]);
            expect(t.search.runs).toHaveLength(1);
            t.type(0, "foob");
            expect(t.search.last.queries.map((query) => query.folder)).toEqual(["/w/web", "/w/api"]);
        });

        it("a new order and a new name show at once", () => {
            const t = make([WEB, API]);
            t.type(0, "foo");
            t.search.last.emit(match("/w/web/a.ts", 1));
            t.search.last.emit(match("/w/api/b.ts", 2));
            t.setFolders([["/w/api", "server"], WEB]);
            expect(trimmed(t.rows())).toEqual(["server  1", "b.ts  1", "2  foo", "web  1", "a.ts  1", "1  foo"]);
        });
    });
});
