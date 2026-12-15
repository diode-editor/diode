import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { MemFsProvider } from "../../../../TestUtils/memFsProviderFixture.ts";
import { createNodeExtHostDisk } from "../node/extHostDisk.ts";

import { createFileSystemNamespace, SubprocessFileSystemProviders } from "./fileSystemNamespace.ts";
import { FileSystemError, FileType, Uri } from "./vscodeTypes.ts";

// Edges of `workspace.fs` on a provider scheme (#1406) seen from an extension: async providers,
// symlink-typed entries, non-ASCII names, binary content, error mapping on every method.

const m = (p: string) => Uri.parse(`memfs:${p}`) as never;

let mem: MemFsProvider;
let providers: SubprocessFileSystemProviders;
let wfs: ReturnType<typeof createFileSystemNamespace>;
let tmpDir: string;

async function failure(p: Thenable<unknown>): Promise<FileSystemError> {
    return await Promise.resolve(p).then(
        () => {
            throw new Error("expected a rejection");
        },
        (e: unknown) => e as FileSystemError,
    );
}

/** Wraps every provider method so it answers asynchronously, like most real providers. */
function asyncified(p: MemFsProvider): MemFsProvider {
    for (const k of [
        "stat",
        "readDirectory",
        "createDirectory",
        "readFile",
        "writeFile",
        "delete",
        "rename",
    ] as const) {
        const own = (p[k] as (...a: unknown[]) => unknown).bind(p);
        (p as unknown as Record<string, unknown>)[k] = async (...a: unknown[]) => {
            await new Promise((r) => setTimeout(r, 1));
            return own(...a);
        };
    }
    return p;
}

beforeEach(() => {
    mem = new MemFsProvider();
    providers = new SubprocessFileSystemProviders();
    providers.register("memfs", mem);
    wfs = createFileSystemNamespace(createNodeExtHostDisk().fs, providers);
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "diode-wfs-edges-"));
});

afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe("workspace.fs on an async provider", () => {
    it("the whole chain works when every provider method returns a promise", async () => {
        asyncified(mem);
        await wfs.createDirectory(m("/p/src"));
        await wfs.writeFile(m("/p/src/a.txt"), new TextEncoder().encode("A"));
        await wfs.copy(m("/p/src"), m("/q/src"));
        await wfs.rename(m("/p"), m("/r"));
        await wfs.delete(m("/r"), { recursive: true });
        expect(mem.tree()).toEqual(["/", "/q", "/q/src", "/q/src/a.txt"]);
        expect(mem.read("/q/src/a.txt")).toBe("A");
    });

    it("a rejected promise from the provider is mapped like a thrown error", async () => {
        mem.readFile = async () => {
            const e = new Error("gone");
            e.name = "FileNotFound";
            throw e;
        };
        const err = await failure(wfs.readFile(m("/x")));
        expect(err).toBeInstanceOf(FileSystemError);
        expect(err.code).toBe("FileNotFound");
    });

    it("two unawaited writes keep call order even when the first one is slower", async () => {
        const order: string[] = [];
        const own = mem.writeFile.bind(mem);
        let first = true;
        mem.writeFile = async (uri, content, opts) => {
            const label = new TextDecoder().decode(content);
            if (first) {
                first = false;
                await new Promise((r) => setTimeout(r, 30));
            }
            order.push(label);
            own(uri, content, opts);
        };
        const a = wfs.writeFile(m("/f.txt"), new TextEncoder().encode("one"));
        const b = wfs.writeFile(m("/f.txt"), new TextEncoder().encode("two"));
        await Promise.all([a, b]);
        expect(order).toEqual(["one", "two"]);
        expect(mem.read("/f.txt")).toBe("two");
    });
});

describe("workspace.fs on a provider scheme — symlink-typed entries", () => {
    it("createDirectory under a folder whose stat type is Directory|SymbolicLink creates the child", async () => {
        mem.seed("/link/");
        const own = mem.stat.bind(mem);
        mem.stat = (uri) => {
            const s = own(uri);
            return uri.path === "/link" ? { ...s, type: FileType.Directory | FileType.SymbolicLink } : s;
        };
        await wfs.createDirectory(m("/link/child"));
        expect(mem.tree()).toContain("/link/child");
    });

    it("writeFile under a symlinked folder writes the file", async () => {
        mem.seed("/link/");
        const own = mem.stat.bind(mem);
        mem.stat = (uri) => {
            const s = own(uri);
            return uri.path === "/link" ? { ...s, type: FileType.Directory | FileType.SymbolicLink } : s;
        };
        await wfs.writeFile(m("/link/f.txt"), new TextEncoder().encode("x"));
        expect(mem.read("/link/f.txt")).toBe("x");
    });

    it("copy to disk walks a child folder listed as Directory|SymbolicLink as a folder", async () => {
        mem.seed("/src/linked/inner.txt", "/src/plain.txt");
        const ownList = mem.readDirectory.bind(mem);
        mem.readDirectory = (uri) =>
            ownList(uri).map(([n, t]): [string, FileType] =>
                uri.path === "/src" && n === "linked" ? [n, FileType.Directory | FileType.SymbolicLink] : [n, t],
            );
        const target = Uri.file(path.join(tmpDir, "out")) as never;
        await wfs.copy(m("/src"), target);
        expect(fs.readFileSync(path.join(tmpDir, "out", "linked", "inner.txt"), "utf8")).toBe(
            "</src/linked/inner.txt>",
        );
        expect(fs.readFileSync(path.join(tmpDir, "out", "plain.txt"), "utf8")).toBe("</src/plain.txt>");
    });

    it("copy from disk follows a symlink to a file", async () => {
        const src = path.join(tmpDir, "src");
        fs.mkdirSync(src);
        fs.writeFileSync(path.join(src, "f.txt"), "F");
        fs.symlinkSync(path.join(src, "f.txt"), path.join(src, "filelink"));
        await wfs.copy(Uri.file(src) as never, m("/in"));
        expect(mem.read("/in/filelink")).toBe("F");
    });

    it("copy from disk walks a symlink to a folder as a folder, like upstream FileService.copy", async () => {
        const src = path.join(tmpDir, "src");
        fs.mkdirSync(path.join(src, "real"), { recursive: true });
        fs.writeFileSync(path.join(src, "real", "r.txt"), "R");
        fs.symlinkSync(path.join(src, "real"), path.join(src, "dirlink"));
        await wfs.copy(Uri.file(src) as never, m("/in"));
        expect(mem.read("/in/real/r.txt")).toBe("R");
        expect(mem.read("/in/dirlink/r.txt")).toBe("R");
    });
});

