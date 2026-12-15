import { describe, expect, it } from "vitest";

import { FileType, Uri } from "../vs/workbench/api/common/vscodeTypes.ts";

import { MemFsProvider } from "./memFsProviderFixture.ts";

// The fixture's own contract checks: workspace.fs guards most of them before reaching a provider, so the
// namespace tests never hit them, yet a fixture that silently accepted a broken call would hide a bug there.

const u = (p: string) => Uri.parse(`memfs:${p}`) as never;
const bytes = (s: string) => new TextEncoder().encode(s);

function codeOf(call: () => void): string | undefined {
    try {
        call();
    } catch (err) {
        return (err as { code?: string }).code;
    }
    return undefined;
}

describe("MemFsProvider", () => {
    it("lists the root and refuses to list a file", () => {
        const mem = new MemFsProvider().seed("/a.txt", "/d/");
        expect(mem.readDirectory(u("/")).sort()).toEqual([
            ["a.txt", FileType.File],
            ["d", FileType.Directory],
        ]);
        expect(
            codeOf(() => {
                mem.readDirectory(u("/a.txt"));
            }),
        ).toBe("FileNotADirectory");
    });

    it("refuses to create an existing folder or one without a parent", () => {
        const mem = new MemFsProvider().seed("/d/");
        expect(
            codeOf(() => {
                mem.createDirectory(u("/d"));
            }),
        ).toBe("FileExists");
        expect(
            codeOf(() => {
                mem.createDirectory(u("/x/y"));
            }),
        ).toBe("FileNotFound");
    });

    it("reads files only, read() of a folder is undefined", () => {
        const mem = new MemFsProvider().seed("/d/");
        expect(
            codeOf(() => {
                mem.readFile(u("/d"));
            }),
        ).toBe("FileIsADirectory");
        expect(mem.read("/d")).toBeUndefined();
    });

    it("honours create and overwrite on writeFile", () => {
        const mem = new MemFsProvider().seed("/a.txt");
        const write = (p: string, create: boolean, overwrite: boolean) =>
            mem.writeFile(u(p), bytes("x"), { create, overwrite });
        expect(
            codeOf(() => {
                write("/new.txt", false, true);
            }),
        ).toBe("FileNotFound");
        expect(
            codeOf(() => {
                write("/a.txt", true, false);
            }),
        ).toBe("FileExists");
        write("/a.txt", false, true);
        expect(mem.read("/a.txt")).toBe("x");
    });

    it("renames onto an existing target only with overwrite", () => {
        const mem = new MemFsProvider().seed("/a.txt", "/b.txt");
        expect(
            codeOf(() => {
                mem.rename(u("/a.txt"), u("/b.txt"), { overwrite: false });
            }),
        ).toBe("FileExists");
        mem.rename(u("/a.txt"), u("/b.txt"), { overwrite: true });
        expect(mem.tree()).toEqual(["/", "/b.txt"]);
        expect(mem.read("/b.txt")).toBe("</a.txt>");
    });

    it("onDidChangeFile subscribes to nothing", () => {
        const mem = new MemFsProvider();
        const subscription = mem.onDidChangeFile(() => undefined);
        expect(() => {
            subscription.dispose();
        }).not.toThrow();
    });
});
