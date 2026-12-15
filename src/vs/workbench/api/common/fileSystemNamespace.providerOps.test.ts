import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { MemFsProvider } from "../../../../TestUtils/memFsProviderFixture.ts";
import { createNodeExtHostDisk } from "../node/extHostDisk.ts";

import { createFileSystemNamespace, SubprocessFileSystemProviders } from "./fileSystemNamespace.ts";
import { FileSystemError, FileType, Uri } from "./vscodeTypes.ts";

// `workspace.fs` on a scheme of `registerFileSystemProvider` (#1406), upstream `ExtHostConsumerFileSystem`
// plus the main thread `FileService.move`/`copy` it delegates to.

const m = (p: string) => Uri.parse(`memfs:${p}`) as never;
const ro = (p: string) => Uri.parse(`romem:${p}`) as never;

let mem: MemFsProvider;
let romem: MemFsProvider;
let providers: SubprocessFileSystemProviders;
let wfs: ReturnType<typeof createFileSystemNamespace>;
let tmpDir: string;

function build(withCopy: boolean): void {
    mem = new MemFsProvider({ withCopy });
    romem = new MemFsProvider().seed("/docs/readme.md", "/docs/sub/deep.txt");
    providers = new SubprocessFileSystemProviders();
    providers.register("memfs", mem);
    providers.register("romem", romem, { isReadonly: true });
    wfs = createFileSystemNamespace(createNodeExtHostDisk().fs, providers);
}

async function failure(p: Thenable<unknown>): Promise<FileSystemError> {
    return await Promise.resolve(p).then(
        () => {
            throw new Error("expected a rejection");
        },
        (e: unknown) => e as FileSystemError,
    );
}

beforeEach(() => {
    build(false);
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "diode-wfs-prov-"));
});

afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe("workspace.fs on a provider scheme — readDirectory", () => {
    it("returns the provider's entries in its order", async () => {
        mem.seed("/d/b.txt", "/d/a/");
        expect(await wfs.readDirectory(m("/d"))).toEqual([
            ["b.txt", FileType.File],
            ["a", FileType.Directory],
        ]);
    });

    it("the result is not the provider's own array", async () => {
        const own: [string, FileType][] = [["x", FileType.File]];
        mem.readDirectory = () => own;
        const listed = await wfs.readDirectory(m("/"));
        listed.push(["y", FileType.File]);
        expect(own).toEqual([["x", FileType.File]]);
    });

    it("works on a read-only scheme", async () => {
        expect(await wfs.readDirectory(ro("/docs"))).toEqual([
            ["readme.md", FileType.File],
            ["sub", FileType.Directory],
        ]);
    });
});

