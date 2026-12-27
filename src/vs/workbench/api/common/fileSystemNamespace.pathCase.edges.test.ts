import { beforeEach, describe, expect, it } from "vitest";

import { MemFsProvider, slowFirstWrite } from "../../../../TestUtils/memFsProviderFixture.ts";
import { createNodeExtHostDisk } from "../node/extHostDisk.ts";

import { createFileSystemNamespace, SubprocessFileSystemProviders } from "./fileSystemNamespace.ts";
import { Uri } from "./vscodeTypes.ts";

// Edges of `isCaseSensitive` in `workspace.fs` (#1501): what counts as "the same resource with a different
// path case" by upstream `extUriIgnorePathCase` (path without case, authority without case, query and
// fragment as they are), and what the refusals leave behind.

const uri = (s: string) => Uri.parse(s) as never;
const m = (p: string) => Uri.from({ scheme: "memfs", path: p }) as never;
const bytes = (s: string) => new TextEncoder().encode(s);
const DIFFERENT_CASE = "with different path case on a case insensitive file system";

let mem: MemFsProvider;
let providers: SubprocessFileSystemProviders;
let wfs: ReturnType<typeof createFileSystemNamespace>;

function build(options?: { readonly isCaseSensitive?: boolean; readonly isReadonly?: boolean }): void {
    mem = new MemFsProvider({ ignoreCase: options?.isCaseSensitive !== true });
    providers = new SubprocessFileSystemProviders();
    providers.register("memfs", mem, options);
    wfs = createFileSystemNamespace(createNodeExtHostDisk().fs, providers);
}

beforeEach(() => {
    build();
});

