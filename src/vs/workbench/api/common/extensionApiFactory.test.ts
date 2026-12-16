import * as path from "node:path";
import { pathToFileURL } from "node:url";

import { describe, expect, it } from "vitest";
import type * as vscode from "vscode";

import {
    createExtensionApi,
    ExtensionApiFactory,
    OWNED_MEMBERS,
    VSCODE_CJS_CACHE_KEY,
    VSCODE_ESM_URL,
} from "./extensionApiFactory.ts";
import { ExtensionPaths } from "./extensionPaths.ts";
import { ExtensionOwner } from "./vscodeHostContext.ts";

interface ICall {
    readonly member: string;
    readonly owner: string | undefined;
    readonly self: unknown;
    readonly args: unknown[];
}

/** Only the class identity matters. */
class FakePosition {
    public readonly fake = true;
}

/** Each "creating" member records the owner it was called with, showing what the overlay exposed. */
function makeShared(owner: ExtensionOwner): {
    shared: typeof vscode;
    calls: ICall[];
    setActive: (value: string | undefined) => void;
} {
    const calls: ICall[] = [];
    let active: string | undefined;
    const recorder = (member: string) =>
        function (this: unknown, ...args: unknown[]): string {
            calls.push({ member, owner: owner.current, self: this, args });
            return `result:${member}`;
        };
    const withMembers = (names: readonly string[], extra: object): object => {
        const ns: Record<string, unknown> = { ...extra };
        for (const name of names) ns[name] = recorder(name);
        return ns;
    };
    const window = Object.defineProperty(
        withMembers(OWNED_MEMBERS.window, { showInformationMessage: recorder("showInformationMessage") }),
        "activeTextEditor",
        { get: () => active, enumerable: true, configurable: true },
    );
    const shared = {
        version: "1.0.0",
        Position: FakePosition,
        workspace: withMembers(OWNED_MEMBERS.workspace, { name: "ws" }),
        tasks: withMembers(OWNED_MEMBERS.tasks, { fetchTasks: recorder("fetchTasks") }),
        env: { appName: "Diode" },
        window,
        languages: withMembers(OWNED_MEMBERS.languages, { match: recorder("match") }),
        commands: withMembers(OWNED_MEMBERS.commands, { executeCommand: recorder("executeCommand") }),
        lm: withMembers(OWNED_MEMBERS.lm, { tools: [] }),
        debug: withMembers(OWNED_MEMBERS.debug, { activeDebugSession: undefined }),
        authentication: withMembers(OWNED_MEMBERS.authentication, { getAccounts: recorder("getAccounts") }),
    } as unknown as typeof vscode;
    return {
        shared,
        calls,
        setActive: (value) => {
            active = value;
        },
    };
}

const ROOT_A = path.resolve("/ext/pub.a");
const ROOT_B = path.resolve("/ext/pub.b");

function makeFactory(): {
    factory: ExtensionApiFactory;
    shared: typeof vscode;
    warnings: string[];
    paths: ExtensionPaths;
} {
    const owner = new ExtensionOwner();
    const { shared } = makeShared(owner);
    const paths = new ExtensionPaths();
    paths.add(ROOT_A, "pub.a");
    paths.add(ROOT_B, "pub.b");
    const warnings: string[] = [];
    const factory = new ExtensionApiFactory({ shared, owner, paths, warn: (m) => warnings.push(m) });
    return { factory, shared, warnings, paths };
}

