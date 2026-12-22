import { describe, expect, it } from "vitest";

import { Uri } from "../../../base/common/uri.ts";

import { WorkspaceConfigStore } from "./workspaceConfigStore.ts";

function storeWith(defaults: Record<string, unknown>, user: Record<string, unknown>): WorkspaceConfigStore {
    const store = new WorkspaceConfigStore();
    store.setData({ defaults, user });
    return store;
}

describe("WorkspaceConfigStore", () => {
    it("resolves a dotted key from the user's nested tree", () => {
        const store = storeWith({}, { editor: { tabSize: 2, insertSpaces: false } });
        expect(store.get("editor.tabSize")).toBe(2);
        expect(store.get("editor.insertSpaces")).toBe(false);
    });

    it("the user layer overrides defaults, a default without a user value is visible", () => {
        const store = storeWith(
            { editor: { tabSize: 4 }, editorconfig: { generateAuto: true } },
            { editor: { tabSize: 8 } },
        );
        expect(store.get("editor.tabSize")).toBe(8);
        expect(store.get("editorconfig.generateAuto")).toBe(true);
    });

    it("a missing key is undefined", () => {
        const store = new WorkspaceConfigStore();
        expect(store.get("nope.missing")).toBeUndefined();
    });

    it("a null value is a value, not a missing key", () => {
        const store = storeWith({ cmake: { cacheInit: null } }, {});
        expect(store.get("cmake.cacheInit")).toBeNull();
        expect(store.sectionKeys("cmake")).toEqual(["cacheInit"]);
    });

    it("inspect separates the default and user layers", () => {
        const result = storeWith({ editor: { tabSize: 4 } }, { editor: { tabSize: 8 } }).inspect("editor.tabSize");
        expect(result).toEqual({
            key: "editor.tabSize",
            defaultValue: 4,
            globalValue: 8,
            workspaceValue: undefined,
            value: 8,
        });
    });

    it("inspect of a default-only key has no globalValue", () => {
        const result = storeWith({ editorconfig: { generateAuto: true } }, {}).inspect("editorconfig.generateAuto");
        expect(result.defaultValue).toBe(true);
        expect(result.globalValue).toBeUndefined();
        expect(result.value).toBe(true);
    });

    it("sectionKeys lists the section's own keys across both layers", () => {
        const store = storeWith(
            { editorconfig: { generateAuto: true } },
            { editor: { tabSize: 2, insertSpaces: true } },
        );
        expect(store.sectionKeys("editor").sort()).toEqual(["insertSpaces", "tabSize"]);
        expect(store.sectionKeys("editorconfig")).toEqual(["generateAuto"]);
        expect(store.sectionKeys(undefined).sort()).toEqual(["editor", "editorconfig"]);
        expect(store.sectionKeys("editor.tabSize")).toEqual([]);
    });

    it("setData replaces both layers entirely", () => {
        const store = storeWith({ a: { x: 1 } }, { editor: { tabSize: 2 } });
        store.setData({ defaults: {}, user: { editor: { insertSpaces: false } } });
        expect(store.get("a.x")).toBeUndefined();
        expect(store.get("editor.tabSize")).toBeUndefined();
        expect(store.get("editor.insertSpaces")).toBe(false);
    });

    it("unrecognized data is treated as empty layers", () => {
        const store = storeWith({ a: { x: 1 } }, {});
        store.setData("garbage");
        expect(store.get("a.x")).toBeUndefined();
        store.setData({ defaults: null, user: [1] });
        expect(store.get("a.x")).toBeUndefined();
    });

    it("languageId selects the language section in all reads", () => {
        const store = storeWith(
            { editor: { tabSize: 4 }, "[makefile]": { editor: { insertSpaces: false } } },
            { "[makefile]": { editor: { tabSize: 8 } } },
        );

        expect(store.get("editor.tabSize")).toBe(4);
        expect(store.get("editor.tabSize", { overrideIdentifier: "makefile" })).toBe(8);
        expect(store.get("editor.insertSpaces")).toBeUndefined();
        expect(store.inspect("editor.insertSpaces", { overrideIdentifier: "makefile" }).value).toBe(false);
        expect(store.sectionKeys("editor", { overrideIdentifier: "makefile" }).sort()).toEqual([
            "insertSpaces",
            "tabSize",
        ]);
    });

    it("get with a path going past a scalar returns undefined", () => {
        expect(storeWith({}, { editor: { tabSize: 2 } }).get("editor.tabSize.deeper")).toBeUndefined();
    });
});

