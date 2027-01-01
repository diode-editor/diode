import * as path from "node:path";

import { matchGlob } from "../../../../base/common/glob.ts";
import { combinedDisposable, type IDisposable } from "../../../../base/common/lifecycle.ts";
import type { Uri } from "../../../../base/common/uri.ts";
import {
    type IEnvironmentService,
    IEnvironmentServiceDIToken,
} from "../../../../platform/environment/common/environment.ts";
import type { IExtension } from "../../../../platform/extensions/common/iExtension.ts";
import type {
    ILabelService,
    IResourceLabelFormatter,
    IResourceLabelFormatting,
} from "../../../../platform/label/common/label.ts";
import type { ILogger } from "../../../../platform/log/common/iLogger.ts";

/** Upstream `labelMatchingRegexp`: any other `${…}` stays in the label as written. */
const LABEL_TOKEN = /\$\{(scheme|authoritySuffix|authority|path|(query)\.(.+?))\}/g;

/**
 * Upstream `LabelService` (`workbench/services/label/common/labelService.ts`), posix only: `findFormatting` and
 * `formatUri` as upstream, `getUriBasenameLabel` of a formatted resource. A resource without a formatter is named by
 * its caller (the tab: the basename of the path); the path relative to a workspace folder is `getPathLabel`
 * (`base/common/labels.ts`), without the formatters.
 */
export class LabelService implements ILabelService {
    public static dependencies = [IEnvironmentServiceDIToken] as const;

    /** In registration order. */
    private readonly formatters = new Set<IResourceLabelFormatter>();

    public constructor(
        private readonly environment: Pick<IEnvironmentService, "userHome">,
        // Upstream `tildify`: the home matches case-sensitively on Linux only.
        private readonly platform: NodeJS.Platform = process.platform,
    ) {}

    public registerFormatter(formatter: IResourceLabelFormatter): IDisposable {
        this.formatters.add(formatter);
        return {
            dispose: () => {
                this.formatters.delete(formatter);
            },
        };
    }

    /**
     * Upstream `findFormatting`: of the scheme's formatters, one without an authority is the fallback (a later one
     * with `priority` replaces it); an authority glob matches case-insensitively and beats the fallback, a longer
     * glob beats a shorter one, and of equal lengths a later one with `priority` wins.
     */
    public findFormatting(resource: Uri): IResourceLabelFormatting | undefined {
        let best: IResourceLabelFormatter | undefined;
        for (const formatter of this.formatters) {
            if (formatter.scheme !== resource.scheme) continue;
            if (formatter.authority === undefined || formatter.authority === "") {
                if (best === undefined || formatter.priority === true) best = formatter;
                continue;
            }
            // A fallback has no authority: any glob is longer.
            const bestLength = best?.authority?.length ?? 0;
            if (
                matchGlob(formatter.authority.toLowerCase(), resource.authority.toLowerCase()) &&
                (formatter.authority.length > bestLength ||
                    (formatter.authority.length === bestLength && formatter.priority === true))
            ) {
                best = formatter;
            }
        }
        return best?.formatting;
    }

    public getUriLabel(resource: Uri): string {
        const formatting = this.findFormatting(resource);
        // Upstream `getPathLabel` without `relative`.
        if (formatting === undefined) return path.normalize(this.tildify(resource.fsPath));
        return this.formatUri(resource, formatting);
    }

    public getUriBasenameLabel(resource: Uri): string | undefined {
        const formatting = this.findFormatting(resource);
        if (formatting === undefined) return undefined;
        const label = this.formatUri(resource, formatting);
        return (formatting.separator === "\\" ? path.win32 : path.posix).basename(label);
    }

