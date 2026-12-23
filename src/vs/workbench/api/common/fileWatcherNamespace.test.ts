import { describe, expect, it } from "vitest";
import type * as vscode from "vscode";

import { Uri } from "../../../base/common/uri.ts";

import {
    type IWatcherTransport,
    providerWatchTarget,
    resolveGlobPattern,
    SubprocessFileSystemWatchers,
} from "./fileWatcherNamespace.ts";
import { RelativePattern } from "./vscodeTypes.ts";
import type { IWireWatcherCreate } from "./wireTypes.ts";

function makeTransport(): IWatcherTransport & { created: IWireWatcherCreate[]; disposed: number[] } {
    const created: IWireWatcherCreate[] = [];
    const disposed: number[] = [];
    return {
        created,
        disposed,
        create: (request) => created.push(request),
        dispose: (id) => disposed.push(id),
    };
}

const ALL_EVENTS = { ignoreCreateEvents: false, ignoreChangeEvents: false, ignoreDeleteEvents: false };

describe("providerWatchTarget", () => {
    const base = Uri.from({ scheme: "memfs", path: "/a" });
    const provider = {} as vscode.FileSystemProvider;
    // Answers for any scheme, `file` included: only the pattern's shape decides.
    const anyScheme = () => provider;

    it("a RelativePattern on a non-file Uri with a provider yields the provider, the Uri and the pattern", () => {
        const schemes: string[] = [];
        const target = providerWatchTarget(new RelativePattern(base, "*.txt"), (scheme) => {
            schemes.push(scheme);
            return provider;
        });
        expect(target).toEqual({ provider, base, pattern: "*.txt" });
        expect(schemes).toEqual(["memfs"]);
    });

    it("a scheme without a provider is not a provider target", () => {
        expect(providerWatchTarget(new RelativePattern(base, "*"), () => undefined)).toBeNull();
    });

    it("a string, null, a file base, a non-Uri base and a non-string pattern are not provider targets", () => {
        expect(providerWatchTarget("**", anyScheme)).toBeNull();
        expect(providerWatchTarget(null, anyScheme)).toBeNull();
        expect(providerWatchTarget(undefined, anyScheme)).toBeNull();
        expect(providerWatchTarget(new RelativePattern(Uri.file("/a"), "*"), anyScheme)).toBeNull();
        expect(providerWatchTarget({ baseUri: { scheme: "memfs", path: "/a" }, pattern: "*" }, anyScheme)).toBeNull();
        expect(providerWatchTarget({ baseUri: base, pattern: 1 }, anyScheme)).toBeNull();
    });
});

describe("resolveGlobPattern", () => {
    it("RelativePattern yields its own base", () => {
        const resolved = resolveGlobPattern(new RelativePattern(Uri.file("/repo/.git"), "*") as unknown as never);
        expect(resolved).toEqual({ base: "/repo/.git", pattern: "*" });
    });

    it("RelativePattern based on a workspace folder takes its uri", () => {
        const folder = { uri: Uri.file("/repo"), name: "repo", index: 0 };
        const resolved = resolveGlobPattern(new RelativePattern(folder as never, "**") as unknown as never);
        expect(resolved).toEqual({ base: "/repo", pattern: "**" });
    });

    it("foreign RelativePattern (duck-typed object) is accepted too", () => {
        const duck = { baseUri: { fsPath: "/other" }, pattern: "*.js" };
        expect(resolveGlobPattern(duck as unknown as never)).toEqual({ base: "/other", pattern: "*.js" });
    });

    it("legacy string base is the fallback", () => {
        const duck = { base: "/legacy", pattern: "*.js" };
        expect(resolveGlobPattern(duck as unknown as never)).toEqual({ base: "/legacy", pattern: "*.js" });
    });

    it("a RelativePattern on a Uri of another scheme is no place on disk", () => {
        const pattern = new RelativePattern(Uri.parse("vscode://schemas-associations/"), "*");
        expect(resolveGlobPattern(pattern as unknown as never)).toBeNull();
    });

    it("garbage does not resolve", () => {
        expect(resolveGlobPattern({ pattern: 1 } as unknown as never)).toBeNull();
        expect(resolveGlobPattern({ pattern: "*" } as unknown as never)).toBeNull();
        expect(resolveGlobPattern(null as unknown as never)).toBeNull();
        expect(resolveGlobPattern(42 as unknown as never)).toBeNull();
        expect(resolveGlobPattern("**")).toBeNull();
        expect(resolveGlobPattern({ baseUri: 42, pattern: "*" } as unknown as never)).toBeNull();
        expect(resolveGlobPattern({ baseUri: { fsPath: "" }, base: "", pattern: "*" } as unknown as never)).toBeNull();
    });
});