describe("workspace.fs on a case-insensitive provider, edges [api:workspace.fs]", () => {
    it.each([undefined, { isCaseSensitive: true }])(
        "[api:FileSystem.rename] [api:FileSystem.copy] the very same uri is a no-op (options %o)",
        async (options) => {
            build(options);
            mem.seed("/a.txt");
            await wfs.copy(m("/a.txt"), m("/a.txt"));
            await wfs.rename(m("/a.txt"), m("/a.txt"), { overwrite: true });
            expect(mem.read("/a.txt")).toBe("</a.txt>");
        },
    );

    it.each([
        ["\u0444\u0430\u0439\u043b.txt", "\u0424\u0410\u0419\u041b.txt"],
        ["\u00fcber.txt", "\u00dcBER.txt"],
        ["with space #1 50%.txt", "With Space #1 50%.txt"],
        ["q?.txt", "Q?.txt"],
    ])("[api:FileSystem.rename] %s is renamed to %s, and a copy is refused", async (from, to) => {
        mem.seed(`/${from}`);
        await expect(wfs.copy(m(`/${from}`), m(`/${to}`))).rejects.toThrow(DIFFERENT_CASE);
        await wfs.rename(m(`/${from}`), m(`/${to}`));
        expect(await wfs.readDirectory(m("/"))).toEqual([[to, 1]]);
        expect(mem.read(`/${to}`)).toBe(`</${from}>`);
    });

    it("[api:FileSystem.rename] a folder renamed by case keeps its children", async () => {
        mem.seed("/dir/sub/x.txt", "/dir/y.txt");
        await wfs.rename(m("/dir"), m("/DIR"), { overwrite: true });
        expect(mem.tree()).toEqual(["/", "/DIR", "/DIR/sub", "/DIR/sub/x.txt", "/DIR/y.txt"]);
    });

    it("[api:FileSystem.rename] case of a parent folder only: the file is not lost", async () => {
        mem.seed("/Dir/a.txt");
        await wfs.rename(m("/Dir/a.txt"), m("/dir/a.txt"), { overwrite: true });
        expect(new TextDecoder().decode(await wfs.readFile(m("/dir/a.txt")))).toBe("</Dir/a.txt>");
    });

    it("[api:FileSystem.rename] [api:FileSystem.copy] a name that only starts alike is another resource", async () => {
        mem.seed("/Dir/x.txt");
        await wfs.copy(m("/Dir"), m("/directory"));
        await wfs.rename(m("/Dir"), m("/dir2"));
        expect(mem.read("/directory/x.txt")).toBe("</Dir/x.txt>");
        expect(mem.read("/dir2/x.txt")).toBe("</Dir/x.txt>");
    });

    it("[api:FileSystem.rename] a missing source of a case-only rename gives FileNotFound", async () => {
        await expect(wfs.rename(m("/no.txt"), m("/NO.txt"))).rejects.toMatchObject({ code: "FileNotFound" });
        expect(mem.tree()).toEqual(["/"]);
    });

    it("[api:FileSystem.rename] [api:FileSystem.copy] a read-only provider answers NoPermissions", async () => {
        build({ isReadonly: true });
        mem.seed("/a.txt");
        await expect(wfs.rename(m("/a.txt"), m("/A.txt"))).rejects.toMatchObject({ code: "NoPermissions" });
        await expect(wfs.copy(m("/a.txt"), m("/A.txt"))).rejects.toMatchObject({ code: "NoPermissions" });
        expect(mem.read("/a.txt")).toBe("</a.txt>");
    });

    it("[api:FileSystem.copy] the folder of the source by another case: FileExists, with overwrite refused", async () => {
        mem.seed("/Dir/x.txt");
        await expect(wfs.copy(m("/Dir/x.txt"), m("/DIR"))).rejects.toMatchObject({ code: "FileExists" });
        await expect(wfs.copy(m("/Dir/x.txt"), m("/DIR"), { overwrite: true })).rejects.toThrow(
            "since a file would replace the folder it is contained in",
        );
        expect(mem.tree()).toEqual(["/", "/Dir", "/Dir/x.txt"]);
    });

    it("[api:FileSystem.rename] a trailing slash on one side never deletes the folder", async () => {
        mem.seed("/dir/x.txt");
        await expect(wfs.rename(m("/dir"), m("/Dir/"), { overwrite: true })).rejects.toThrow("is parent of target");
        await expect(wfs.rename(m("/dir/"), m("/Dir"), { overwrite: true })).rejects.toThrow(
            "would replace the folder",
        );
        expect(mem.read("/dir/x.txt")).toBe("</dir/x.txt>");
    });

    it("[api:FileSystem.copy] authority compares without case, query and fragment do not make one resource", async () => {
        mem.seed("/a.txt");
        await expect(wfs.copy(uri("memfs://HOST/a.txt"), uri("memfs://host/A.txt"))).rejects.toThrow(DIFFERENT_CASE);
        for (const [a, b] of [
            ["memfs://one/a.txt", "memfs://two/A.txt"],
            ["memfs:/a.txt?one", "memfs:/A.txt?two"],
            ["memfs:/a.txt#one", "memfs:/A.txt#two"],
        ]) {
            // The fixture ignores everything but the path, so the target "exists": not refused as the same one.
            await expect(wfs.copy(uri(a), uri(b))).rejects.toMatchObject({ code: "FileExists" });
        }
    });

    it("[api:FileSystem.writeFile] a folder of another case is the same queue, a failed write does not block it", async () => {
        mem.seed("/Dir/");
        const finished = slowFirstWrite(mem);
        await Promise.all([
            wfs.writeFile(m("/Dir/a.txt"), bytes("one")),
            wfs.writeFile(m("/dir/A.TXT"), bytes("two")),
            wfs.writeFile(m("/DIR/a.txt"), bytes("three")),
        ]);
        expect(finished).toEqual(["one", "two", "three"]);

        const own = mem.writeFile.bind(mem);
        mem.writeFile = async () => {
            mem.writeFile = own;
            throw new Error("disk full");
        };
        const failed = wfs.writeFile(m("/Dir/a.txt"), bytes("four"));
        const next = wfs.writeFile(m("/dir/A.txt"), bytes("five"));
        await expect(failed).rejects.toThrow("disk full");
        await next;
        expect(new TextDecoder().decode(await wfs.readFile(m("/Dir/a.txt")))).toBe("five");
    });

    it("[api:workspace.registerFileSystemProvider] each scheme keeps its own flag", async () => {
        const strict = new MemFsProvider().seed("/a.txt");
        providers.register("strict", strict, { isCaseSensitive: true });
        mem.seed("/a.txt");
        await wfs.copy(uri("strict:/a.txt"), uri("strict:/A.txt"));
        expect(strict.tree()).toEqual(["/", "/A.txt", "/a.txt"]);
        await expect(wfs.copy(m("/a.txt"), m("/A.txt"))).rejects.toThrow(DIFFERENT_CASE);
    });
});
