import { beforeEach, describe, expect, it } from "vitest";

import { MemFsProvider, slowFirstWrite } from "../../../../TestUtils/memFsProviderFixture.ts";
import { createNodeExtHostDisk } from "../node/extHostDisk.ts";

import { createFileSystemNamespace, SubprocessFileSystemProviders } from "./fileSystemNamespace.ts";
import { Uri } from "./vscodeTypes.ts";

// `isCaseSensitive` of `registerFileSystemProvider` in `workspace.fs` (#1501), upstream
// `FileService.doValidateMoveCopy` and its `providerExtUri`. Absent means case-insensitive.

const m = (p: string) => Uri.parse(`memfs:${p}`) as never;
const bytes = (s: string) => new TextEncoder().encode(s);

let mem: MemFsProvider;
let providers: SubprocessFileSystemProviders;
let wfs: ReturnType<typeof createFileSystemNamespace>;

function build(options?: { readonly isCaseSensitive?: boolean }, withCopy = false): void {
    mem = new MemFsProvider({ ignoreCase: options?.isCaseSensitive !== true, withCopy });
    providers = new SubprocessFileSystemProviders();
    providers.register("memfs", mem, options);
    wfs = createFileSystemNamespace(createNodeExtHostDisk().fs, providers);
}

describe("workspace.fs on a case-insensitive provider [api:workspace.fs] [api:workspace.registerFileSystemProvider]", () => {
    beforeEach(() => {
        build();
    });

    it.each([false, true])(
        "[api:FileSystem.rename] a case-only rename goes straight to the provider, overwrite=%s",
        async (overwrite) => {
            mem.seed("/a.txt");
            await wfs.rename(m("/a.txt"), m("/A.txt"), { overwrite });
            expect((await wfs.readDirectory(m("/"))).map(([name]) => name)).toEqual(["A.txt"]);
            expect(mem.read("/A.txt")).toBe("</a.txt>");
            expect(mem.calls).toEqual([`rename /a.txt /A.txt overwrite=${overwrite}`, "readDirectory /"]);
        },
    );

    it.each([undefined, { isCaseSensitive: false }])(
        "[api:FileSystem.copy] a case-only copy is refused with upstream text, the provider is not called (options %o)",
        async (options) => {
            build(options);
            mem.seed("/A.txt");
            await expect(wfs.copy(m("/A.txt"), m("/a.txt"), { overwrite: true })).rejects.toMatchObject({
                code: "Unknown",
                message:
                    "Unable to copy when source 'memfs:/A.txt' is same as target 'memfs:/a.txt' with different path case on a case insensitive file system",
            });
            expect(mem.calls).toEqual([]);
        },
    );

    it("[api:FileSystem.rename] a folder with a trailing slash is renamed by case, not taken for its own parent", async () => {
        mem.seed("/dir/x.txt");
        mem.rename = (source, target) => void mem.calls.push(`rename ${source.path} ${target.path}`);
        await wfs.rename(m("/dir/"), m("/Dir/"));
        expect(mem.calls).toEqual(["rename /dir/ /Dir/"]);
    });

    it("[api:FileSystem.copy] [api:FileSystem.rename] a folder into itself by another case is refused", async () => {
        mem.seed("/Dir/x.txt");
        const refusal = {
            code: "Unknown",
            message: "Unable to move/copy when source 'memfs:/Dir' is parent of target 'memfs:/dir/sub'.",
        };
        await expect(wfs.copy(m("/Dir"), m("/dir/sub"))).rejects.toMatchObject(refusal);
        await expect(wfs.rename(m("/Dir"), m("/dir/sub"))).rejects.toMatchObject(refusal);
        expect(mem.calls).toEqual([]);
    });

    it("[api:FileSystem.rename] overwriting the source's own folder by another case is refused, nothing deleted", async () => {
        mem.seed("/Dir/x.txt");
        await expect(wfs.rename(m("/Dir/x.txt"), m("/dir"), { overwrite: true })).rejects.toMatchObject({
            message:
                "Unable to move/copy 'memfs:/Dir/x.txt' into 'memfs:/dir' since a file would replace the folder it is contained in.",
        });
        expect(mem.tree()).toEqual(["/", "/Dir", "/Dir/x.txt"]);
    });

    it("[api:FileSystem.rename] another resource still gives FileExists, and overwrite replaces it", async () => {
        mem.seed("/a.txt", "/b.txt");
        await expect(wfs.rename(m("/a.txt"), m("/B.txt"))).rejects.toMatchObject({ code: "FileExists" });
        await wfs.rename(m("/a.txt"), m("/B.txt"), { overwrite: true });
        expect(mem.tree()).toEqual(["/", "/B.txt"]);
        expect(mem.read("/B.txt")).toBe("</a.txt>");
    });

    it("[api:FileSystem.writeFile] unawaited writes to a.txt and A.txt keep call order", async () => {
        const finished = slowFirstWrite(mem);
        await Promise.all([wfs.writeFile(m("/a.txt"), bytes("one")), wfs.writeFile(m("/A.txt"), bytes("two"))]);
        expect(finished).toEqual(["one", "two"]);
        expect(mem.read("/a.txt")).toBe("two");
    });

    it("[api:FileSystem.copy] ß and ss are two names: paths compare lowercased, as upstream, not uppercased", async () => {
        mem.seed("/straße.txt");
        await wfs.copy(m("/straße.txt"), m("/strasse.txt"));
        expect(mem.read("/strasse.txt")).toBe("</straße.txt>");
    });

    it("[api:FileSystem.copy] between two schemes the case is not compared", async () => {
        const other = new MemFsProvider({ ignoreCase: true });
        providers.register("other", other);
        mem.seed("/a.txt");
        await wfs.copy(m("/a.txt"), Uri.parse("other:/A.txt") as never);
        expect(other.read("/A.txt")).toBe("</a.txt>");
    });
});

