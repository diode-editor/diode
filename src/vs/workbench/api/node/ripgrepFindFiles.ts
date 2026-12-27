import { spawn } from "node:child_process";
import * as fs from "node:fs/promises";
import * as path from "node:path";

import type { ICancellationToken } from "../../../base/common/cancellation.ts";
import type { DisposableStore } from "../../../base/common/lifecycle.ts";
import { GuardedChildProcess, type IChildProcessLogger, splitLines } from "../../../base/node/childProcessGuard.ts";
import { buildRgFilesArgs } from "../../services/search/common/ripgrepArgs.ts";
import type { IExtHostDisk } from "../common/extHostDisk.ts";
import { type IFindFilesRequest, type IFindFilesScanner, maxGlobDepth, walkForFiles } from "../common/findFiles.ts";

export interface IRipgrepFindFilesOptions {
    readonly logger: IChildProcessLogger;
    readonly ripgrepPath: () => string;
    /** Holds the running rg processes: disposing it kills them. */
    readonly searches: DisposableStore;
    /** Reads the directories when rg cannot answer. */
    readonly scanner: IFindFilesScanner;
}

/** 1 is "no files", 2 is "some directories are unreadable", the rest is listed. */
const RG_ANSWERED = [0, 1, 2];

/**
 * `rg --files`, as upstream (`ripgrepFileSearch.ts`): no cap on directories, only `maxResults` and the token stop
 * it. When rg cannot answer, the reason goes to the log and our own walk takes over: an extension must not mistake
 * a broken rg for a folder without files.
 */
export function createRipgrepFindFiles(options: IRipgrepFindFilesOptions): IExtHostDisk["findFiles"] {
    return async (request, token) => {
        const limit = request.maxResults ?? Number.POSITIVE_INFINITY;
        if (limit <= 0) return [];
        if (token.isCancellationRequested) return [];
        try {
            return await searchWithRipgrep(options, request, limit, token);
        } catch (error) {
            // A spawn into a missing folder fails too, and there is nothing to report: it has no files.
            if (!(await isDirectory(request.base))) return [];
            options.logger.warn(`findFiles: ripgrep failed in ${request.base}, walking the folder: ${String(error)}`);
            return walkForFiles(options.scanner, request, token);
        }
    };
}

function rgArgs({ include, excludes, followSymlinks }: IFindFilesRequest): string[] {
    // Legacy `findFiles` ignores `.gitignore` whatever `search.useIgnoreFiles` says, as upstream.
    // Stryker disable next-line ObjectLiteral,BooleanLiteral: `parent` and `global` mean nothing once `local` is off; `local` itself is covered by the `.gitignore` test
    const args = buildRgFilesArgs(excludes, { local: false, parent: false, global: false }, [include]);
    if (followSymlinks) args.push("--follow");
    // Not in upstream: `*.sln` must not walk a whole monorepo.
    const depth = maxGlobDepth(include);
    if (Number.isFinite(depth)) args.push("--max-depth", String(depth + 1));
    return args;
}

async function searchWithRipgrep(
    { ripgrepPath, searches }: IRipgrepFindFilesOptions,
    request: IFindFilesRequest,
    limit: number,
    token: ICancellationToken,
): Promise<string[]> {
    const child = spawn(ripgrepPath(), rgArgs(request), { cwd: request.base });
    // End on `close`: stdout may still hold lines after `exit`.
    // Stryker disable next-line StringLiteral: the label only names the process in a guard warning, and the guard has no logger here
    const guard = searches.add(new GuardedChildProcess(child, { label: "rg", waitForStdio: true }));
    const found: string[] = [];
    let globError: string | undefined;
    const { promise, resolve, reject } = Promise.withResolvers<string[]>();
    splitLines(child.stdout, (line) => {
        // Lines of the same chunk still arrive after the limit.
        if (found.length >= limit) return;
        found.push(line.replaceAll(path.sep, "/"));
        if (found.length >= limit) resolve(found);
    });
    splitLines(child.stderr, (line) => {
        // Our dialect reads an unclosed `[` literally; rg refuses to start, with the same code 2.
        if (line.includes("error parsing glob")) globError = line;
    });
    guard.onDidEnd(({ code, signal, error }) => {
        if (error !== undefined) reject(error as Error);
        else if (globError !== undefined) reject(new Error(globError));
        else if (code === null || !RG_ANSWERED.includes(code)) {
            reject(new Error(`rg ended with ${String(code ?? signal)}`));
        } else resolve(found);
    });
    const cancellation = token.onCancellationRequested(() => {
        resolve(found);
    });
    try {
        return await promise;
    } finally {
        cancellation.dispose();
        // Kills rg: past the limit or a cancellation the rest of the walk is waste.
        searches.delete(guard);
    }
}

async function isDirectory(fsPath: string): Promise<boolean> {
    try {
        return (await fs.stat(fsPath)).isDirectory();
        // Stryker disable next-line BlockStatement: the only caller negates the answer, `undefined` reads the same as `false`
    } catch {
        return false;
    }
}
