import type { IWireQuickPickEvent } from "./wireTypes.ts";

// Not in wireTypes.ts: that module is shared with the main bundle, and this is only for the extension host.

export function parseWireQuickPickEvent(raw: unknown): IWireQuickPickEvent | null {
    // Stryker disable next-line ConditionalExpression: `typeof raw !== "object"` is a fast path; the check below rejects a non-object anyway (it lacks the needed field), so replacing the operand with `false` has no observable effect
    if (typeof raw !== "object" || raw === null) return null;
    const p = raw as {
        handle?: unknown;
        kind?: unknown;
        value?: unknown;
        items?: unknown;
        item?: unknown;
        button?: unknown;
        checked?: unknown;
    };
    if (typeof p.handle !== "number") return null;
    const handle = p.handle;
    const checked = typeof p.checked === "boolean" ? { checked: p.checked } : {};
    switch (p.kind) {
        case "changeValue":
            return typeof p.value === "string" ? { handle, kind: "changeValue", value: p.value } : null;
        case "accept":
        case "hide":
            return { handle, kind: p.kind };
        case "triggerButton":
            if (typeof p.button !== "number") return null;
            return { handle, kind: "triggerButton", button: p.button, ...checked };
        case "triggerItemButton":
            if (typeof p.item !== "number" || typeof p.button !== "number") return null;
            return { handle, kind: "triggerItemButton", item: p.item, button: p.button, ...checked };
        case "changeActive":
        case "changeSelection":
            if (!Array.isArray(p.items)) return null;
            return { handle, kind: p.kind, items: p.items.filter((i): i is number => Number.isInteger(i)) };
        default:
            return null;
    }
}