describe("workspace.fs on a provider scheme — createDirectory", () => {
    it("creates the missing ancestors top-down", async () => {
        await wfs.createDirectory(m("/a/b/c"));
        expect(mem.tree()).toEqual(["/", "/a", "/a/b", "/a/b/c"]);
        expect(mem.calls.filter((c) => c.startsWith("createDirectory"))).toEqual([
            "createDirectory /a",
            "createDirectory /a/b",
            "createDirectory /a/b/c",
        ]);
    });

    it("an existing folder is not an error and creates nothing", async () => {
        mem.seed("/a/b/");
        await wfs.createDirectory(m("/a/b"));
        expect(mem.calls).toEqual(["stat /a/b"]);
    });

    it("stops going up at the first existing folder", async () => {
        mem.seed("/a/");
        await wfs.createDirectory(m("/a/b/c"));
        expect(mem.calls).toEqual([
            "stat /a/b/c",
            "stat /a/b",
            "stat /a",
            "createDirectory /a/b",
            "createDirectory /a/b/c",
        ]);
    });

    it("a file at the path → FileExists with upstream text", async () => {
        mem.seed("/f");
        const err = await failure(wfs.createDirectory(m("/f")));
        expect(err).toBeInstanceOf(FileSystemError);
        expect(err.code).toBe("FileExists");
        expect(err.message).toBe("Unable to create folder 'memfs:/f' that already exists but is not a directory");
    });

    it("a file at an ancestor → FileExists, nothing created", async () => {
        mem.seed("/f");
        const err = await failure(wfs.createDirectory(m("/f/sub")));
        expect(err.code).toBe("FileExists");
        expect(err.message).toContain("'memfs:/f'");
        expect(mem.tree()).toEqual(["/", "/f"]);
    });

    it("FileExists from the provider's createDirectory (a race) is tolerated", async () => {
        const original = mem.createDirectory.bind(mem);
        mem.createDirectory = (uri) => {
            original(uri);
            throw FileSystemError.FileExists(uri);
        };
        await wfs.createDirectory(m("/x/y"));
        expect(mem.tree()).toEqual(["/", "/x", "/x/y"]);
    });

    it("another error from the provider's createDirectory reaches the extension", async () => {
        mem.createDirectory = () => {
            throw FileSystemError.NoPermissions("denied");
        };
        const err = await failure(wfs.createDirectory(m("/x")));
        expect(err.code).toBe("NoPermissions");
        expect(err.message).toBe("denied");
    });

    it("an error from stat other than FileNotFound reaches the extension", async () => {
        mem.stat = () => {
            throw FileSystemError.Unavailable("offline");
        };
        const err = await failure(wfs.createDirectory(m("/x")));
        expect(err.code).toBe("Unavailable");
        expect(mem.calls).toEqual([]);
    });

    it("read-only scheme → NoPermissions, the provider is not called", async () => {
        romem.calls.length = 0;
        const err = await failure(wfs.createDirectory(ro("/new")));
        expect(err.code).toBe("NoPermissions");
        expect(err.message).toBe("Unable to modify read-only file 'romem:/new'");
        expect(romem.calls).toEqual([]);
    });
});

describe("workspace.fs on a provider scheme — writeFile", () => {
    it("creates missing parent folders, then writes with create+overwrite", async () => {
        await wfs.writeFile(m("/x/y/z.txt"), new TextEncoder().encode("zzz"));
        expect(mem.tree()).toEqual(["/", "/x", "/x/y", "/x/y/z.txt"]);
        expect(mem.read("/x/y/z.txt")).toBe("zzz");
        expect(mem.calls.at(-1)).toBe("writeFile /x/y/z.txt create=true overwrite=true");
    });

    it("two unawaited writes to one resource reach the provider one at a time, in call order", async () => {
        const log: string[] = [];
        const original = mem.writeFile.bind(mem);
        mem.writeFile = async (uri, content, options) => {
            const value = new TextDecoder().decode(content);
            log.push(`start ${value}`);
            await new Promise((r) => setTimeout(r, value === "first" ? 20 : 0));
            original(uri, content, options);
            log.push(`end ${value}`);
        };
        const first = wfs.writeFile(m("/q/f.txt"), new TextEncoder().encode("first"));
        const second = wfs.writeFile(m("/q/f.txt"), new TextEncoder().encode("second"));
        await Promise.all([first, second]);

        expect(log).toEqual(["start first", "end first", "start second", "end second"]);
        expect(mem.read("/q/f.txt")).toBe("second");
    });

    it("a failed write does not block the next one to the same resource", async () => {
        mem.seed("/dir/");
        await expect(wfs.writeFile(m("/dir"), new Uint8Array())).rejects.toMatchObject({ code: "FileIsADirectory" });
        await wfs.writeFile(m("/dir/ok.txt"), new TextEncoder().encode("ok"));
        mem.entries.delete("/dir");
        await wfs.writeFile(m("/dir"), new TextEncoder().encode("now a file"));
        expect(mem.read("/dir")).toBe("now a file");
    });

    it("read-only scheme → NoPermissions, the provider is not called", async () => {
        romem.calls.length = 0;
        await expect(wfs.writeFile(ro("/docs/readme.md"), new Uint8Array())).rejects.toMatchObject({
            code: "NoPermissions",
        });
        expect(romem.calls).toEqual([]);
    });
});

