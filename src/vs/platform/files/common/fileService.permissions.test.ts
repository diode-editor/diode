import { describe, expect, it } from "vitest";

import { ensureNoDisposablesAreLeakedInTestSuite } from "../../../../TestUtils/disposableLeaks.ts";
import { Uri } from "../../../base/common/uri.ts";

import { FileOperationResult, FilePermission, isFileOperationError, type IStat } from "./files.ts";
import { FileService } from "./fileService.ts";
import { InMemoryFileSystemProvider } from "./inMemoryFileSystemProvider.ts";

// Upstream `throwIfFileIsReadonly`: a file whose stat carries `FilePermission.Readonly` is not written or deleted,
// whatever the scheme allows; its neighbours are.

const disposables = ensureNoDisposablesAreLeakedInTestSuite();

const mem = (path: string): Uri => Uri.from({ scheme: "mem", path });
const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

/** A writable provider that logs what reaches it and marks `locked` paths read-only in its stat. */
class LockingProvider extends InMemoryFileSystemProvider {
    public readonly locked = new Set<string>();
    public readonly calls: string[] = [];

    public override async stat(resource: Uri): Promise<IStat> {
        const stat = await super.stat(resource);
        return this.locked.has(resource.path) ? { ...stat, permissions: FilePermission.Readonly } : stat;
    }

    public override writeFile(resource: Uri, content: Uint8Array): Promise<void> {
        this.calls.push(`writeFile ${resource.path}`);
        return super.writeFile(resource, content);
    }

    public override delete(resource: Uri, options: { recursive: boolean; useTrash: boolean }): Promise<void> {
        this.calls.push(`delete ${resource.path}`);
        return super.delete(resource, options);
    }
}

async function setup(): Promise<{ files: FileService; provider: LockingProvider }> {
    const files = disposables.add(new FileService());
    const provider = new LockingProvider();
    disposables.add(files.registerProvider("mem", provider));
    await provider.writeFile(mem("/locked.txt"), bytes("locked"));
    await provider.writeFile(mem("/a.txt"), bytes("alpha"));
    provider.locked.add("/locked.txt");
    provider.calls.length = 0;
    return { files, provider };
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
    try {
        await promise;
    } catch (e) {
        return e;
    }
    throw new Error("expected a rejection");
}

describe("FileService — a file its provider's stat marks read-only (FilePermission.Readonly)", () => {
    it("writeFile and del are refused with PermissionDenied and upstream's text; the provider is not called", async () => {
        const { files, provider } = await setup();

        for (const attempt of [files.writeFile(mem("/locked.txt"), bytes("x")), files.del(mem("/locked.txt"))]) {
            const error = await rejection(attempt);
            expect(isFileOperationError(error, FileOperationResult.PermissionDenied)).toBe(true);
            expect((error as Error).message).toBe("Unable to modify read-only file 'mem:/locked.txt'");
        }

        expect(provider.calls).toEqual([]);
        expect(new TextDecoder().decode(await provider.readFile(mem("/locked.txt")))).toBe("locked");
    });

    it("the uri in the text is not percent-encoded, as upstream's resourceForError", async () => {
        const { files, provider } = await setup();
        await provider.writeFile(mem("/a b.txt"), bytes(""));
        provider.locked.add("/a b.txt");

        await expect(files.writeFile(mem("/a b.txt"), bytes("x"))).rejects.toThrow(
            "Unable to modify read-only file 'mem:/a b.txt'",
        );
    });

    it("a neighbour without permissions is written and deleted; a new file is created", async () => {
        const { files, provider } = await setup();

        await files.writeFile(mem("/a.txt"), bytes("x"));
        await files.writeFile(mem("/new.txt"), bytes("new"));
        await files.del(mem("/a.txt"));

        expect(provider.calls).toEqual(["writeFile /a.txt", "writeFile /new.txt", "delete /a.txt"]);
    });

    it("the stat and the read content say readonly by the permissions", async () => {
        const { files } = await setup();

        expect((await files.stat(mem("/locked.txt"))).readonly).toBe(true);
        expect((await files.readFile(mem("/locked.txt"))).readonly).toBe(true);
        expect((await files.stat(mem("/a.txt"))).readonly).toBe(false);
        expect((await files.readFile(mem("/a.txt"))).readonly).toBe(false);
    });

    it("a provider without stat deletes without the permissions check", async () => {
        const files = disposables.add(new FileService());
        const deleted: string[] = [];
        disposables.add(
            files.registerProvider("mem", {
                capabilities: 0,
                onDidChangeFile: () => ({ dispose: () => undefined }),
                readFile: () => Promise.resolve(bytes("")),
                delete: (resource) => {
                    deleted.push(resource.path);
                    return Promise.resolve();
                },
            }),
        );

        await files.del(mem("/a.txt"));

        expect(deleted).toEqual(["/a.txt"]);
    });

    it("a mask holding Readonly is read-only too, as upstream's bit test", async () => {
        const files = disposables.add(new FileService());
        const provider = new InMemoryFileSystemProvider();
        await provider.writeFile(mem("/m.txt"), bytes(""));
        const stat = provider.stat.bind(provider);
        provider.stat = async (resource) => ({ ...(await stat(resource)), permissions: 5 as FilePermission });
        disposables.add(files.registerProvider("mem", provider));

        expect((await files.stat(mem("/m.txt"))).readonly).toBe(true);
        await expect(files.del(mem("/m.txt"))).rejects.toThrow("Unable to modify read-only file");
    });
});
