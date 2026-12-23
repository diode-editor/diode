import { type ChildProcess, type ChildProcessWithoutNullStreams, spawn } from "node:child_process";

import { Disposable } from "../../../../base/common/lifecycle.ts";
import { GuardedChildProcess, splitLines } from "../../../../base/node/childProcessGuard.ts";
import {
    buildRgArgs,
    type IFileMatch,
    type IFolderTextQuery,
    type ISearchHandle,
    type ITextSearchComplete,
    type ITextSearchService,
    parseRgMatchLine,
} from "../common/textSearch.ts";

import { loadRipgrepPath } from "./loadRipgrep.ts";

const MAX_RESULTS = 10000;

/** One `rg` process per folder; the caller cancels the previous handle. */
export class TextSearchService extends Disposable implements ITextSearchService {
    public static dependencies = [] as const;

    private readonly children = new Set<GuardedChildProcess>();
    private resolvedRgPath: string | null;

    public constructor(ripgrepPath?: string) {
        super();
        this.resolvedRgPath = ripgrepPath ?? null;
    }

    /** An empty or invalid query completes with zero results. A folder that fails does not stop the others. */
    public search(queries: readonly IFolderTextQuery[], onResult: (match: IFileMatch) => void): ISearchHandle {
        const running: ChildProcess[] = [];
        let matchCount = 0;
        const files = new Set<string>();
        let limitHit = false;
        let cancelled = false;

        const cancel = (): void => {
            if (cancelled) return;
            cancelled = true;
            for (const child of running) child.kill();
        };

        const onLine = (line: string): void => {
            if (cancelled) return;
            const fileMatch = parseRgMatchLine(line);
            if (fileMatch === null) return;
            files.add(fileMatch.absolutePath);
            matchCount += fileMatch.matches.length;
            onResult(fileMatch);
            if (matchCount >= MAX_RESULTS) {
                limitHit = true;
                cancel();
            }
        };

        const ends: Promise<string | undefined>[] = [];
        for (const query of queries) {
            const args = buildRgArgs(query, query.folder);
            if (args === null) continue;
            let child: ChildProcessWithoutNullStreams;
            try {
                child = spawn(this.rgPath(), args, { cwd: query.folder });
            } catch (error) {
                // A missing folder is an `error` event, but one that is a file (ENOTDIR) throws.
                ends.push(Promise.resolve((error as Error).message));
                continue;
            }
            running.push(child);
            ends.push(this.watch(child, onLine));
        }

        const complete = Promise.all(ends).then(
            (errors): ITextSearchComplete => ({
                matchCount,
                fileCount: files.size,
                limitHit,
                // A killed rg may report an error of its own.
                error: cancelled ? undefined : errors.find((error) => error !== undefined),
            }),
        );
        return { complete, cancel };
    }

    /** Resolves when the process ends, with its error if it failed. */
    private watch(child: ChildProcessWithoutNullStreams, onLine: (line: string) => void): Promise<string | undefined> {
        // End on `close`: stdout may still hold lines after `exit`.
        // Stryker disable next-line StringLiteral: the service has no logger — the label never reaches a log
        const guard = new GuardedChildProcess(child, { label: "rg", waitForStdio: true });
        this.children.add(guard);
        splitLines(child.stdout, onLine);

        let stderr = "";
        // Stryker disable next-line StringLiteral,CallExpression: an empty encoding is utf8 in Node, and without it `+=` converts the Buffer to a utf8 string anyway
        child.stderr.setEncoding("utf8");
        child.stderr.on("data", (chunk: string) => {
            stderr += chunk;
        });

        return new Promise((resolve) => {
            guard.onDidEnd((end) => {
                // Stryker disable next-line CallExpression: without the delete, dispose would merely "kill" an already exited rg — killing a dead process is harmless
                this.children.delete(guard);
                // Spawn-level failure (e.g. rg binary missing) — no stdout/close.
                // rg exit codes: 0 = matches, 1 = no matches, 2 = error (writes stderr).
                if (end.error !== undefined) resolve((end.error as Error).message);
                else resolve(end.code === 2 ? stderr.trim() : undefined);
            });
        });
    }

    public override dispose(): void {
        // kill, not the guard's dispose: the search's `complete` must still settle after disposal.
        for (const guard of this.children) guard.child.kill();
        this.children.clear();
        super.dispose();
    }

    private rgPath(): string {
        this.resolvedRgPath ??= loadRipgrepPath();
        return this.resolvedRgPath;
    }
}