describe("workspace.fs on a provider scheme — delete", () => {
    it("recursive reaches the provider", async () => {
        mem.seed("/d/a.txt");
        await wfs.delete(m("/d"), { recursive: true });
        expect(mem.calls).toEqual(["delete /d recursive=true"]);
        expect(mem.tree()).toEqual(["/"]);
    });

    it("recursive defaults to false; the provider's refusal reaches the extension", async () => {
        mem.seed("/d/a.txt");
        const err = await failure(wfs.delete(m("/d")));
        expect(mem.calls).toEqual(["delete /d recursive=false"]);
        expect(err.code).toBe("NoPermissions");
        expect(err.message).toBe("directory is not empty");
    });

    it("missing resource → the provider's FileNotFound", async () => {
        await expect(wfs.delete(m("/nope"))).rejects.toMatchObject({ code: "FileNotFound" });
    });

    it("useTrash → refused with upstream text, code Unknown, provider not called", async () => {
        mem.seed("/t.txt");
        const err = await failure(wfs.delete(m("/t.txt"), { useTrash: true }));
        expect(err).toBeInstanceOf(FileSystemError);
        expect(err.code).toBe("Unknown");
        expect(err.message).toBe(
            "Unable to delete file 'memfs:/t.txt' via trash because provider does not support it.",
        );
        expect(mem.calls).toEqual([]);
        expect(mem.read("/t.txt")).toBeDefined();
    });

    it("useTrash: false deletes", async () => {
        mem.seed("/t.txt");
        await wfs.delete(m("/t.txt"), { useTrash: false });
        expect(mem.tree()).toEqual(["/"]);
    });

    it("read-only scheme → NoPermissions before the trash check", async () => {
        romem.calls.length = 0;
        const err = await failure(wfs.delete(ro("/docs/readme.md"), { useTrash: true }));
        expect(err.code).toBe("NoPermissions");
        expect(romem.calls).toEqual([]);
    });
});