describe("WorkspaceConfigStore — workspace layer", () => {
    it("overrides user; inspect returns workspaceValue; the workspace language section applies", () => {
        const store = new WorkspaceConfigStore();
        store.setData({
            defaults: { editor: { tabSize: 4 } },
            user: { editor: { tabSize: 8 }, bazel: { projectview: { open: true } } },
            workspace: { bazel: { projectview: { open: false } }, "[java]": { editor: { tabSize: 2 } } },
        });

        expect(store.get("bazel.projectview.open")).toBe(false);
        expect(store.get("editor.tabSize")).toBe(8);
        expect(store.get("editor.tabSize", { overrideIdentifier: "java" })).toBe(2);
        expect(store.inspect("bazel.projectview.open")).toEqual({
            key: "bazel.projectview.open",
            defaultValue: undefined,
            globalValue: true,
            workspaceValue: false,
            value: false,
        });
    });

    it("without workspace in the data (old host, empty window) the layer is empty", () => {
        const store = storeWith({}, { editor: { tabSize: 8 } });
        expect(store.inspect("editor.tabSize").workspaceValue).toBeUndefined();
        expect(store.get("editor.tabSize")).toBe(8);
    });
});

describe("WorkspaceConfigStore — `get('[lang]')`, the language section as upstream `contents` keep it", () => {
    it("[api:WorkspaceConfiguration.get] merges the section of all layers, keyed by setting ids", () => {
        // As the host sends it: `toRaw` of a layer with the section already a nested tree.
        const store = storeWith(
            { editor: { tabSize: 4 }, "[abcLang]": { editor: { lineNumbers: "off", tabSize: 2 } } },
            { "[abcLang]": { editor: { tabSize: 8 }, files: { trimTrailingWhitespace: true } } },
        );

        expect(store.get("[abcLang]")).toEqual({
            "editor.lineNumbers": "off",
            "editor.tabSize": 8,
            "files.trimTrailingWhitespace": true,
        });
    });

    it("a language without a section has none", () => {
        const store = storeWith({ "[abcLang]": { editor: { tabSize: 2 } } }, {});

        expect(store.get("[other]")).toBeUndefined();
    });

    it("an empty section is an empty object, not missing", () => {
        expect(storeWith({ "[abcLang]": {} }, {}).get("[abcLang]")).toEqual({});
    });

    it("object values with any key that is not a setting name stay whole; null, an empty object, an array too", () => {
        const values = {
            exclude: { build: true, "**/out": true },
            watcherExclude: { "src/**": true },
            numbered: { "1x": true },
            hidden: { _private: true },
        };
        const store = storeWith(
            { "[abcLang]": { files: values, editor: { codeActionsOnSave: {}, rulers: [80, 120], font: null } } },
            {},
        );

        expect(store.get("[abcLang]")).toEqual({
            "files.exclude": values.exclude,
            "files.watcherExclude": values.watcherExclude,
            "files.numbered": values.numbered,
            "files.hidden": values.hidden,
            "editor.codeActionsOnSave": {},
            "editor.rulers": [80, 120],
            "editor.font": null,
        });
    });

    it("a registered setting stays whole whatever its value; an unregistered key is guessed from its shape", () => {
        const store = new WorkspaceConfigStore();
        const section = { other: "on", "my-key_2": "off" };
        store.setData(
            { defaults: { "[abcLang]": { editor: { quickSuggestions: section }, leftover: { quick: section } } } },
            ["editor.quickSuggestions", 42],
        );

        expect(store.get("[abcLang]")).toEqual({
            "editor.quickSuggestions": section,
            "leftover.quick.other": "on",
            "leftover.quick.my-key_2": "off",
        });
    });

    it("setData returns the `[lang]` keys whose merged section changed, whatever layer changed it", () => {
        const store = new WorkspaceConfigStore();
        expect(store.setData({ defaults: { "[a]": { x: 1 }, "[b]": { y: 1 } } }).languageKeys).toEqual(["[a]", "[b]"]);
        expect(
            store.setData({ defaults: { "[a]": { x: 1 }, "[b]": { y: 1 } }, user: { "[b]": { y: 2 } } }).languageKeys,
        ).toEqual(["[b]"]);
        expect(store.setData({ defaults: { "[a]": { x: 1 } }, user: { "[b]": { y: 2 } } }).languageKeys).toEqual([]);
        expect(store.setData({}).languageKeys).toEqual(["[a]", "[b]"]);
    });

    it("ids that are not an array are no ids", () => {
        const store = new WorkspaceConfigStore();
        const data = { defaults: { "[abcLang]": { editor: { quickSuggestions: { other: "on" } } } } };
        store.setData(data, { "editor.quickSuggestions": true });

        expect(store.get("[abcLang]")).toEqual({ "editor.quickSuggestions.other": "on" });
    });

    it("the ids are replaced with each setData", () => {
        const store = new WorkspaceConfigStore();
        const data = { defaults: { "[abcLang]": { editor: { quickSuggestions: { other: "on" } } } } };
        store.setData(data, ["editor.quickSuggestions"]);
        store.setData(data);

        expect(store.get("[abcLang]")).toEqual({ "editor.quickSuggestions.other": "on" });
    });

    it("a key that only looks like a language is read from the main tree", () => {
        expect(storeWith({ "[abcLang]x": 1 }, {}).get("[abcLang]x")).toBe(1);
    });
});

