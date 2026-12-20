import { describe, expect, it } from "vitest";

import { createNodeExtHostDisk } from "../node/extHostDisk.ts";

import { createFileSystemNamespace, SubprocessFileSystemProviders } from "./fileSystemNamespace.ts";
import { FileType, Uri } from "./vscodeTypes.ts";

const memfs = (path: string) => Uri.parse(`memfs:${path}`) as never;

function provider(text: string) {
    return {
        onDidChangeFile: () => ({ dispose: () => undefined }),
        stat: () => ({ type: FileType.File, ctime: 0, mtime: 0, size: text.length }),
        readFile: () => new TextEncoder().encode(text),
        writeFile: () => undefined,
        delete: () => undefined,
    } as never;
}

/** The activator records each scheme and, for the schemes in `brings`, registers a provider as the activation would. */
function setup(brings: readonly string[] = ["memfs"]) {
    const providers = new SubprocessFileSystemProviders();
    const asked: string[] = [];
    const ns = createFileSystemNamespace(createNodeExtHostDisk().fs, providers, async (scheme) => {
        asked.push(scheme);
        await Promise.resolve();
        if (brings.includes(scheme)) providers.register(scheme, provider(`from ${scheme}`));
    });
    return { ns, providers, asked };
}

const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

describe("FileSystemNamespace — a scheme without a provider activates onFileSystem:<scheme> [api:workspace.fs]", () => {
    it("readFile asks for the scheme's activation, then reads from the provider it brought", async () => {
        const { ns, asked } = setup();

        expect(text(await ns.readFile(memfs("/a.txt")))).toBe("from memfs");
        expect(asked).toEqual(["memfs"]);
    });

    it("an activation that brings no provider is Unavailable", async () => {
        const { ns, asked } = setup([]);

        await expect(ns.stat(memfs("/a.txt"))).rejects.toMatchObject({ code: "Unavailable" });
        expect(asked).toEqual(["memfs"]);
    });

    it("a failed activation is Unavailable, not its own error", async () => {
        const ns = createFileSystemNamespace(createNodeExtHostDisk().fs, new SubprocessFileSystemProviders(), () =>
            Promise.reject(new Error("extension host is not running")),
        );

        await expect(ns.writeFile(memfs("/a.txt"), new Uint8Array())).rejects.toMatchObject({ code: "Unavailable" });
    });

    it("a registered scheme and file ask for nothing", async () => {
        const { ns, providers, asked } = setup();
        providers.register("memfs", provider("already"));

        expect(text(await ns.readFile(memfs("/a.txt")))).toBe("already");
        await ns.stat(Uri.file(process.cwd()) as never);
        expect(asked).toEqual([]);
    });

    it("copy across schemes activates each scheme without a provider", async () => {
        const { ns, asked } = setup(["memfs", "other"]);

        await ns.copy(memfs("/a.txt"), Uri.parse("other:/b.txt") as never, { overwrite: true });
        expect(asked).toEqual(["memfs", "other"]);
    });

    it("isWritableFileSystem is synchronous and activates nothing", () => {
        const { ns, asked } = setup();

        expect(ns.isWritableFileSystem("memfs")).toBeUndefined();
        expect(asked).toEqual([]);
    });
});