describe("workspace.fs on a provider scheme — rename", () => {
    it("same scheme → provider.rename with overwrite false by default, missing parents created", async () => {
        mem.seed("/a.txt");
        await wfs.rename(m("/a.txt"), m("/n/e/b.txt"));
        expect(mem.calls.filter((c) => !c.startsWith("stat"))).toEqual([
            "createDirectory /n",
            "createDirectory /n/e",
            "rename /a.txt /n/e/b.txt overwrite=false",
        ]);
        expect(mem.read("/n/e/b.txt")).toBe("</a.txt>");
    });

    it("same string → nothing happens", async () => {
        mem.seed("/a.txt");
        await wfs.rename(m("/a.txt"), m("/a.txt"));
        expect(mem.calls).toEqual([]);
    });

    it("target inside the source → refused, code Unknown", async () => {
        mem.seed("/d/");
        const err = await failure(wfs.rename(m("/d"), m("/d/sub")));
        expect(err.code).toBe("Unknown");
        expect(err.message).toBe("Unable to move/copy when source 'memfs:/d' is parent of target 'memfs:/d/sub'.");
        expect(mem.calls).toEqual([]);
    });

    it("same path, other authority is not 'inside'", async () => {
        mem.seed("/d/");
        await wfs.rename(Uri.parse("memfs:/d") as never, Uri.parse("memfs://host/d/sub") as never);
        expect(mem.calls.at(-1)).toBe("rename /d /d/sub overwrite=false");
    });

    it("a sibling with the source's name as prefix is not 'inside'", async () => {
        mem.seed("/d/x.txt");
        await wfs.rename(m("/d"), m("/dd"));
        expect(mem.tree()).toEqual(["/", "/dd", "/dd/x.txt"]);
    });

    it("source with a trailing slash still sees the target inside", async () => {
        mem.seed("/d/");
        await expect(wfs.rename(m("/d/"), m("/d/sub"))).rejects.toMatchObject({
            message: "Unable to move/copy when source 'memfs:/d/' is parent of target 'memfs:/d/sub'.",
        });
    });

    it("existing target without overwrite → FileExists with upstream text, both intact", async () => {
        mem.seed("/a.txt", "/b.txt");
        const err = await failure(wfs.rename(m("/a.txt"), m("/b.txt")));
        expect(err.code).toBe("FileExists");
        expect(err.message).toBe(
            "Unable to move/copy 'memfs:/a.txt' because target 'memfs:/b.txt' already exists at destination.",
        );
        expect(mem.read("/a.txt")).toBe("</a.txt>");
        expect(mem.read("/b.txt")).toBe("</b.txt>");
    });

    it("existing target with overwrite → target deleted recursively, then renamed", async () => {
        mem.seed("/a.txt", "/b/inner.txt");
        await wfs.rename(m("/a.txt"), m("/b"), { overwrite: true });
        expect(mem.calls.filter((c) => !c.startsWith("stat"))).toEqual([
            "delete /b recursive=true",
            "rename /a.txt /b overwrite=true",
        ]);
        expect(mem.tree()).toEqual(["/", "/b"]);
        expect(mem.read("/b")).toBe("</a.txt>");
    });

    it("overwrite of a folder that contains the source → refused, code Unknown", async () => {
        mem.seed("/p/c.txt");
        const err = await failure(wfs.rename(m("/p/c.txt"), m("/p"), { overwrite: true }));
        expect(err.code).toBe("Unknown");
        expect(err.message).toBe(
            "Unable to move/copy 'memfs:/p/c.txt' into 'memfs:/p' since a file would replace the folder it is contained in.",
        );
        expect(mem.tree()).toEqual(["/", "/p", "/p/c.txt"]);
    });

    it("read-only source → NoPermissions", async () => {
        const err = await failure(wfs.rename(ro("/docs/readme.md"), m("/r.md")));
        expect(err.code).toBe("NoPermissions");
        expect(err.message).toBe("Unable to modify read-only file 'romem:/docs/readme.md'");
        expect(mem.calls).toEqual([]);
    });

    it("read-only target → NoPermissions", async () => {
        mem.seed("/a.txt");
        const err = await failure(wfs.rename(m("/a.txt"), ro("/a.txt")));
        expect(err.message).toBe("Unable to modify read-only file 'romem:/a.txt'");
        expect(mem.calls).toEqual([]);
    });

    it("read-only is checked before the same-string no-op", async () => {
        await expect(wfs.rename(ro("/docs"), ro("/docs"))).rejects.toMatchObject({ code: "NoPermissions" });
    });

    it("across provider schemes → copy then recursive delete of the source", async () => {
        const other = new MemFsProvider();
        providers.register("other", other);
        mem.seed("/d/x.txt", "/d/e/y.txt");
        await wfs.rename(m("/d"), Uri.parse("other:/moved") as never);
        expect(other.tree()).toEqual(["/", "/moved", "/moved/e", "/moved/e/y.txt", "/moved/x.txt"]);
        expect(other.read("/moved/e/y.txt")).toBe("</d/e/y.txt>");
        expect(mem.tree()).toEqual(["/"]);
        expect(mem.calls.at(-1)).toBe("delete /d recursive=true");
    });
});