describe("WorkspaceConfigStore — the layers of the workspace folders", () => {
    const folder = (name: string, contents: unknown) => ({ uri: Uri.file(name).toString(), contents });
    const at = (file: string) => ({ resource: Uri.file(file) });

    function twoFolders(): WorkspaceConfigStore {
        const store = new WorkspaceConfigStore();
        store.setData({
            defaults: { editor: { tabSize: 4 } },
            workspace: { editor: { tabSize: 3 }, files: { exclude: { dist: true } } },
            folders: [
                folder("/a", { editor: { tabSize: 2 }, "[go]": { editor: { tabSize: 7 } } }),
                folder("/a/lib", { files: { exclude: { out: true } } }),
                folder("/b", { editor: { tabSize: 8, rulers: [80] } }),
            ],
        });
        return store;
    }

    it("a resource takes its folder's layer over the workspace; without one, or outside, there is no folder layer", () => {
        const store = twoFolders();
        expect(store.get("editor.tabSize", at("/a/x.ts"))).toBe(2);
        expect(store.get("editor.tabSize", at("/b"))).toBe(8);
        expect(store.sectionKeys("editor", at("/b"))).toEqual(["tabSize", "rulers"]);
        for (const overrides of [undefined, {}, at("/c/x.ts")]) {
            expect(store.get("editor.tabSize", overrides)).toBe(3);
            expect(store.inspect("editor.tabSize", overrides)).toMatchObject({
                workspaceValue: 3,
                workspaceFolderValue: undefined,
                value: 3,
            });
        }
        expect(store.inspect("editor.tabSize", at("/b/x.ts"))).toEqual({
            key: "editor.tabSize",
            defaultValue: 4,
            globalValue: undefined,
            workspaceValue: 3,
            workspaceFolderValue: 8,
            value: 8,
        });
    });

    it("nested folders: the deepest one, without the layer of the outer", () => {
        const store = twoFolders();
        expect(store.get("editor.tabSize", at("/a/lib/x.ts"))).toBe(3);
        expect(store.get("files.exclude", at("/a/lib/x.ts"))).toEqual({ dist: true, out: true });
    });

    it("the language section of the folder, by the language and whole", () => {
        const store = twoFolders();
        expect(store.get("editor.tabSize", { ...at("/a/x.go"), overrideIdentifier: "go" })).toBe(7);
        expect(store.get("editor.tabSize", { ...at("/b/x.go"), overrideIdentifier: "go" })).toBe(8);
        expect(store.get("[go]", at("/a"))).toEqual({ "editor.tabSize": 7 });
        expect(store.get("[go]", at("/b"))).toBeUndefined();
    });

    it("folders that are not a list are no folders", () => {
        const store = new WorkspaceConfigStore();
        store.setData({ user: { x: 1 }, folders: { uri: "file:///a" } });
        expect(store.get("x", at("/a"))).toBe(1);
    });

    it("the change tells the folders apart, even after the next one", () => {
        const store = twoFolders();
        const change = store.setData({
            workspace: { editor: { tabSize: 3 } },
            folders: [folder("/a", { editor: { tabSize: 2 } }), folder("/b", { editor: { tabSize: 5 } })],
        });
        store.setData({});

        expect(change.valueChanged("editor.tabSize", at("/b/x.ts"))).toBe(true);
        expect(change.valueChanged("editor.tabSize", at("/a/x.ts"))).toBe(false);
        expect(change.valueChanged("editor.tabSize", {})).toBe(false);
        expect(change.valueChanged("editor.tabSize", { ...at("/a/x.go"), overrideIdentifier: "go" })).toBe(true);
        expect(change.valueChanged("[go]", at("/a"))).toBe(true);
        expect(change.valueChanged("[go]", at("/b"))).toBe(false);
    });

    it("a `[lang]` section changed, added or removed in one folder only is among the language keys, once", () => {
        const store = new WorkspaceConfigStore();
        const go = (tabSize: number) => ({ "[go]": { editor: { tabSize } } });
        expect(store.setData({ folders: [folder("/a", go(1)), folder("/b", go(1))] }).languageKeys).toEqual(["[go]"]);
        expect(store.setData({ folders: [folder("/a", go(1)), folder("/b", go(1))] }).languageKeys).toEqual([]);
        expect(store.setData({ folders: [folder("/a", go(1)), folder("/b", go(2))] }).languageKeys).toEqual(["[go]"]);
        expect(store.setData({ folders: [folder("/a", go(1))] }).languageKeys).toEqual(["[go]"]);
    });
});