describe("createExtensionApi — overlay over the shared namespace", () => {
    it("its own object, but the same value types and non-overridden namespaces", () => {
        const owner = new ExtensionOwner();
        const { shared } = makeShared(owner);
        const api = createExtensionApi(shared, owner, "pub.a");
        expect(api).not.toBe(shared);
        expect(api.Position).toBe(shared.Position);
        expect(api.version).toBe("1.0.0");
        expect(api.env).toBe(shared.env);
        expect(api.workspace).not.toBe(shared.workspace);
        expect(api.workspace.name).toBe("ws");
        expect(api.tasks).not.toBe(shared.tasks);
        expect(api.window).not.toBe(shared.window);
        expect(api.languages).not.toBe(shared.languages);
        expect(api.commands).not.toBe(shared.commands);
    });

    it("own keys match the shared namespace (`__importStar`, Object.keys)", () => {
        const owner = new ExtensionOwner();
        const { shared } = makeShared(owner);
        const api = createExtensionApi(shared, owner, "pub.a");
        expect(Object.keys(api)).toEqual(Object.keys(shared));
        expect(Object.keys(api.window)).toEqual(Object.keys(shared.window));
        expect(Object.keys(api.languages)).toEqual(Object.keys(shared.languages));
        expect(Object.keys(api.commands)).toEqual(Object.keys(shared.commands));
        expect(Object.getPrototypeOf(api)).toBe(shared);
        expect(Object.getPrototypeOf(api.window)).toBe(shared.window);
    });

    it("the window.activeTextEditor getter stays live (not a snapshot)", () => {
        const owner = new ExtensionOwner();
        const { shared, setActive } = makeShared(owner);
        const api = createExtensionApi(shared, owner, "pub.a");
        expect(api.window.activeTextEditor).toBeUndefined();
        setActive("editor-1");
        expect(api.window.activeTextEditor).toBe("editor-1");
    });

    it("a non-overridden member is the same shared namespace function, without an owner", () => {
        const owner = new ExtensionOwner();
        const { shared, calls } = makeShared(owner);
        const api = createExtensionApi(shared, owner, "pub.a");
        expect(api.window.showInformationMessage).toBe(shared.window.showInformationMessage);
        void api.commands.executeCommand("x");
        expect(calls).toEqual([expect.objectContaining({ member: "executeCommand", owner: undefined })]);
    });

    it("a creating member's wrapper is the same kind of property as in the shared namespace (enumerable, writable)", () => {
        const owner = new ExtensionOwner();
        const { shared } = makeShared(owner);
        const api = createExtensionApi(shared, owner, "pub.a");
        expect(Object.getOwnPropertyDescriptor(api.window, "createOutputChannel")).toMatchObject({
            enumerable: true,
            configurable: true,
            writable: true,
        });
    });

    it("each creating member is called with the owner, the arguments and the shared namespace as this", () => {
        const owner = new ExtensionOwner();
        const { shared, calls } = makeShared(owner);
        const api = createExtensionApi(shared, owner, "pub.a");
        const groups = [
            ["window", OWNED_MEMBERS.window],
            ["languages", OWNED_MEMBERS.languages],
            ["commands", OWNED_MEMBERS.commands],
            ["lm", OWNED_MEMBERS.lm],
            ["debug", OWNED_MEMBERS.debug],
            ["authentication", OWNED_MEMBERS.authentication],
        ] as const;
        for (const [ns, members] of groups) {
            const overlay = api[ns] as unknown as Record<string, (...args: unknown[]) => unknown>;
            for (const member of members) {
                calls.length = 0;
                expect(overlay[member]("arg1", 2)).toBe(`result:${member}`);
                expect(calls).toEqual([{ member, owner: "pub.a", self: shared[ns], args: ["arg1", 2] }]);
                expect(owner.current).toBeUndefined();
            }
        }
    });

    it("the owner is restored even when the shared member throws", () => {
        const owner = new ExtensionOwner();
        const shared = {
            window: {
                createOutputChannel: () => {
                    throw new Error("boom");
                },
            },
            languages: {},
            commands: {},
            tasks: {},
            workspace: {},
            lm: {},
            debug: {},
            authentication: {},
        } as unknown as typeof vscode;
        const api = createExtensionApi(shared, owner, "pub.a");
        owner.runAs("pub.outer", () => {
            expect(() => api.window.createOutputChannel("x")).toThrow("boom");
            expect(owner.current).toBe("pub.outer");
        });
    });

    it("overlays of two extensions each set their own owner", () => {
        const owner = new ExtensionOwner();
        const { shared, calls } = makeShared(owner);
        createExtensionApi(shared, owner, "pub.a").commands.registerCommand("a", () => undefined);
        createExtensionApi(shared, owner, "pub.b").commands.registerCommand("b", () => undefined);
        expect(calls.map((c) => c.owner)).toEqual(["pub.a", "pub.b"]);
    });
});