describe("workspace.fs on a provider scheme — copy", () => {
    it("provider without copy → folder walked: createDirectory, readFile → writeFile", async () => {
        mem.seed("/s/a.txt", "/s/sub/b.txt", "/s/empty/");
        await wfs.copy(m("/s"), m("/t"));
        expect(mem.tree()).toEqual([
            "/",
            "/s",
            "/s/a.txt",
            "/s/empty",
            "/s/sub",
            "/s/sub/b.txt",
            "/t",
            "/t/a.txt",
            "/t/empty",
            "/t/sub",
            "/t/sub/b.txt",
        ]);
        expect(mem.read("/t/sub/b.txt")).toBe("</s/sub/b.txt>");
        expect(mem.calls).toContain("writeFile /t/a.txt create=true overwrite=true");
    });

    it("provider without copy, a single file", async () => {
        mem.seed("/a.txt");
        await wfs.copy(m("/a.txt"), m("/b.txt"));
        expect(mem.read("/b.txt")).toBe("</a.txt>");
        expect(mem.read("/a.txt")).toBe("</a.txt>");
    });

    it("provider with copy → provider.copy with overwrite", async () => {
        build(true);
        mem.seed("/s/a.txt", "/t/");
        await wfs.copy(m("/s"), m("/t"), { overwrite: true });
        expect(mem.calls.filter((c) => !c.startsWith("stat"))).toEqual([
            "delete /t recursive=true",
            "copy /s /t overwrite=true",
        ]);
        expect(mem.read("/t/a.txt")).toBe("</s/a.txt>");
    });

    it("provider with copy, overwrite false by default", async () => {
        build(true);
        mem.seed("/a.txt");
        await wfs.copy(m("/a.txt"), m("/b.txt"));
        expect(mem.calls.at(-1)).toBe("copy /a.txt /b.txt overwrite=false");
    });

    it("existing target without overwrite → FileExists", async () => {
        mem.seed("/a.txt", "/b.txt");
        await expect(wfs.copy(m("/a.txt"), m("/b.txt"))).rejects.toMatchObject({ code: "FileExists" });
    });

    it("target inside the source → refused", async () => {
        mem.seed("/d/");
        await expect(wfs.copy(m("/d"), m("/d/in"))).rejects.toMatchObject({ code: "Unknown" });
    });

    it("from a read-only scheme is allowed", async () => {
        await wfs.copy(ro("/docs"), m("/copy"));
        expect(mem.tree()).toEqual(["/", "/copy", "/copy/readme.md", "/copy/sub", "/copy/sub/deep.txt"]);
        expect(mem.read("/copy/sub/deep.txt")).toBe("</docs/sub/deep.txt>");
    });

    it("to a read-only scheme → NoPermissions", async () => {
        mem.seed("/a.txt");
        await expect(wfs.copy(m("/a.txt"), ro("/a.txt"))).rejects.toMatchObject({ code: "NoPermissions" });
    });

    it("across schemes the target's existence is checked on the target side only", async () => {
        mem.seed("/docs/readme.md");
        const other = new MemFsProvider().seed("/docs/");
        providers.register("other", other);
        await wfs.copy(m("/docs"), Uri.parse("other:/docs/inside") as never);
        expect(other.tree()).toEqual(["/", "/docs", "/docs/inside", "/docs/inside/readme.md"]);
    });
});

describe("workspace.fs between file and a provider scheme", () => {
    it("file → memfs copy: a folder tree, the source stays", async () => {
        fs.mkdirSync(path.join(tmpDir, "src", "sub"), { recursive: true });
        fs.writeFileSync(path.join(tmpDir, "src", "a.txt"), "A");
        fs.writeFileSync(path.join(tmpDir, "src", "sub", "b.txt"), "B");
        await wfs.copy(Uri.file(path.join(tmpDir, "src")) as never, m("/in/src"));
        expect(mem.tree()).toEqual(["/", "/in", "/in/src", "/in/src/a.txt", "/in/src/sub", "/in/src/sub/b.txt"]);
        expect(mem.read("/in/src/sub/b.txt")).toBe("B");
        expect(fs.existsSync(path.join(tmpDir, "src", "a.txt"))).toBe(true);
    });

    it("memfs → file rename: written to disk, the source is deleted", async () => {
        mem.seed("/d/x.txt", "/d/e/y.txt");
        const target = path.join(tmpDir, "deep", "out");
        await wfs.rename(m("/d"), Uri.file(target) as never);
        expect(fs.readFileSync(path.join(target, "e", "y.txt"), "utf8")).toBe("</d/e/y.txt>");
        expect(fs.readFileSync(path.join(target, "x.txt"), "utf8")).toBe("</d/x.txt>");
        expect(mem.tree()).toEqual(["/"]);
    });

    it("memfs → file over an existing file: overwrite replaces it, without → FileExists naming disk paths", async () => {
        mem.seed("/a.txt");
        const target = path.join(tmpDir, "t.txt");
        fs.writeFileSync(target, "old");
        const err = await failure(wfs.copy(m("/a.txt"), Uri.file(target) as never));
        expect(err.code).toBe("FileExists");
        expect(err.message).toBe(
            `Unable to move/copy 'memfs:/a.txt' because target '${target}' already exists at destination.`,
        );
        await wfs.copy(m("/a.txt"), Uri.file(target) as never, { overwrite: true });
        expect(fs.readFileSync(target, "utf8")).toBe("</a.txt>");
    });

    it("file → memfs rename deletes the disk source", async () => {
        const source = path.join(tmpDir, "f.txt");
        fs.writeFileSync(source, "disk");
        await wfs.rename(Uri.file(source) as never, m("/f.txt"));
        expect(mem.read("/f.txt")).toBe("disk");
        expect(fs.existsSync(source)).toBe(false);
    });

    it("a scheme without a provider on either side → Unavailable", async () => {
        mem.seed("/a.txt");
        await expect(wfs.copy(m("/a.txt"), Uri.parse("nofs:/a") as never)).rejects.toMatchObject({
            code: "Unavailable",
        });
        await expect(wfs.rename(Uri.parse("nofs:/a") as never, Uri.file(tmpDir) as never)).rejects.toMatchObject({
            code: "Unavailable",
        });
    });
});

