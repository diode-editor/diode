import { describe, expect, it } from "vitest";

import { Uri } from "../../../../base/common/uri.ts";
import type { IWorkspaceFolder } from "../../../../platform/workspace/common/iWorkspaceContextService.ts";

import { resolveSearchFolders } from "./searchFolders.ts";

function folders(...entries: (readonly [path: string, name: string])[]): IWorkspaceFolder[] {
    return entries.map(([path, name], index) => ({ uri: Uri.file(path), name, index }));
}

const TWO = folders(["/w/web", "web"], ["/w/api", "backend"]);

/** `path +includes -excludes` per searched folder, or the unknown name. */
function resolve(include: string, exclude: string, workspaceFolders = TWO): string[] | string {
    const resolved = resolveSearchFolders(include, exclude, workspaceFolders);
    if ("unknownFolder" in resolved) return resolved.unknownFolder;
    return resolved.map(({ folder, includes, excludes }) =>
        [folder.uri.path, ...includes.map((glob) => `+${glob}`), ...excludes.map((glob) => `-${glob}`)].join(" "),
    );
}

describe("resolveSearchFolders", () => {
    it("empty fields: every folder, without globs", () => {
        expect(resolve("", "")).toEqual(["/w/web", "/w/api"]);
    });

    it("a plain pattern applies in every folder", () => {
        expect(resolve("*.ts", "dist")).toEqual([
            "/w/web +**/*.ts/** +**/*.ts -**/dist/** -**/dist",
            "/w/api +**/*.ts/** +**/*.ts -**/dist/** -**/dist",
        ]);
    });

    describe("include", () => {
        it.each<[string, string, string[]]>([
            ["`./name` is the folder of that name, whole", "./backend", ["/w/api"]],
            ["a trailing slash changes nothing", "./backend/", ["/w/api"]],
            ["the windows form", ".\\backend\\src", ["/w/api +src +src/**"]],
            ["`./name/path` is a path in it", "./backend/src/x", ["/w/api +src/x +src/x/**"]],
            ["`./name/glob` is a glob in it", "./backend/*.py", ["/w/api +*.py +*.py/**"]],
            ["several folders come in workspace order", "./backend, ./web/src", ["/w/web +src +src/**", "/w/api"]],
            ["several paths of one folder add up", "./web/a, ./web/b", ["/w/web +a +a/** +b +b/**"]],
            ["the whole folder covers a path in it", "./web/a, ./web", ["/w/web"]],
            ["a plain pattern narrows to the named folder", "*.ts, ./web", ["/w/web +**/*.ts/** +**/*.ts"]],
            ["a lone `./` finds nothing", "./", []],
            ["a lone `.` finds nothing", ".", []],
            ["`./glob` names no folder either", "./*.ts", []],
            ["`./part*` names no folder either", "./we*", []],
            ["`./**/x` names no folder either", "./**/x", []],
            [
                "`./` next to a pattern is skipped",
                "./, *.ts",
                ["/w/web +**/*.ts/** +**/*.ts", "/w/api +**/*.ts/** +**/*.ts"],
            ],
            ["`./` next to a named folder is skipped", "./, ./web", ["/w/web"]],
        ])("%s: %j", (_title, include, expected) => {
            expect(resolve(include, "")).toEqual(expected);
        });

        it("folders of one name are all meant", () => {
            const same = folders(["/a/lib", "lib"], ["/b/lib", "lib"], ["/c", "c"]);
            expect(resolve("./lib/src", "", same)).toEqual(["/a/lib +src +src/**", "/b/lib +src +src/**"]);
        });

        it("a name with glob characters is still a name", () => {
            const odd = folders(["/a", "a [old]"], ["/b", "b"]);
            expect(resolve("./a [old]/src", "", odd)).toEqual(["/a +src +src/**"]);
        });
    });

    describe("exclude", () => {
        it.each<[string, string, string[]]>([
            ["`./name` drops the folder", "./backend", ["/w/web"]],
            ["`./name` drops the folder next to a path in it", "./backend/gen, ./backend", ["/w/web"]],
            ["`./name/path` excludes only in that folder", "./web/gen", ["/w/web -gen -gen/**", "/w/api"]],
            ["`./` excludes nothing", "./", ["/w/web", "/w/api"]],
        ])("%s: %j", (_title, exclude, expected) => {
            expect(resolve("", exclude)).toEqual(expected);
        });
    });

    it.each([
        ["./nope", "nope"],
        ["./nope/", "nope"],
        ["./nope/*.ts", "nope"],
        ["./nope/a*.ts", "nope"],
        ["./nope/src/*.{ts,js}", "nope/src"],
        // The name is compared whole.
        ["./we", "we"],
        ["./webapp", "webapp"],
        // The directory is not the name.
        ["./api", "api"],
        ["../web", "../web"],
    ])("an unknown name in either field: %j", (field, name) => {
        expect(resolve(field, "")).toBe(name);
        expect(resolve("", field)).toBe(name);
        expect(resolve(`*.ts, ./web, ${field}`, "")).toBe(name);
    });

    it("one folder: `./` is a path in it, whatever its name", () => {
        const one = folders(["/w/web", "web"]);
        expect(resolve("./web", "./nope", one)).toEqual(["/w/web +web +web/** -nope -nope/**"]);
        expect(resolve("./", "", one)).toEqual(["/w/web"]);
    });

    describe("nested folders", () => {
        const NESTED = folders(["/w", "w"], ["/w/pkg/core", "core"], ["/w2", "w2"]);

        it("the inner folder is cut out of the outer one only", () => {
            expect(resolve("", "", NESTED)).toEqual(["/w -pkg/core", "/w/pkg/core", "/w2"]);
        });

        it("an excluded inner folder does not come back through the outer one", () => {
            expect(resolve("", "./core", NESTED)).toEqual(["/w -pkg/core", "/w2"]);
        });

        it("an inner folder that is not asked for stays a part of the outer one", () => {
            expect(resolve("./w", "", NESTED)).toEqual(["/w"]);
        });

        /** The include globs of `core`. */
        const coreIncludes = (include: string): string[] | undefined => {
            const resolved = resolveSearchFolders(include, "", NESTED);
            if ("unknownFolder" in resolved) return undefined;
            return resolved.find(({ folder }) => folder.name === "core")?.includes.slice();
        };

        it.each<[string, string, string[]]>([
            ["its path from the outer folder", "pkg/core", ["**/pkg/core/**", "**/pkg/core", "**"]],
            ["its own directory name", "core", ["**/core/**", "**/core", "**"]],
            ["a directory above it", "pkg", ["**/pkg/**", "**/pkg", "**"]],
            ["a wildcard for its directory", "pkg/c*/src", ["**/pkg/c*/src/**", "**/pkg/c*/src", "src/**", "src"]],
            ["a neighbor that starts the same", "pkg/cor", ["**/pkg/cor/**", "**/pkg/cor"]],
            ["any depth: nothing to add", "*.ts", ["**/*.ts/**", "**/*.ts"]],
            [
                "braces over a slash",
                "{pkg/core,x}/src",
                [
                    "**/{pkg/core,x}/src/**",
                    "**/{pkg/core,x}/src",
                    "**/pkg/core/src/**",
                    "**/pkg/core/src",
                    "**/x/src/**",
                    "**/x/src",
                    "src/**",
                    "src",
                ],
            ],
            ["`./outer/path` next to a path in it", "./w/pkg/core/a, ./core/b", ["b", "b/**", "a", "a/**"]],
            ["the outer folder whole covers it", "./w, ./core/b", []],
            ["searched whole, it stays whole", "./w/pkg/core/a, ./core", []],
            ["a folder that is not around it adds nothing", "./w2, ./core/b", ["b", "b/**"]],
        ])("include that reaches it through the outer folder: %s (%j)", (_title, include, expected) => {
            expect(coreIncludes(include)?.sort()).toEqual([...expected].sort());
        });

        it("glob characters in its path are taken literally", () => {
            const odd = folders(["/w", "w"], ["/w/a[1]*{x}?", "odd"]);
            expect(resolve("", "", odd)).toEqual(["/w -a[[]1[]][*][{]x[}][?]", "/w/a[1]*{x}?"]);
        });

        it("a folder at the file system root", () => {
            expect(resolve("", "", folders(["/", "root"], ["/w/x", "x"]))).toEqual(["/ -w/x", "/w/x"]);
        });
    });
});