    /** Upstream `formatUri`. */
    public formatUri(resource: Uri, formatting: IResourceLabelFormatting): string {
        let label = formatting.label.replace(LABEL_TOKEN, (_match, token: string, _query: string, key: string) => {
            switch (token) {
                case "scheme":
                    return resource.scheme;
                case "authority":
                    return resource.authority;
                case "authoritySuffix":
                    // Without a `+` this is the whole authority.
                    return resource.authority.slice(resource.authority.indexOf("+") + 1);
                case "path":
                    return pathOf(resource.path, formatting);
                default:
                    // The pattern lets nothing else through: `query.<key>`.
                    return queryValue(resource.query, key);
            }
        });
        // `/c:/x` → `C:/x`.
        if (formatting.normalizeDriveLetter === true && label[2] === ":") {
            label = label.charAt(1).toUpperCase() + label.slice(2);
        }
        if (formatting.tildify === true) label = this.tildify(label);
        if (formatting.authorityPrefix !== undefined && resource.authority !== "") {
            label = formatting.authorityPrefix + label;
        }
        return label.replace(/\//g, formatting.separator);
    }

    /** Upstream `tildify` on posix. */
    private tildify(label: string): string {
        const { userHome } = this.environment;
        if (userHome === "") return label;
        const home = userHome.endsWith("/") ? userHome : `${userHome}/`;
        const under =
            this.platform === "linux"
                ? label.startsWith(home)
                : label.slice(0, home.length).toLowerCase() === home.toLowerCase();
        return under ? `~/${label.slice(home.length)}` : label;
    }
}

function pathOf(resourcePath: string, formatting: IResourceLabelFormatting): string {
    let pos = 0;
    for (let i = 0; i < (formatting.stripPathSegments ?? 0); i++) {
        const next = resourcePath.indexOf("/", pos + 1);
        if (next === -1) break;
        pos = next;
    }
    const value = resourcePath.slice(pos);
    // An empty separator strips nothing: upstream compares the first character with it.
    return formatting.stripPathStartingSeparator === true &&
        formatting.separator !== "" &&
        value.startsWith(formatting.separator)
        ? value.slice(1)
        : value;
}

/** A key of the JSON object in the query; an empty string when the query is not one or the value is falsy. */
function queryValue(query: string, key: string): string {
    if (!query.startsWith("{") || !query.endsWith("}")) return "";
    try {
        const value: unknown = (JSON.parse(query) as Record<string, unknown>)[key];
        // Upstream hands the JSON value to `String.replace` as is.
        return value ? String(value as string | number | boolean) : "";
    } catch {
        return "";
    }
}

/** Schemes whose tabs keep their own names: a file and an untitled buffer are never formatted by an extension. */
const OWN_SCHEMES: ReadonlySet<string> = new Set(["file", "untitled"]);

/**
 * Upstream `ResourceLabelFormattersHandler`: each valid `contributes.resourceLabelFormatters` entry of the loaded
 * extensions is registered; an entry without a string `scheme` or `formatting.label` is skipped with an error, as the
 * extension point's schema requires both. A missing `separator` is `/`. Enabling, disabling or removing an extension
 * reloads the window, so the registration lives as long as it; the disposable is for the tests.
 */
export function registerResourceLabelFormatters(
    extensions: readonly Pick<IExtension, "id" | "manifest">[],
    labels: ILabelService,
    logger?: ILogger,
): IDisposable {
    const registered: IDisposable[] = [];
    for (const extension of extensions) {
        const contributed = extension.manifest.contributes?.resourceLabelFormatters;
        if (contributed === undefined) continue;
        if (!Array.isArray(contributed)) {
            logger?.error(`${extension.id}: resourceLabelFormatters must be an array`);
            continue;
        }
        for (const entry of contributed as readonly unknown[]) {
            const formatter = validFormatter(entry);
            if (formatter === null) {
                logger?.error(
                    `${extension.id}: resourceLabelFormatters: properties \`scheme\` and \`formatting.label\` are mandatory and must be strings`,
                );
            } else if (OWN_SCHEMES.has(formatter.scheme)) {
                logger?.warn(
                    `${extension.id}: resourceLabelFormatters: the \`${formatter.scheme}\` scheme is not formatted`,
                );
            } else {
                registered.push(labels.registerFormatter(formatter));
            }
        }
    }
    return combinedDisposable(...registered);
}

function validFormatter(entry: unknown): IResourceLabelFormatter | null {
    // A JSON primitive has none of the properties; only `null` cannot be destructured.
    const { scheme, authority, priority, formatting } = (entry ?? {}) as Record<string, unknown>;
    const fields = (formatting ?? {}) as Record<string, unknown>;
    if (typeof scheme !== "string" || typeof fields.label !== "string") return null;
    return {
        scheme,
        authority: typeof authority === "string" ? authority : undefined,
        priority: priority === true,
        formatting: {
            ...(fields as unknown as IResourceLabelFormatting),
            separator: typeof fields.separator === "string" ? (fields.separator as "/" | "\\" | "") : "/",
        },
    };
}
