import { describe, expect, it } from "vitest";

import {
    documentLanguages,
    initializationPlugins,
    type ITsServerPlugin,
    readTsServerPlugins,
    tsServerPluginsEqual,
} from "./tsServerPlugins.ts";

function extension(
    extensionPath: string,
    typescriptServerPlugins: unknown,
): {
    extensionPath: string;
    packageJSON: unknown;
} {
    return { extensionPath, packageJSON: { name: "x", contributes: { typescriptServerPlugins } } };
}

const PLUGIN: ITsServerPlugin = {
    name: "p",
    location: "/ext/a",
    enableForWorkspaceTypeScriptVersions: true,
    languages: ["svelte"],
};

describe("diode-lsp-typescript — tsServerPlugins", () => {
    it("bundled TypeScript takes every named plugin with its extension root as the location", () => {
        const plugins = readTsServerPlugins(
            [
                extension("/ext/a", [
                    { name: "one", languages: ["svelte", 7, "vue"] },
                    { name: "two", enableForWorkspaceTypeScriptVersions: true },
                ]),
                extension("/ext/b", [{ name: "three", languages: "svelte" }]),
            ],
            true,
        );
        expect(plugins).toEqual([
            {
                name: "one",
                location: "/ext/a",
                enableForWorkspaceTypeScriptVersions: false,
                languages: ["svelte", "vue"],
            },
            { name: "two", location: "/ext/a", enableForWorkspaceTypeScriptVersions: true, languages: [] },
            { name: "three", location: "/ext/b", enableForWorkspaceTypeScriptVersions: false, languages: [] },
        ]);
    });

    it("a workspace TypeScript takes only plugins enabled for it", () => {
        const plugins = readTsServerPlugins(
            [
                extension("/ext/a", [
                    { name: "off" },
                    { name: "truthy", enableForWorkspaceTypeScriptVersions: "yes" },
                    { name: "on", enableForWorkspaceTypeScriptVersions: true },
                ]),
            ],
            false,
        );
        expect(plugins.map((plugin) => plugin.name)).toEqual(["on"]);
    });

    it("entries without a string name and foreign manifest shapes are skipped", () => {
        const plugins = readTsServerPlugins(
            [
                extension("/ext/a", [null, "p", { name: 3 }, { languages: ["x"] }]),
                extension("/ext/b", { name: "not-an-array" }),
                { extensionPath: "/ext/c", packageJSON: { name: "no-contributes" } },
                { extensionPath: "/ext/d", packageJSON: { contributes: "x" } },
                { extensionPath: "/ext/e", packageJSON: undefined },
            ],
            true,
        );
        expect(plugins).toEqual([]);
    });

    it("equality follows upstream: location, name, the workspace flag and languages in order", () => {
        expect(tsServerPluginsEqual([PLUGIN], [{ ...PLUGIN, languages: ["svelte"] }])).toBe(true);
        expect(tsServerPluginsEqual([], [])).toBe(true);
        expect(tsServerPluginsEqual([PLUGIN], [])).toBe(false);
        expect(tsServerPluginsEqual([PLUGIN], [{ ...PLUGIN, location: "/ext/b" }])).toBe(false);
        expect(tsServerPluginsEqual([PLUGIN], [{ ...PLUGIN, name: "q" }])).toBe(false);
        expect(tsServerPluginsEqual([PLUGIN], [{ ...PLUGIN, enableForWorkspaceTypeScriptVersions: false }])).toBe(
            false,
        );
        expect(tsServerPluginsEqual([PLUGIN], [{ ...PLUGIN, languages: [] }])).toBe(false);
        expect(tsServerPluginsEqual([PLUGIN], [{ ...PLUGIN, languages: ["vue"] }])).toBe(false);
        const other = { ...PLUGIN, name: "q" };
        expect(tsServerPluginsEqual([PLUGIN, other], [other, PLUGIN])).toBe(false);
    });

    it("plugin languages join the server's own without duplicates", () => {
        expect(
            documentLanguages(
                ["typescript", "javascript"],
                [PLUGIN, { ...PLUGIN, languages: ["svelte", "typescript", "vue"] }],
            ),
        ).toEqual(["typescript", "javascript", "svelte", "vue"]);
        expect(documentLanguages(["typescript"], [])).toEqual(["typescript"]);
    });

    it("the server gets name, location and languages", () => {
        expect(initializationPlugins([PLUGIN])).toEqual([{ name: "p", location: "/ext/a", languages: ["svelte"] }]);
    });
});
