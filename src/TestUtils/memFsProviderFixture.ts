import type * as vscode from "vscode";

import { timeout } from "../vs/base/common/async.ts";
import { FileSystemError, FileType } from "../vs/workbench/api/common/vscodeTypes.ts";

type Entry = { readonly type: FileType.File; data: Uint8Array } | { readonly type: FileType.Directory };

/**
 * In-memory `FileSystemProvider` after `MemFS` of vscode-extension-samples `fsprovider-sample`: a map of
 * paths with the contract's own checks (no mkdirp in `createDirectory`/`writeFile`, `create`/`overwrite`,
 * `recursive`). With `ignoreCase` a path finds the entry of any case, and an entry keeps the name it was
 * created with, like a macOS or Windows disk. `calls` logs every call as `method path`, so a test sees what
 * reached the provider.
 */
export class MemFsProvider implements vscode.FileSystemProvider {
    public readonly entries = new Map<string, Entry>([["/", { type: FileType.Directory }]]);
    public readonly calls: string[] = [];
    public readonly onDidChangeFile: vscode.Event<vscode.FileChangeEvent[]> = () => ({ dispose: () => undefined });
    public copy?: (source: vscode.Uri, target: vscode.Uri, options: { readonly overwrite: boolean }) => void;

    private readonly ignoreCase: boolean;

    public constructor(options: { readonly withCopy?: boolean; readonly ignoreCase?: boolean } = {}) {
        this.ignoreCase = options.ignoreCase === true;
        if (options.withCopy === true) {
            this.copy = (source, target, opts) => {
                this.calls.push(`copy ${source.path} ${target.path} overwrite=${opts.overwrite}`);
                for (const [p, e] of [...this.entries]) {
                    if (under(p, source.path)) {
                        this.entries.set(target.path + p.slice(source.path.length), clone(e));
                    }
                }
            };
        }
    }

    /** Seeds files and folders, `/a/` style paths ending in `/` are folders. Parents are implied. */
    public seed(...paths: string[]): this {
        for (const p of paths) {
            const parts = p.split("/").filter(Boolean);
            for (let i = 1; i < parts.length; i++) {
                this.entries.set(`/${parts.slice(0, i).join("/")}`, { type: FileType.Directory });
            }
            const full = `/${parts.join("/")}`;
            this.entries.set(
                full,
                p.endsWith("/") ? { type: FileType.Directory } : { type: FileType.File, data: text(`<${full}>`) },
            );
        }
        return this;
    }

    public read(p: string): string | undefined {
        const e = this.entries.get(p);
        return e?.type === FileType.File ? new TextDecoder().decode(e.data) : undefined;
    }

    public tree(): string[] {
        return [...this.entries.keys()].sort();
    }

    /* v8 ignore start -- test helper: the contract requires `watch`, workspace.fs never calls it */
    public watch(): vscode.Disposable {
        return { dispose: () => undefined };
    }
    /* v8 ignore stop */

    public stat(uri: vscode.Uri): vscode.FileStat {
        this.calls.push(`stat ${uri.path}`);
        const e = this.get(uri);
        return { type: e.type, ctime: 0, mtime: 0, size: e.type === FileType.File ? e.data.length : 0 };
    }

    public readDirectory(uri: vscode.Uri): [string, vscode.FileType][] {
        this.calls.push(`readDirectory ${uri.path}`);
        if (this.get(uri).type !== FileType.Directory) throw FileSystemError.FileNotADirectory(uri);
        const prefix = uri.path === "/" ? "/" : `${uri.path}/`;
        return [...this.entries]
            .filter(([p]) => p !== "/" && p.startsWith(prefix) && !p.slice(prefix.length).includes("/"))
            .map(([p, e]): [string, vscode.FileType] => [p.slice(prefix.length), e.type]);
    }