describe("workspace.fs on a provider scheme — errors", () => {
    function throwing(err: unknown): void {
        mem.stat = () => {
            throw err;
        };
    }

    it("a FileSystemError from the provider is the same object", async () => {
        const own = FileSystemError.FileNotFound("gone");
        throwing(own);
        expect(await failure(wfs.stat(m("/x")))).toBe(own);
    });

    it.each([
        ["FileNotFound", "FileNotFound"],
        ["EntryNotFound", "FileNotFound"],
        ["FileExists", "FileExists"],
        ["EntryExists", "FileExists"],
        ["FileNotADirectory", "FileNotADirectory"],
        ["EntryNotADirectory", "FileNotADirectory"],
        ["FileIsADirectory", "FileIsADirectory"],
        ["EntryIsADirectory", "FileIsADirectory"],
        ["NoPermissions", "NoPermissions"],
        ["Unavailable", "Unavailable"],
    ])("an Error named %s → FileSystemError %s with the same message", async (name, code) => {
        const err = new Error("provider says no");
        err.name = name;
        throwing(err);
        const got = await failure(wfs.stat(m("/x")));
        expect(got).toBeInstanceOf(FileSystemError);
        expect(got.code).toBe(code);
        expect(got.message).toBe("provider says no");
    });

    it("any other Error → Unknown with the same message", async () => {
        throwing(new TypeError("boom"));
        const got = await failure(wfs.stat(m("/x")));
        expect(got).toBeInstanceOf(FileSystemError);
        expect(got.code).toBe("Unknown");
        expect(got.message).toBe("boom");
    });

    it("a non-Error → Unknown with its string", async () => {
        mem.readFile = () => {
            throw 42 as unknown as Error;
        };
        const got = await failure(wfs.readFile(m("/x")));
        expect(got.code).toBe("Unknown");
        expect(got.message).toBe("42");
    });

    it("errors of readDirectory and writeFile are mapped too", async () => {
        const named = (): Error => Object.assign(new Error("nf"), { name: "FileNotFound" });
        mem.readDirectory = () => {
            throw named();
        };
        mem.writeFile = () => {
            throw named();
        };
        await expect(wfs.readDirectory(m("/"))).rejects.toMatchObject({ code: "FileNotFound" });
        await expect(wfs.writeFile(m("/a"), new Uint8Array())).rejects.toMatchObject({ code: "FileNotFound" });
    });
});

