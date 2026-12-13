import { Uri } from "../../../../base/common/uri.ts";
import { type CommandRegistry, CommandRegistryDIToken } from "../../../../platform/commands/common/commandRegistry.ts";
import { token } from "../../../../platform/instantiation/common/diContainer.ts";
import { EditorServiceDIToken, type IEditorService } from "../../editor/common/editorService.ts";
import { ExternalOpenerDIToken, type IExternalOpener } from "../../externalOpener/common/iExternalOpener.ts";

/**
 * What a `[label](href)` link runs: a command by id with its arguments, or a URL — opened outside
 * (`http(s):`, `mailto:`) or in the editor (`file:`).
 */
export type ILinkTarget = { readonly command: string; readonly args?: readonly unknown[] } | { readonly url: string };

/**
 * Upstream `CommandOpener`: `command:<id>?<JSON>` (URL-encoded or not); an array is the argument list,
 * anything else is the one argument. Other hrefs are URLs, the opener decides what to do with them.
 */
export function linkTargetOf(href: string): ILinkTarget {
    const uri = Uri.parse(href);
    if (uri.scheme !== "command") return { url: href };
    let args: unknown = [];
    try {
        args = JSON.parse(decodeURIComponent(uri.query));
    } catch {
        try {
            args = JSON.parse(uri.query);
        } catch {
            // No arguments, as upstream.
        }
    }
    return { command: uri.path, args: Array.isArray(args) ? args : [args] };
}

/**
 * Upstream `openerService.open(href, { allowCommands: true })` for links in text the workbench renders
 * (welcome views, notifications): a command from any source runs without confirmation, as upstream.
 */
export class OpenerService {
    public static dependencies = [CommandRegistryDIToken, ExternalOpenerDIToken, EditorServiceDIToken] as const;

    public constructor(
        private readonly commands: Pick<CommandRegistry, "execute">,
        private readonly external: IExternalOpener,
        private readonly editors: Pick<IEditorService, "openFile">,
    ) {}

    /** An unknown command does nothing; a failing one is logged by the registry. */
    public open(target: ILinkTarget | string): void {
        const resolved = typeof target === "string" ? linkTargetOf(target) : target;
        if ("command" in resolved) {
            this.commands.execute(resolved.command, ...(resolved.args ?? []));
            return;
        }
        const uri = Uri.parse(resolved.url);
        if (uri.scheme === "file") this.editors.openFile(uri.fsPath);
        else if (/^(?:https?|mailto)$/i.test(uri.scheme)) void this.external.open(resolved.url);
    }
}

export const OpenerServiceDIToken = token<OpenerService>("OpenerService");