describe("workspace.fs between file and a provider scheme — names and bytes", () => {
    const names = [
        "\u0444\u0430\u0439\u043b \u00fc.txt",
        "with space.txt",
        "hash#1.txt",
        "pct%20.txt",
        "emoji-😀.txt",
        "q?.txt",
    ];

    it("file → memfs copy keeps non-ASCII and URI-special names", async () => {
        const src = path.join(tmpDir, "src");
        fs.mkdirSync(src);
        for (const n of names) fs.writeFileSync(path.join(src, n), n);
        await wfs.copy(Uri.file(src) as never, m("/in"));
        for (const n of names) expect(mem.read(`/in/${n}`)).toBe(n);
    });

    it("memfs → file copy keeps non-ASCII and URI-special names", async () => {
        mem.seed(...names.map((n) => `/out/${n}`));
        await wfs.copy(m("/out"), Uri.file(path.join(tmpDir, "dst")) as never);
        expect(fs.readdirSync(path.join(tmpDir, "dst")).sort()).toEqual([...names].sort());
    });

    it("binary bytes survive file → memfs → file", async () => {
        const bytes = Uint8Array.from({ length: 512 }, (_, i) => (i * 37) & 0xff);
        fs.writeFileSync(path.join(tmpDir, "b.bin"), bytes);
        await wfs.copy(Uri.file(path.join(tmpDir, "b.bin")) as never, m("/b.bin"));
        await wfs.rename(m("/b.bin"), Uri.file(path.join(tmpDir, "back.bin")) as never);
        expect([...fs.readFileSync(path.join(tmpDir, "back.bin"))]).toEqual([...bytes]);
    });

    it("an empty folder is copied across schemes as an empty folder", async () => {
        fs.mkdirSync(path.join(tmpDir, "empty"));
        await wfs.copy(Uri.file(path.join(tmpDir, "empty")) as never, m("/e"));
        expect(await wfs.stat(m("/e"))).toMatchObject({ type: FileType.Directory });
        expect(await wfs.readDirectory(m("/e"))).toEqual([]);
    });
});

describe("workspace.fs on a provider scheme — error mapping on every method", () => {
    const named = (name: string) => {
        const e = new Error("boom");
        e.name = name;
        return e;
    };
    const calls: [string, () => Thenable<unknown>][] = [
        ["stat", () => wfs.stat(m("/a"))],
        ["readFile", () => wfs.readFile(m("/a"))],
        ["readDirectory", () => wfs.readDirectory(m("/a"))],
        ["createDirectory", () => wfs.createDirectory(m("/a"))],
        ["delete", () => wfs.delete(m("/a"))],
    ];
    const methods = ["stat", "readFile", "readDirectory", "createDirectory", "delete"] as const;

    for (const [name, call] of calls) {
        it(`${name}: Error named FileNotADirectory → that code, plain Error → Unknown, string → Unknown`, async () => {
            mem.seed("/a/");
            for (const k of methods) {
                (mem as unknown as Record<string, unknown>)[k] = () => {
                    throw named("FileNotADirectory");
                };
            }
            const e1 = await failure(call());
            expect(e1).toBeInstanceOf(FileSystemError);
            expect(e1.code).toBe("FileNotADirectory");
            expect(e1.message).toContain("boom");

            for (const k of methods) {
                (mem as unknown as Record<string, unknown>)[k] = () => {
                    throw new Error("plain");
                };
            }
            const e2 = await failure(call());
            expect(e2).toBeInstanceOf(FileSystemError);
            expect(e2.code).toBe("Unknown");
            expect(e2.message).toContain("plain");

            for (const k of methods) {
                (mem as unknown as Record<string, unknown>)[k] = () => {
                    // eslint-disable-next-line @typescript-eslint/only-throw-error -- a provider throwing a non-Error is the case under test
                    throw "str";
                };
            }
            const e3 = await failure(call());
            expect(e3).toBeInstanceOf(FileSystemError);
            expect(e3.code).toBe("Unknown");
        });
    }
});