describe("ExtensionApiFactory — dispatch by importer", () => {
    it("forPath: a module under the root gets its extension's API, cached by id", () => {
        const { factory, shared } = makeFactory();
        const a1 = factory.forPath(path.join(ROOT_A, "dist", "main.js"));
        const a2 = factory.forPath(path.join(ROOT_A, "node_modules", "lib", "index.js"));
        const b = factory.forPath(path.join(ROOT_B, "main.js"));
        expect(a1).toBe(a2);
        expect(a1).toBe(factory.forId("pub.a"));
        expect(a1).not.toBe(b);
        expect(a1).not.toBe(shared);
        expect(a1.Position).toBe(b.Position);
    });

    it("an unrecognized importer gets the shared namespace and exactly one warning", () => {
        const { factory, shared, warnings } = makeFactory();
        expect(factory.forPath(path.resolve("/elsewhere/a.js"))).toBe(shared);
        expect(factory.forPath(undefined)).toBe(shared);
        expect(factory.forPath(path.resolve("/elsewhere/b.js"))).toBe(shared);
        expect(warnings).toHaveLength(1);
        expect(warnings[0]).toContain(path.resolve("/elsewhere/a.js"));
        expect(warnings[0]).toContain("shared API without extension identity");
    });

    it("a completely unknown importer is stated as such in the warning", () => {
        const { factory, warnings } = makeFactory();
        factory.forPath(undefined);
        expect(warnings).toEqual([expect.stringContaining("(unknown importer)")]);
    });

    it("a recognized importer does not warn", () => {
        const { factory, warnings } = makeFactory();
        factory.forPath(path.join(ROOT_A, "main.js"));
        expect(warnings).toEqual([]);
    });

    it("lookup: without an id gives the shared namespace, with an id the extension API", () => {
        const { factory, shared } = makeFactory();
        expect(factory.lookup()).toBe(shared);
        expect(factory.lookup("pub.a")).toBe(factory.forId("pub.a"));
    });

    it("cjsModule: a cache key per extension, the shared one under the old key", () => {
        const { factory, shared } = makeFactory();
        const own = factory.cjsModule(path.join(ROOT_A, "main.js"));
        expect(own.key).toBe(`${VSCODE_CJS_CACHE_KEY}:pub.a`);
        expect(own.exports).toBe(factory.forId("pub.a"));
        const foreign = factory.cjsModule(path.resolve("/elsewhere/a.js"));
        expect(foreign.key).toBe("vscode");
        expect(foreign.exports).toBe(shared);
    });

    it("esmUrl: the importer's file URL maps to its extension's module URL", () => {
        const { factory } = makeFactory();
        expect(factory.esmUrl(pathToFileURL(path.join(ROOT_A, "extension.js")).href)).toBe(`${VSCODE_ESM_URL}/pub.a`);
        expect(factory.esmUrl(pathToFileURL(path.resolve("/elsewhere/x.mjs")).href)).toBe(VSCODE_ESM_URL);
        expect(factory.esmUrl(undefined)).toBe(VSCODE_ESM_URL);
    });

    it("esmUrl: a non-file importer is not treated as a path", () => {
        const { factory, paths, warnings } = makeFactory();
        // `data:x` as a path resolves against cwd; a root at cwd would catch it.
        paths.add(process.cwd(), "pub.cwd");
        expect(factory.esmUrl("data:text/javascript,x")).toBe(VSCODE_ESM_URL);
        expect(warnings).toEqual([expect.stringContaining("(data:text/javascript,x)")]);
    });

    it("esmUrl: the id is escaped in the URL and parsed back by esmSource", () => {
        const { factory, paths } = makeFactory();
        paths.add(path.resolve("/ext/odd"), "pub.a b/c");
        const url = factory.esmUrl(pathToFileURL(path.resolve("/ext/odd/x.js")).href);
        expect(url).toBe(`${VSCODE_ESM_URL}/pub.a%20b%2Fc`);
        expect(factory.esmSource(url)).toContain('globalThis[Symbol.for("diode.vscodeApi")]("pub.a b/c");');
    });

    it("esmSource: export names are the full shared namespace", () => {
        const { factory } = makeFactory();
        const own = factory.esmSource(`${VSCODE_ESM_URL}/pub.a`);
        expect(own).toContain('globalThis[Symbol.for("diode.vscodeApi")]("pub.a");');
        for (const name of ["version", "Position", "workspace", "window", "languages", "commands"]) {
            expect(own).toContain(`export const ${name} = ns["${name}"];`);
        }
        expect(factory.esmSource(VSCODE_ESM_URL)).toContain('globalThis[Symbol.for("diode.vscodeApi")]();');
    });

    it("esmSource: a foreign URL is not ours (undefined), including a similar prefix", () => {
        const { factory } = makeFactory();
        expect(factory.esmSource("file:///x.js")).toBeUndefined();
        expect(factory.esmSource(`${VSCODE_ESM_URL}x`)).toBeUndefined();
    });
});