    public createDirectory(uri: vscode.Uri): void {
        this.calls.push(`createDirectory ${uri.path}`);
        if (this.find(uri.path) !== undefined) throw FileSystemError.FileExists(uri);
        this.parentOf(uri);
        this.entries.set(uri.path, { type: FileType.Directory });
    }

    public readFile(uri: vscode.Uri): Uint8Array | Thenable<Uint8Array> {
        this.calls.push(`readFile ${uri.path}`);
        const e = this.get(uri);
        if (e.type !== FileType.File) throw FileSystemError.FileIsADirectory(uri);
        return e.data;
    }

    public writeFile(
        uri: vscode.Uri,
        content: Uint8Array,
        options: { readonly create: boolean; readonly overwrite: boolean },
    ): void | Thenable<void> {
        this.calls.push(`writeFile ${uri.path} create=${options.create} overwrite=${options.overwrite}`);
        const e = this.find(uri.path);
        if (e?.type === FileType.Directory) throw FileSystemError.FileIsADirectory(uri);
        if (e === undefined && !options.create) throw FileSystemError.FileNotFound(uri);
        if (e !== undefined && !options.overwrite) throw FileSystemError.FileExists(uri);
        this.parentOf(uri);
        this.entries.set(this.actual(uri.path), { type: FileType.File, data: content });
    }

    public delete(uri: vscode.Uri, options: { readonly recursive: boolean }): void {
        this.calls.push(`delete ${uri.path} recursive=${options.recursive}`);
        this.get(uri);
        const own = this.actual(uri.path);
        const children = [...this.entries.keys()].filter((p) => p.startsWith(`${own}/`));
        if (children.length > 0 && !options.recursive) throw FileSystemError.NoPermissions("directory is not empty");
        for (const p of [own, ...children]) this.entries.delete(p);
    }

    public rename(oldUri: vscode.Uri, newUri: vscode.Uri, options: { readonly overwrite: boolean }): void {
        this.calls.push(`rename ${oldUri.path} ${newUri.path} overwrite=${options.overwrite}`);
        this.get(oldUri);
        const own = this.actual(oldUri.path);
        const taken = this.actual(newUri.path);
        // A new case of its own name is not a taken target.
        if (this.entries.has(taken) && taken !== own && !options.overwrite) throw FileSystemError.FileExists(newUri);
        for (const [p, e] of [...this.entries]) {
            if (under(p, own)) {
                this.entries.delete(p);
                this.entries.set(newUri.path + p.slice(own.length), e);
            }
        }
    }

    /** The path as stored; a path nobody has comes back as is. */
    private actual(path: string): string {
        if (!this.ignoreCase) return path;
        return [...this.entries.keys()].find((p) => p.toLowerCase() === path.toLowerCase()) ?? path;
    }

    private find(path: string): Entry | undefined {
        return this.entries.get(this.actual(path));
    }

    private get(uri: vscode.Uri): Entry {
        const e = this.find(uri.path);
        if (e === undefined) throw FileSystemError.FileNotFound(uri);
        return e;
    }

    private parentOf(uri: vscode.Uri): void {
        const parent = uri.path.slice(0, uri.path.lastIndexOf("/")) || "/";
        if (this.find(parent)?.type !== FileType.Directory) throw FileSystemError.FileNotFound(parent);
    }
}

/** Makes the provider's first write slow; answers the contents in the order the writes finished. */
export function slowFirstWrite(mem: MemFsProvider): string[] {
    const finished: string[] = [];
    const own = mem.writeFile.bind(mem);
    let delay = 30;
    mem.writeFile = async (uri, content, options) => {
        const wait = delay;
        delay = 0;
        await timeout(wait);
        await own(uri, content, options);
        finished.push(new TextDecoder().decode(content));
    };
    return finished;
}

function under(path: string, root: string): boolean {
    return path === root || path.startsWith(`${root}/`);
}

function clone(e: Entry): Entry {
    return e.type === FileType.File ? { type: FileType.File, data: e.data.slice() } : e;
}

function text(s: string): Uint8Array {
    return new TextEncoder().encode(s);
}