describe("workspace.fs on a provider with isCaseSensitive: true [api:workspace.fs] [api:workspace.registerFileSystemProvider]", () => {
    beforeEach(() => {
        build({ isCaseSensitive: true });
    });

    it("[api:FileSystem.rename] a.txt and A.txt are two files: FileExists, overwrite deletes the target", async () => {
        mem.seed("/a.txt", "/A.txt");
        await expect(wfs.rename(m("/a.txt"), m("/A.txt"))).rejects.toMatchObject({ code: "FileExists" });
        mem.calls.length = 0;
        await wfs.rename(m("/a.txt"), m("/A.txt"), { overwrite: true });
        expect(mem.calls).toContain("delete /A.txt recursive=true");
        expect(mem.read("/A.txt")).toBe("</a.txt>");
    });

    it("[api:FileSystem.copy] a copy by case and into a folder of another case works", async () => {
        build({ isCaseSensitive: true }, true);
        mem.seed("/a.txt", "/Dir/x.txt");
        await wfs.copy(m("/a.txt"), m("/A.txt"));
        await wfs.copy(m("/Dir"), m("/dir/sub"));
        expect(mem.tree()).toEqual([
            "/",
            "/A.txt",
            "/Dir",
            "/Dir/x.txt",
            "/a.txt",
            "/dir",
            "/dir/sub",
            "/dir/sub/x.txt",
        ]);
    });

    it("[api:FileSystem.writeFile] writes to a.txt and A.txt don't wait for each other", async () => {
        const finished = slowFirstWrite(mem);
        await Promise.all([wfs.writeFile(m("/a.txt"), bytes("one")), wfs.writeFile(m("/A.txt"), bytes("two"))]);
        expect(finished).toEqual(["two", "one"]);
    });

    it("the flag goes away with the registration", async () => {
        providers = new SubprocessFileSystemProviders();
        providers.register("memfs", mem, { isCaseSensitive: true }).dispose();
        providers.register("memfs", mem);
        wfs = createFileSystemNamespace(createNodeExtHostDisk().fs, providers);
        await expect(wfs.copy(m("/a.txt"), m("/A.txt"))).rejects.toThrow("different path case");
    });
});
