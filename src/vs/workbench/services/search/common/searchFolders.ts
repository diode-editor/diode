import { splitGlobAware } from "../../../../base/common/glob.ts";
import type { IWorkspaceFolder } from "../../../../platform/workspace/common/iWorkspaceContextService.ts";
import { findWorkspaceFolder } from "../../../../platform/workspace/common/workspaceFolder.ts";

import { isRootRelativeSegment, parseSearchFieldGlobs, pathGlobs } from "./textSearch.ts";

export interface ISearchedFolder {
    readonly folder: IWorkspaceFolder;
    /** Relative to the folder, like {@link excludes}. */
    readonly includes: readonly string[];
    readonly excludes: readonly string[];
}

export type SearchFolders =
    | { readonly kind: "folders"; readonly folders: readonly ISearchedFolder[] }
    | { readonly kind: "unknownFolder"; readonly name: string };

/**
 * Which folders the "files to include" / "files to exclude" fields leave to search, and with which globs — upstream
 * `QueryBuilder.commonQuery` with `expandSearchPathPatterns`. With several folders `./name/…` addresses a folder by
 * its name; with one folder `./…` is a path in it ({@link parseSearchFieldGlobs}).
 *
 * A folder nested in another searched one is cut out of the outer search: its files are found once, with its settings.
 */
export function resolveSearchFolders(
    include: string,
    exclude: string,
    folders: readonly IWorkspaceFolder[],
): SearchFolders {
    if (folders.length === 1) {
        const [folder] = folders;
        const searched = { folder, includes: parseSearchFieldGlobs(include), excludes: parseSearchFieldGlobs(exclude) };
        return { kind: "folders", folders: [searched] };
    }

    const included = parseField(include, folders);
    if (typeof included === "string") return { kind: "unknownFolder", name: included };
    const excluded = parseField(exclude, folders);
    if (typeof excluded === "string") return { kind: "unknownFolder", name: excluded };

    const selected = selectFolders(included, folders);
    return {
        kind: "folders",
        folders: selected
            .filter((folder) => !isWhole(excluded.paths.get(folder)))
            .map((folder) => ({
                folder,
                includes: [...included.globs, ...folderGlobs(included.paths.get(folder))],
                excludes: [
                    ...excluded.globs,
                    ...folderGlobs(excluded.paths.get(folder)),
                    ...nestedFolderGlobs(folder, selected),
                ],
            })),
    };
}

interface IMultiRootField {
    /** Apply in every searched folder. */
    readonly globs: readonly string[];
    /** Paths inside the named folders; `""` is the whole folder. */
    readonly paths: ReadonlyMap<IWorkspaceFolder, readonly string[]>;
    /** There was a `./` that names no folder: upstream gives it no meaning with several folders. */
    readonly hasBareRoot: boolean;
}

/** A string is the name of a folder that does not exist. */
function parseField(value: string, folders: readonly IWorkspaceFolder[]): IMultiRootField | string {
    const globs: string[] = [];
    const paths = new Map<IWorkspaceFolder, string[]>();
    let hasBareRoot = false;
    for (const raw of splitGlobAware(value, ",")) {
        const segment = raw.trim();
        if (!isRootRelativeSegment(segment)) {
            globs.push(...parseSearchFieldGlobs(segment));
            continue;
        }
        const target = segment
            .replace(/\\/gu, "/")
            .replace(/^\.(\/|$)/u, "")
            .replace(/\/+$/u, "");
        const named = folders.filter(({ name }) => target === name || target.startsWith(`${name}/`));
        for (const folder of named) {
            paths.set(folder, [...(paths.get(folder) ?? []), target.slice(folder.name.length + 1)]);
        }
        if (named.length > 0) continue;
        // Upstream looks for the name in the part before the first segment with a glob character.
        const name = target.replace(/(^|\/)[^/]*[*{}()[\]?].*$/u, "");
        if (name !== "") return name;
        hasBareRoot = true;
    }
    return { globs, paths, hasBareRoot };
}

function selectFolders(included: IMultiRootField, folders: readonly IWorkspaceFolder[]): readonly IWorkspaceFolder[] {
    if (included.paths.size > 0) return folders.filter((folder) => included.paths.has(folder));
    return included.hasBareRoot && included.globs.length === 0 ? [] : folders;
}

function isWhole(paths: readonly string[] | undefined): boolean {
    return paths?.includes("") === true;
}

function folderGlobs(paths: readonly string[] | undefined): string[] {
    return paths === undefined || isWhole(paths) ? [] : paths.flatMap(pathGlobs);
}

function nestedFolderGlobs(outer: IWorkspaceFolder, folders: readonly IWorkspaceFolder[]): string[] {
    return folders
        .filter((folder) => folder !== outer && findWorkspaceFolder([outer], folder.uri) !== undefined)
        .map((folder) => escapeGlob(relativePathInFolder(outer, folder.uri.path)));
}

/** `uriPath` is a `Uri.path` inside the folder. */
export function relativePathInFolder(folder: IWorkspaceFolder, uriPath: string): string {
    return uriPath.slice(folder.uri.path.length).replace(/^\//u, "");
}

/** Upstream `escapeGlobPattern`, plus braces: rg reads `{a,b}` as alternatives. */
function escapeGlob(path: string): string {
    return path.replace(/[?*[\]{}]/gu, "[$&]");
}
