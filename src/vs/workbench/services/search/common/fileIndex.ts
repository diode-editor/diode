import { charMask, fuzzyMatchPreparedLower, prepareQuery } from "../../../../base/common/fuzzySearch.ts";

import { BASENAME_BONUS, type IRawFileMatch, MAX_INDEXED_FILES, searchPathPrefix } from "./fileSearch.ts";

/**
 * Case-folded up front so a query allocates no strings per entry. Most paths are lower case already,
 * and for them V8's `toLowerCase` returns the same string: the copy costs nothing (measured).
 */
interface IndexEntry {
    readonly folder: number;
    /** The path relative to the folder, after the folder's name if it has one (upstream `searchPath`). */
    readonly searchPath: string;
    readonly basename: string;
    readonly searchPathLower: string;
    readonly basenameLower: string;
    /** Char-presence mask of the lower-case path; the global match prefilter. */
    readonly searchPathBits: number;
    /** Char-presence mask of the lower-case basename, to skip the basename match. */
    readonly basenameBits: number;
}

interface IndexMatch {
    readonly entry: IndexEntry;
    readonly score: number;
    /** Into {@link IndexEntry.searchPath}. */
    readonly matchedIndices: readonly number[];
}

/** Posix relative paths of the folders, fuzzy-searchable. Holds at most `capacity` entries of all of them. */
export class FileIndex {
    private readonly entries: IndexEntry[] = [];

    private readonly prefixes: readonly string[];

    /** `folderNames` go before the paths of their folders; a folder without a name is matched by the path alone. */
    public constructor(
        folderNames: readonly (string | undefined)[],
        private readonly capacity = MAX_INDEXED_FILES,
    ) {
        this.prefixes = folderNames.map(searchPathPrefix);
    }

    public get size(): number {
        return this.entries.length;
    }

    public get isFull(): boolean {
        return this.entries.length >= this.capacity;
    }

    /** `false` when the index is full and the path was dropped. */
    public add(relativePath: string, folder: number): boolean {
        if (this.isFull) return false;
        const searchPath = this.prefixes[folder] + relativePath;
        // A slice of `searchPath`, not of `relativePath`: that one would keep rg's output alive.
        const basename = searchPath.slice(searchPath.lastIndexOf("/") + 1);
        const pathLower = searchPath.toLowerCase();
        const basenameLower = basename.toLowerCase();
        this.entries.push({
            folder,
            searchPath,
            basename,
            searchPathLower: pathLower,
            basenameLower,
            searchPathBits: charMask(pathLower),
            basenameBits: charMask(basenameLower),
        });
        return true;
    }

    public search(query: string, maxResults: number): IRawFileMatch[] {
        // Prepared once per keystroke, never per index entry.
        const prepared = prepareQuery(query);
        if (prepared.terms.length === 0) {
            return this.entries
                .slice(0, maxResults)
                .map((entry) => this.toRawMatch({ entry, score: 0, matchedIndices: [] }));
        }

        const results: IndexMatch[] = [];
        // A fuzzy match needs every query char, and the path mask covers the basename too:
        // one integer AND rejects the entry for both match paths.
        const queryBits = prepared.bits;

        for (const entry of this.entries) {
            // Stryker disable next-line ConditionalExpression: a speed-only prefilter, it never drops a match ("bitmask prefilter does not change results"); the `fileSearchEngine` bench tells the mutant apart
            if ((entry.searchPathBits & queryBits) !== queryBits) continue;

            const basenameMatch =
                // Stryker disable next-line ConditionalExpression: a speed-only prefilter, as above — the matcher itself answers null
                (entry.basenameBits & queryBits) === queryBits
                    ? fuzzyMatchPreparedLower(prepared, entry.basename, entry.basenameLower)
                    : null;
            if (basenameMatch !== null) {
                const offset = entry.searchPath.length - entry.basename.length;
                results.push({
                    entry,
                    score: basenameMatch.score + BASENAME_BONUS,
                    matchedIndices: basenameMatch.matchedIndices.map((i) => i + offset),
                });
                continue;
            }

            const pathMatch = fuzzyMatchPreparedLower(prepared, entry.searchPath, entry.searchPathLower);
            if (pathMatch !== null) {
                results.push({ entry, score: pathMatch.score, matchedIndices: pathMatch.matchedIndices });
            }
        }

        results.sort((a, b) => b.score - a.score);
        return results.slice(0, maxResults).map((match) => this.toRawMatch(match));
    }

    private toRawMatch({ entry, score, matchedIndices }: IndexMatch): IRawFileMatch {
        const relativePath = entry.searchPath.slice(this.prefixes[entry.folder].length);
        return { folder: entry.folder, relativePath, score, matchedIndices };
    }
}