describe("SubprocessFileSystemWatchers", () => {
    it("creation is sent to the host with the ignore flags", () => {
        const transport = makeTransport();
        const watchers = new SubprocessFileSystemWatchers(transport);

        const watcher = watchers.create({ base: "/repo", pattern: "**" }, { ...ALL_EVENTS, ignoreChangeEvents: true });

        expect(transport.created).toEqual([
            {
                id: 1,
                base: "/repo",
                pattern: "**",
                ignoreCreateEvents: false,
                ignoreChangeEvents: true,
                ignoreDeleteEvents: false,
            },
        ]);
        expect(watcher.ignoreChangeEvents).toBe(true);
    });

    it("host events are routed to the emitters of their watcher", () => {
        const transport = makeTransport();
        const watchers = new SubprocessFileSystemWatchers(transport);
        const first = watchers.create({ base: "/repo", pattern: "**" }, ALL_EVENTS);
        const second = watchers.create({ base: "/other", pattern: "**" }, ALL_EVENTS);

        const firstSeen: string[] = [];
        const secondSeen: string[] = [];
        first.onDidCreate((uri) => firstSeen.push(`created ${uri.fsPath}`));
        first.onDidChange((uri) => firstSeen.push(`changed ${uri.fsPath}`));
        first.onDidDelete((uri) => firstSeen.push(`deleted ${uri.fsPath}`));
        second.onDidChange((uri) => secondSeen.push(uri.fsPath));

        watchers.dispatch({
            id: 1,
            events: [
                { type: "created", uri: Uri.file("/repo/a.ts").toString() },
                { type: "changed", uri: Uri.file("/repo/b.ts").toString() },
                { type: "deleted", uri: Uri.file("/repo/c.ts").toString() },
            ],
        });

        expect(firstSeen).toEqual(["created /repo/a.ts", "changed /repo/b.ts", "deleted /repo/c.ts"]);
        expect(secondSeen).toEqual([]);
    });

    it("dispose removes the watcher on the host and silences events", () => {
        const transport = makeTransport();
        const watchers = new SubprocessFileSystemWatchers(transport);
        const watcher = watchers.create({ base: "/repo", pattern: "**" }, ALL_EVENTS);
        const seen: string[] = [];
        watcher.onDidChange((uri) => seen.push(uri.fsPath));

        watcher.dispose();
        watcher.dispose(); // a repeated one must not send to the host a second time
        watchers.dispatch({ id: 1, events: [{ type: "changed", uri: Uri.file("/repo/a.ts").toString() }] });

        expect(transport.disposed).toEqual([1]);
        expect(seen).toEqual([]);
    });

    it.each([
        ["created", "onDidCreate"],
        ["changed", "onDidChange"],
        ["deleted", "onDidDelete"],
    ] as const)("dispose in a listener silences the rest of the batch: %s", (type, event) => {
        const watchers = new SubprocessFileSystemWatchers(makeTransport());
        const watcher = watchers.create({ base: "/repo", pattern: "**" }, ALL_EVENTS);
        const seen: string[] = [];
        watcher[event]((uri) => {
            seen.push(uri.path);
            watcher.dispose();
        });

        watchers.dispatch({ id: 1, events: ["a", "b"].map((name) => ({ type, uri: `file:///repo/${name}` })) });

        expect(seen).toEqual(["/repo/a"]);
    });

    it("a batch for an unknown id (race with dispose) does not break the registry", () => {
        const watchers = new SubprocessFileSystemWatchers(makeTransport());
        expect(() => {
            watchers.dispatch({ id: 42, events: [{ type: "changed", uri: Uri.file("/repo/a.ts").toString() }] });
        }).not.toThrow();
    });

    it("silent watcher is valid: subscriptions and dispose work, no events", () => {
        const transport = makeTransport();
        const watchers = new SubprocessFileSystemWatchers(transport);
        const watcher = watchers.createInert(ALL_EVENTS);
        const seen: string[] = [];
        watcher.onDidChange((uri) => seen.push(uri.fsPath));

        watchers.dispatch({ id: 1, events: [{ type: "changed", uri: Uri.file("/repo/a.ts").toString() }] });
        watcher.dispose();

        expect(transport.created).toEqual([]);
        expect(seen).toEqual([]);
    });

    describe("createInFolders", () => {
        /** The host's side: a change is reported by every live watcher whose base contains the file. */
        function setup(pattern: string, folders: readonly string[]) {
            const transport = makeTransport();
            const watchers = new SubprocessFileSystemWatchers(transport);
            watchers.setFolders(folders);
            const watcher = watchers.createInFolders(pattern, ALL_EVENTS);
            const seen: string[] = [];
            watcher.onDidCreate((uri) => seen.push(`created ${uri.path}`));
            watcher.onDidChange((uri) => seen.push(`changed ${uri.path}`));
            watcher.onDidDelete((uri) => seen.push(`deleted ${uri.path}`));
            const live = () => transport.created.filter(({ id }) => !transport.disposed.includes(id));
            const report = (type: "created" | "changed" | "deleted", file: string, ...bases: string[]) => {
                for (const { id, base } of live()) {
                    if (bases.includes(base)) watchers.dispatch({ id, events: [{ type, uri: `file://${file}` }] });
                }
                return seen.splice(0);
            };
            return { transport, watchers, watcher, live, report };
        }

        it("one watcher on the host per folder, events of all of them in one watcher of the extension", () => {
            const { transport, report } = setup("**/*.ts", ["/a", "/b"]);

            expect(transport.created).toEqual([
                { id: 1, base: "/a", pattern: "**/*.ts", ...ALL_EVENTS },
                { id: 2, base: "/b", pattern: "**/*.ts", ...ALL_EVENTS },
            ]);
            expect(report("created", "/a/x.ts", "/a")).toEqual(["created /a/x.ts"]);
            expect(report("deleted", "/b/x.ts", "/b")).toEqual(["deleted /b/x.ts"]);
        });

        it.each([
            ["the outer one first", ["/mono", "/mono/packages/app"]],
            ["the inner one first", ["/mono/packages/app", "/mono"]],
        ])("a file of nested folders is reported once, %s", (_, folders) => {
            const { report } = setup("**/*.ts", folders);
            const [outer, inner] = ["/mono", "/mono/packages/app"];

            expect(report("changed", "/mono/packages/app/x.ts", outer, inner)).toEqual([
                "changed /mono/packages/app/x.ts",
            ]);
            expect(report("changed", "/mono/x.ts", outer)).toEqual(["changed /mono/x.ts"]);
            // Only a neighbor by name.
            expect(report("changed", "/mono/packages/app2/x.ts", outer)).toEqual(["changed /mono/packages/app2/x.ts"]);
        });

        it("a file that matches the pattern only from the outer folder still arrives", () => {
            const { report } = setup("packages/app/*.ts", ["/mono", "/mono/packages/app"]);

            expect(report("changed", "/mono/packages/app/x.ts", "/mono")).toEqual(["changed /mono/packages/app/x.ts"]);
        });

        it("folders change: a watcher for the added one, none for the removed one, the rest are left alone", () => {
            const { transport, watchers, live, report } = setup("**", ["/a", "/b"]);

            watchers.setFolders(["/a", "/c"]);

            expect(transport.disposed).toEqual([2]);
            expect(live().map(({ id, base }) => `${id} ${base}`)).toEqual(["1 /a", "3 /c"]);
            expect(report("created", "/c/x", "/c")).toEqual(["created /c/x"]);
            // A batch the host sent before it heard of the removal.
            watchers.dispatch({ id: 2, events: [{ type: "created", uri: "file:///b/x" }] });
            expect(report("created", "/a/x", "/a")).toEqual(["created /a/x"]);
        });

        it("without folders nothing is asked of the host until the first one appears", () => {
            const { transport, watchers, live } = setup("**", []);
            expect(transport.created).toEqual([]);

            watchers.setFolders(["/a"]);
            expect(live().map(({ base }) => base)).toEqual(["/a"]);
        });

        it("dispose releases every folder; a later folder is not watched", () => {
            const { transport, watchers, watcher } = setup("**", ["/a", "/b"]);

            watcher.dispose();
            watchers.setFolders(["/a", "/b", "/c"]);

            expect(transport.disposed).toEqual([1, 2]);
            expect(transport.created).toHaveLength(2);
        });

        it("a RelativePattern's watcher does not follow the folders", () => {
            const transport = makeTransport();
            const watchers = new SubprocessFileSystemWatchers(transport);
            watchers.create({ base: "/a", pattern: "**" }, ALL_EVENTS);

            watchers.setFolders(["/b"]);

            expect(transport.created).toHaveLength(1);
            expect(transport.disposed).toEqual([]);
        });
    });
});