describe("workspace.fs on a provider scheme — a JS provider without the methods", () => {
    function bare(): SubprocessFileSystemProviders {
        const registry = new SubprocessFileSystemProviders();
        const full = new MemFsProvider().seed("/d/a.txt");
        registry.register("bare", {
            onDidChangeFile: full.onDidChangeFile,
            watch: () => ({ dispose: () => undefined }),
            stat: (u: never) => full.stat(u),
            readFile: (u: never) => full.readFile(u),
            writeFile: (u: never, c: Uint8Array, o: never) => {
                full.writeFile(u, c, o);
            },
        } as never);
        return registry;
    }
    const b = (p: string) => Uri.parse(`bare:${p}`) as never;

    it("registers, and each missing method answers Unavailable", async () => {
        const ns = createFileSystemNamespace(createNodeExtHostDisk().fs, bare());
        await expect(ns.readDirectory(b("/d"))).rejects.toMatchObject({ code: "Unavailable" });
        await expect(ns.createDirectory(b("/new"))).rejects.toMatchObject({ code: "Unavailable" });
        await expect(ns.delete(b("/d/a.txt"))).rejects.toMatchObject({ code: "Unavailable" });
        await expect(ns.rename(b("/d/a.txt"), b("/d/b.txt"))).rejects.toMatchObject({ code: "Unavailable" });
        await expect(ns.copy(b("/d"), b("/e"))).rejects.toMatchObject({ code: "Unavailable" });
    });

    it("reading and writing into existing folders still works", async () => {
        const ns = createFileSystemNamespace(createNodeExtHostDisk().fs, bare());
        await ns.writeFile(b("/d/n.txt"), new TextEncoder().encode("n"));
        expect(new TextDecoder().decode(await ns.readFile(b("/d/n.txt")))).toBe("n");
        await ns.copy(b("/d/a.txt"), b("/d/c.txt"));
        expect(new TextDecoder().decode(await ns.readFile(b("/d/c.txt")))).toBe("</d/a.txt>");
    });
});

describe("workspace.fs between two file uris stays on the disk as before", () => {
    it("rename onto a taken target answers with the disk's own FileExists, not the provider-path text", async () => {
        const from = path.join(tmpDir, "a.txt");
        const to = path.join(tmpDir, "b.txt");
        fs.writeFileSync(from, "a");
        fs.writeFileSync(to, "b");
        const err = await failure(wfs.rename(Uri.file(from) as never, Uri.file(to) as never));
        expect(err.code).toBe("FileExists");
        expect(err.message).toBe(Uri.file(to).toString());
    });

    it("copy onto a taken target too", async () => {
        const from = path.join(tmpDir, "a.txt");
        const to = path.join(tmpDir, "b.txt");
        fs.writeFileSync(from, "a");
        fs.writeFileSync(to, "b");
        const err = await failure(wfs.copy(Uri.file(from) as never, Uri.file(to) as never));
        expect(err.message).toBe(Uri.file(to).toString());
    });

    it("delete with useTrash on file deletes (trash is ignored there, not refused)", async () => {
        const file = path.join(tmpDir, "t.txt");
        fs.writeFileSync(file, "t");
        await wfs.delete(Uri.file(file) as never, { useTrash: true });
        expect(fs.existsSync(file)).toBe(false);
    });
});

describe("workspace.fs on a provider scheme — more edges", () => {
    it("error texts show the uri unencoded, as upstream `resourceForError`", async () => {
        const err = await failure(wfs.createDirectory(ro("/new folder")));
        expect(err.message).toBe("Unable to modify read-only file 'romem:/new folder'");
    });

    it("memfs → file copy with overwrite replaces a non-empty disk folder", async () => {
        mem.seed("/a.txt");
        const target = path.join(tmpDir, "full");
        fs.mkdirSync(path.join(target, "deep"), { recursive: true });
        fs.writeFileSync(path.join(target, "deep", "x.txt"), "x");
        await wfs.copy(m("/a.txt"), Uri.file(target) as never, { overwrite: true });
        expect(fs.readFileSync(target, "utf8")).toBe("</a.txt>");
    });

    it("an equal path with another query is not 'inside' the source: the target exists → FileExists", async () => {
        mem.seed("/d/");
        const err = await failure(wfs.rename(m("/d"), Uri.parse("memfs:/d?v=1") as never));
        expect(err.code).toBe("FileExists");
        expect(err.message).toContain("already exists at destination");
    });

    it("writeFile on file creates parents and writes, through the same path as a provider", async () => {
        const target = path.join(tmpDir, "p", "q", "w.txt");
        await wfs.writeFile(Uri.file(target) as never, new TextEncoder().encode("w"));
        expect(fs.readFileSync(target, "utf8")).toBe("w");
    });
});
