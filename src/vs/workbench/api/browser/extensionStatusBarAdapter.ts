import type { ILogger } from "../../../platform/log/common/iLogger.ts";
import { type IProductIconService, NERD_FONT_ICONS } from "../../../platform/theme/common/productIconService.ts";
import type {
    IStatusBarEntryHandle,
    StatusBarEntryKind,
    StatusBarService,
    StatusBarTooltip,
} from "../../services/statusbar/common/statusBarService.ts";
import type { ICommandService } from "../common/iCommandService.ts";
import type { IStatusBarItemSink } from "../common/iExtensionWindowSinks.ts";
import { type IThemeColorResolver, NULL_THEME_COLOR_RESOLVER } from "../common/iThemeColorResolver.ts";
import { cellColorOf, themeColorIdOf } from "../common/serializedColor.ts";
import type { IWireStatusBarItem } from "../common/wireTypes.ts";

/** An extension can neither override a built-in segment nor hide it via the visibility menu. */
export const EXTENSION_ENTRY_PREFIX = "extensions.";

/**
 * In VS Code an item without `priority` goes rightmost. Not `-Number.MAX_SAFE_INTEGER`: the difference
 * of two such values in the comparator must stay finite.
 */
const NO_PRIORITY = -1_000_000;

/**
 * Deviation from VS Code (where the bar grows): in a terminal a long item would push out `Ln X, Col Y`
 * and the language. 24 is a third of 80 columns, the narrowest width where the built-in right group still fits.
 */
const MAX_ITEM_WIDTH = 24;

/** An item whose text collapsed during icon substitution would otherwise be invisible while its command is live. */
const FALLBACK_GLYPH = "•";

interface IItemRecord {
    readonly entryId: string;
    readonly bar: IStatusBarEntryHandle;
    /** The raw item: a glyph set switch re-renders its text. */
    item: IWireStatusBarItem;
}

export function renderStatusBarItemText(
    raw: string,
    maxWidth: number = MAX_ITEM_WIDTH,
    icons: IProductIconService = NERD_FONT_ICONS,
): string {
    const rendered = icons.renderCodicons(raw);
    // By code points, not `.length`: a surrogate pair must not be cut in half.
    const glyphs = Array.from(rendered);
    const clipped = glyphs.length > maxWidth ? `${glyphs.slice(0, maxWidth - 1).join("")}…` : rendered;
    if (clipped.trim() !== "") return clipped;
    // An empty text is the extension's own choice, and its right. But text that was
    // non-empty and collapsed during substitution must be shown somehow.
    return raw === "" ? "" : FALLBACK_GLYPH;
}

/**
 * A theme color id the theme does not know is the bar's own foreground, as upstream's undefined CSS variable: the
 * renderer throws on an unknown token. The id itself stays, so a theme switch repaints the item.
 */
function knownColor(color: string | number | undefined, themeColors: IThemeColorResolver): string | number | undefined {
    return typeof color === "string" && themeColors.resolve(color) === undefined ? undefined : color;
}

/** Upstream `ExtensionsStatusbarItems.setOrUpdateEntry`: any other background is dropped. */
const KIND_OF_BACKGROUND: ReadonlyMap<string | undefined, StatusBarEntryKind> = new Map([
    ["statusBarItem.errorBackground", "error"],
    ["statusBarItem.warningBackground", "warning"],
]);

function entryFields(
    item: IWireStatusBarItem,
    icons: IProductIconService,
    themeColors: IThemeColorResolver,
): {
    text: string;
    alignment: "left" | "right";
    priority: number;
    name?: string;
    color: string | number | undefined;
    kind: StatusBarEntryKind | undefined;
    tooltip: StatusBarTooltip | undefined;
} {
    return {
        text: renderStatusBarItemText(item.text, MAX_ITEM_WIDTH, icons),
        alignment: item.alignment,
        priority: item.priority ?? NO_PRIORITY,
        // Always present: an update without a color must clear the previous one.
        color: knownColor(cellColorOf(item.color), themeColors),
        // Always present too: removing the background brings the item's own color back.
        kind: KIND_OF_BACKGROUND.get(themeColorIdOf(item.backgroundColor)),
        // An update without a tooltip must clear the previous one. The bar renders the icons.
        tooltip: item.tooltip,
        // The name is the item's caption in the bar's visibility menu, also a label.
        ...(item.name !== undefined ? { name: icons.renderCodicons(item.name) } : {}),
    };
}

export class ExtensionStatusBarAdapter implements IStatusBarItemSink {
    private readonly items = new Map<number, IItemRecord>();

    public constructor(
        private readonly statusBar: StatusBarService,
        private readonly commands: ICommandService,
        private readonly logger?: ILogger,
        private readonly icons: IProductIconService = NERD_FONT_ICONS,
        /** Which theme color ids an item may use; without it none (no theme, no tokens to paint with). */
        private readonly themeColors: IThemeColorResolver = NULL_THEME_COLOR_RESOLVER,
    ) {
        // One adapter per window, like the status bar it writes to: nobody disposes the subscription.
        icons.onDidChange(() => {
            for (const record of this.items.values()) record.bar.update(this.fields(record.item));
        });
    }

    public update(item: IWireStatusBarItem): void {
        const entryId = EXTENSION_ENTRY_PREFIX + item.id;
        const existing = this.items.get(item.handle);
        if (existing?.entryId === entryId) {
            existing.item = item;
            existing.bar.update(this.fields(item));
            return;
        }
        // No item yet, or its id changed (the extension set the name after
        // showing it). A bar entry's id cannot change, so recreate it.
        this.remove(item.handle);
        const record: IItemRecord = {
            entryId,
            item,
            bar: this.statusBar.addEntry({ id: entryId, ...this.fields(item) }),
        };
        this.items.set(item.handle, record);
    }

    /**
     * An item without a command has no click, so the bar gives it no hover either, as upstream's `disabled` label.
     * Always present: removing the command must take the click away.
     */
    private fields(item: IWireStatusBarItem): ReturnType<typeof entryFields> & { onClick: (() => void) | undefined } {
        const command = item.command;
        const args = item.arguments ?? [];
        return {
            ...entryFields(item, this.icons, this.themeColors),
            onClick:
                command === undefined
                    ? undefined
                    : () => {
                          this.runCommand(command, args);
                      },
        };
    }

    public remove(handle: number): void {
        const record = this.items.get(handle);
        if (record === undefined) return;
        this.items.delete(handle);
        record.bar.dispose();
    }

    public clear(): void {
        for (const handle of [...this.items.keys()]) this.remove(handle);
    }

    /** The extension's command may be missing or throw: don't crash the editor, log both cases. */
    private runCommand(command: string, args: readonly unknown[]): void {
        const fail = (err: unknown): void => {
            this.logger?.error(`status bar command "${command}" failed`, err);
        };
        try {
            void Promise.resolve(this.commands.execute(command, args)).catch(fail);
        } catch (err) {
            fail(err);
        }
    }
}
