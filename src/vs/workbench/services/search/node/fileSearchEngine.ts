import { spawn } from "node:child_process";
import * as path from "node:path";

import { Emitter } from "../../../../base/common/event.ts";
import { Disposable } from "../../../../base/common/lifecycle.ts";
import { GuardedChildProcess, splitLines } from "../../../../base/node/childProcessGuard.ts";
import { FileIndex } from "../common/fileIndex.ts";
import type {
    IFileIndexFolder,
    IFileIndexRequest,
    IFileIndexResult,
    IFileQueryRequest,
    IFileQueryResult,
    IFileSearchProvider,
} from "../common/fileSearch.ts";
import { MAX_INDEXED_FILES } from "../common/fileSearch.ts";
import { buildRgFilesArgs } from "../common/ripgrepArgs.ts";

import { loadRipgrepPath } from "./loadRipgrep.ts";

const NOTIFY_DEBOUNCE_MS = 50;

interface IIndexState {
    readonly index: FileIndex;
    readonly done: Promise<IFileIndexResult>;
    complete: boolean;
    limitHit: boolean;
    /** One rg per folder. */
    readonly walkers: GuardedChildProcess[];
    notifyTimer: ReturnType<typeof setTimeout> | undefined;
}

export interface IFileSearchEngineOptions {
    /** Defaults to the bundled rg (or `DIODE_RIPGREP_PATH`), resolved on the first walk. */
    readonly ripgrepPath?: string;
    readonly capacity?: number;
}

/**
 * Upstream's `SearchService` of the extension host (`rawSearchService.ts`): `rg --files` per folder of
 * a cache key, the result cached until `clearCache`. Runs where it is constructed — in production in the
 * extension host subprocess, so a huge folder costs that process, not the editor's (#1179).
 */
export class FileSearchEngine extends Disposable implements IFileSearchProvider {
    private readonly states = new Map<string, IIndexState>();
    private readonly onDidChangeIndexEmitter = this.register(new Emitter<string>());
    public readonly onDidChangeIndex = this.onDidChangeIndexEmitter.event;
    private resolvedRgPath: string | undefined;
    private readonly capacity: number;

    public constructor(options: IFileSearchEngineOptions = {}) {
        super();
        this.resolvedRgPath = options.ripgrepPath;
        this.capacity = options.capacity ?? MAX_INDEXED_FILES;
    }

    public index(request: IFileIndexRequest): Promise<IFileIndexResult> {
        const existing = this.states.get(request.cacheKey);
        if (existing !== undefined) return existing.done;
        let finish!: (result: IFileIndexResult) => void;
        const state: IIndexState = {
            index: new FileIndex(
                request.folders.map(({ name }) => name),
                this.capacity,
            ),
            done: new Promise((resolve) => (finish = resolve)),
            complete: false,
            limitHit: false,
            walkers: [],
            notifyTimer: undefined,
        };
        this.states.set(request.cacheKey, state);
        const walks = request.folders.map((folder, position) => this.walk(request.cacheKey, folder, position, state));
        void Promise.all(walks).then(() => {
            if (this.states.get(request.cacheKey) !== state) {
                // Cleared mid-walk: whoever awaits gets what was there, nobody else hears of it.
                finish({ limitHit: state.limitHit });
                return;
            }
            state.complete = true;
            this.flushNotify(request.cacheKey, state);
            finish({ limitHit: state.limitHit });
        });
        return state.done;
    }

    public query(request: IFileQueryRequest): Promise<IFileQueryResult> {
        const state = this.states.get(request.cacheKey);
        if (state === undefined) return Promise.resolve({ matches: [], complete: false, limitHit: false });
        return Promise.resolve({
            matches: state.index.search(request.query, request.maxResults),
            complete: state.complete,
            limitHit: state.limitHit,
        });
    }

    public clearCache(cacheKey: string): void {
        const state = this.states.get(cacheKey);
        if (state === undefined) return;
        this.states.delete(cacheKey);
        this.stop(state);
    }

    public override dispose(): void {
        for (const state of this.states.values()) this.stop(state);
        this.states.clear();
        // Stryker disable next-line CallExpression: the emitter has nothing left to fire — every state is gone, and a walk ending later finds none
        super.dispose();
    }

    private stop(state: IIndexState): void {
        this.killWalkers(state);
        clearTimeout(state.notifyTimer);
        state.notifyTimer = undefined;
    }

    private killWalkers(state: IIndexState): void {
        // `kill`, not the guard's `dispose`: dispose also silences `onDidEnd`, and `done` would never settle.
        for (const walker of state.walkers) walker.child.kill();
    }

    /**
     * `rg --files`, like upstream: rg honors ignore files and prunes excluded subtrees before
     * descending into them. Output is parsed as it arrives, so the index grows live.
     * Never rejects: a folder that cannot be walked adds nothing, the others go on.
     */
    private walk(cacheKey: string, folder: IFileIndexFolder, position: number, state: IIndexState): Promise<void> {
        let child;
        try {
            child = spawn(this.rgPath(), buildRgFilesArgs(folder.excludes, folder.useIgnoreFiles), {
                cwd: folder.path,
            });
        } catch {
            // rg failed to load (broken build asset), or the folder is a file (ENOTDIR): the host keeps running.
            return Promise.resolve();
        }
        // End on `close`: stdout may still hold lines after `exit`.
        // Stryker disable next-line StringLiteral: the label only names the process in a guard warning
        const guard = new GuardedChildProcess(child, { label: "rg", waitForStdio: true });
        state.walkers.push(guard);

        splitLines(child.stdout, (line) => {
            if (line === "" || state.limitHit) return;
            if (!state.index.add(line.replaceAll(path.sep, "/"), position)) {
                // Like upstream's `isLimitHit`: the rest of the walk is waste, in every folder.
                state.limitHit = true;
                this.killWalkers(state);
                return;
            }
            this.scheduleNotify(cacheKey, state);
        });

        // The exit code is ignored: 1 means "no files", 2 means rg hit an unreadable directory but
        // listed the rest; a missing folder (spawn `error`) yields no files, not a failure.
        return new Promise((resolve) => {
            guard.onDidEnd(() => {
                resolve();
            });
        });
    }

    private rgPath(): string {
        this.resolvedRgPath ??= loadRipgrepPath();
        return this.resolvedRgPath;
    }

    private scheduleNotify(cacheKey: string, state: IIndexState): void {
        if (state.notifyTimer !== undefined) return;
        state.notifyTimer = setTimeout(() => {
            state.notifyTimer = undefined;
            this.onDidChangeIndexEmitter.fire(cacheKey);
        }, NOTIFY_DEBOUNCE_MS);
    }

    private flushNotify(cacheKey: string, state: IIndexState): void {
        clearTimeout(state.notifyTimer);
        state.notifyTimer = undefined;
        this.onDidChangeIndexEmitter.fire(cacheKey);
    }
}
