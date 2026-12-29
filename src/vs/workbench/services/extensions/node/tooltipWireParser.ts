import type { IWireMarkdownString } from "../../../api/common/wireTypes.ts";

/** A string or `{ value: string }`; anything else is no tooltip, the item lives on. Unknown flags are dropped. */
export function tooltipField(raw: unknown): { tooltip?: string | IWireMarkdownString } {
    if (typeof raw === "string") return { tooltip: raw };
    const t = raw as Record<string, unknown> | null | undefined;
    if (typeof t?.value !== "string") return {};
    const trusted = trustedField(t.isTrusted);
    return {
        tooltip: {
            value: t.value,
            ...(trusted === undefined ? {} : { isTrusted: trusted }),
            ...(typeof t.supportThemeIcons === "boolean" ? { supportThemeIcons: t.supportThemeIcons } : {}),
        },
    };
}

function trustedField(raw: unknown): IWireMarkdownString["isTrusted"] {
    if (typeof raw === "boolean") return raw;
    const commands = (raw as { enabledCommands?: unknown } | null | undefined)?.enabledCommands;
    if (!Array.isArray(commands)) return undefined;
    return { enabledCommands: commands.filter((command): command is string => typeof command === "string") };
}
