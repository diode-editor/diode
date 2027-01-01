import type { IDisposable } from "../../../base/common/lifecycle.ts";
import type { Uri } from "../../../base/common/uri.ts";
import { token } from "../../instantiation/common/diContainer.ts";

/** Upstream `ResourceLabelFormatting` (`platform/label/common/label.ts`). */
export interface IResourceLabelFormatting {
    /** `${scheme}`, `${authority}`, `${authoritySuffix}`, `${path}` and `${query.<key>}` are substituted. */
    readonly label: string;
    readonly separator: "/" | "\\" | "";
    readonly tildify?: boolean;
    readonly normalizeDriveLetter?: boolean;
    /** Only labels that ask for it (upstream: the window title of a remote window) get it; a tab does not. */
    readonly workspaceSuffix?: string;
    readonly authorityPrefix?: string;
    readonly stripPathStartingSeparator?: boolean;
    /** Leading path segments dropped from `${path}`: `2` turns `/a/b/rest` into `/rest`. */
    readonly stripPathSegments?: number;
}

/** Upstream `ResourceLabelFormatter`: the formatting of the resources of a scheme, and of an authority glob. */
export interface IResourceLabelFormatter {
    readonly scheme: string;
    readonly authority?: string;
    readonly priority?: boolean;
    readonly formatting: IResourceLabelFormatting;
}

/**
 * Upstream `ILabelService`, the part the tabs and the rows' tooltips need: an extension's `resourceLabelFormatters` name the resources
 * of its scheme (GitLens: `a.ts (1a2b3c4)` for a file at a revision).
 */
export interface ILabelService {
    registerFormatter(formatter: IResourceLabelFormatter): IDisposable;
    /** Upstream `getUriLabel` without options: by the formatter, else the path with the home directory as `~`. */
    getUriLabel(resource: Uri): string;
    /** Upstream `getUriBasenameLabel`; `undefined` when no formatter matches, so the caller's own name stands. */
    getUriBasenameLabel(resource: Uri): string | undefined;
}

// Stryker disable next-line StringLiteral: token() returns a new Token and dependencies resolve by its reference; the string inside is just a debug label
export const LabelServiceDIToken = token<ILabelService>("LabelService");
