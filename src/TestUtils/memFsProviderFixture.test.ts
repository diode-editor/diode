import { describe, expect, it } from "vitest";

import { FileType, Uri } from "../vs/workbench/api/common/vscodeTypes.ts";

import { MemFsProvider } from "./memFsProviderFixture.ts";

// The fixture's own contract checks: workspace.fs guards most of them before reaching a provider, so the
// namespace tests never hit them, yet a fixture that silently accepted a broken call would hide a bug there.

const u = (p: string) => Uri.parse(`memfs:${p}`) as never;
const bytes = (s: string) => new TextEncoder().encode(s);

describe("MemFsProvider", () => {
    it("lists the root and refuses to list a file", () => {
        const mem = new MemFsProvider().seed("/a.txt", "/d/");
        expect(mem.readDirectory(u("/")).sort()).toEqual([
            ["a.txt", FileType.File],
            ["d", FileType.Directory],
        ]);
        expect(() => mem.readDirectory(u("/a.txt"))).toThrow(expect.objectContaining({ code: "FileNotADirectory" }));
    });

    it("refuses to create an existing folder or one without a parent", () => {
        const mem = new MemFsProvider().seed("/d/");
        expect(() => mem.createDirectory(u("/d"))).toThrow(expect.objectContaining({ code: "FileExists" }));
        expect(() => mem.createDirectory(u("/x/y"))).toThrow(expect.objectContaining({ code: "FileNotFound" }));
    });

    it("reads files only, read() of a folder is undefined", () => {
        const mem = new MemFsProvider().seed("/d/");
        expect(() => mem.readFile(u("/d"))).toThrow(expect.objectContaining({ code: "FileIsADirectory" }));
        expect(mem.read("/d")).toBeUndefined();
    });

    it("honours create and overwrite on writeFile", () => {
        const mem = new MemFsProvider().seed("/a.txt");
        const write = (p: string, create: boolean, overwrite: boolean) =>
            mem.writeFile(u(p), bytes("x"), { create, overwrite });
        expect(() => write("/new.txt", false, true)).toThrow(expect.objectContaining({ code: "FileNotFound" }));
        expect(() => write("/a.txt", true, false)).toThrow(expect.objectContaining({ code: "FileExists" }));
        write("/a.txt", false, true);
        expect(mem.read("/a.txt")).toBe("x");
    });

    it("renames onto an existing target only with overwrite", () => {
        const mem = new MemFsProvider().seed("/a.txt", "/b.txt");
        expect(() => mem.rename(u("/a.txt"), u("/b.txt"), { overwrite: false })).toThrow(
            expect.objectContaining({ code: "FileExists" }),
        );
        mem.rename(u("/a.txt"), u("/b.txt"), { overwrite: true });
        expect(mem.tree()).toEqual(["/", "/b.txt"]);
        expect(mem.read("/b.txt")).toBe("</a.txt>");
    });

    it("onDidChangeFile subscribes to nothing", () => {
        const mem = new MemFsProvider();
        expect(() => mem.onDidChangeFile(() => undefined).dispose()).not.toThrow();
    });
});
