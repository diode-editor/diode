import { describe, expect, it } from "vitest";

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

    it("get returns defaultValue for a missing key", () => {
        const store = new WorkspaceConfigStore();
        expect(store.get("nope.missing", 42)).toBe(42);
        expect(store.get("nope.missing")).toBeUndefined();
    });

    it("a null value is a value: defaultValue answers only for a missing key, as upstream", () => {
        // cmake-tools' `cmake.cacheInit` has neither `default` nor `type`, so it reads `null`; `undefined` broke Configure.
        const store = storeWith({ cmake: { cacheInit: null } }, {});
        expect(store.get("cmake.cacheInit", "fallback")).toBeNull();
        expect(store.sectionKeys("cmake")).toEqual(["cacheInit"]);
    });

    it("has reflects a key present in any layer", () => {
        const store = storeWith({ editorconfig: { generateAuto: true } }, {});
        expect(store.has("editorconfig.generateAuto")).toBe(true);
        expect(store.has("editorconfig.unknown")).toBe(false);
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
        expect(store.get("editor.tabSize", undefined, "makefile")).toBe(8);
        expect(store.has("editor.insertSpaces", "makefile")).toBe(true);
        expect(store.has("editor.insertSpaces")).toBe(false);
        expect(store.inspect("editor.insertSpaces", "makefile").value).toBe(false);
        expect(store.sectionKeys("editor", "makefile").sort()).toEqual(["insertSpaces", "tabSize"]);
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
        expect(store.get("editor.tabSize", undefined, "java")).toBe(2);
        expect(store.inspect("bazel.projectview.open")).toEqual({
            key: "bazel.projectview.open",
            defaultValue: undefined,
            globalValue: true,
            workspaceValue: false,
            value: false,
        });
    });

    it("the folder layer overrides the workspace; inspect returns workspaceFolderValue; the language section applies", () => {
        const store = new WorkspaceConfigStore();
        store.setData({
            defaults: { editor: { tabSize: 4 } },
            user: {},
            workspace: { editor: { tabSize: 2 } },
            workspaceFolder: { editor: { tabSize: 8 }, "[go]": { editor: { tabSize: 3 } } },
        });

        expect(store.get("editor.tabSize")).toBe(8);
        expect(store.get("editor.tabSize", undefined, "go")).toBe(3);
        expect(store.inspect("editor.tabSize")).toEqual({
            key: "editor.tabSize",
            defaultValue: 4,
            globalValue: undefined,
            workspaceValue: 2,
            workspaceFolderValue: 8,
            value: 8,
        });
        expect(store.hasLanguageOverride("editor.tabSize", "go", "workspaceFolder")).toBe(true);
        expect(store.hasLanguageOverride("editor.tabSize", "go", "workspace")).toBe(false);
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
        expect(store.has("[abcLang]")).toBe(true);
    });

    it("a language without a section has none, the default value answers", () => {
        const store = storeWith({ "[abcLang]": { editor: { tabSize: 2 } } }, {});

        expect(store.get("[other]")).toBeUndefined();
        expect(store.get("[other]", "fallback")).toBe("fallback");
        expect(store.has("[other]")).toBe(false);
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
        expect(store.setData({ defaults: { "[a]": { x: 1 }, "[b]": { y: 1 } } })).toEqual(["[a]", "[b]"]);
        expect(store.setData({ defaults: { "[a]": { x: 1 }, "[b]": { y: 1 } }, user: { "[b]": { y: 2 } } })).toEqual([
            "[b]",
        ]);
        expect(store.setData({ defaults: { "[a]": { x: 1 } }, user: { "[b]": { y: 2 } } })).toEqual([]);
        expect(store.setData({})).toEqual(["[a]", "[b]"]);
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
