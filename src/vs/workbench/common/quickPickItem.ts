/** Upstream `IQuickInputButton`, on a row of the list. */
export interface QuickPickItemButton {
    /** Unique among the buttons of one item. */
    readonly id: number;
    /** A glyph, or a text for an icon a terminal cannot draw. */
    readonly label: string;
    /** Shown at the button under the mouse; none or `""` is no popup. */
    readonly tooltip?: string;
    /**
     * Set only for a toggle. A click switches it in place, as upstream's `toggle.checked`: picks and checks match
     * items by identity, so an item cannot be replaced by a copy.
     */
    checked?: boolean;
}

/**
 * Providers extend the item structurally with their own fields (`QuickAccessItem.accept`, an absolute
 * file path), so the widget must carry the item as is, without rebuilding it.
 */
export interface QuickPickItem {
    /** Nerd font icon character (e.g. a file icon like ""). */
    icon?: string;
    /** A theme token or packed RGB; kept on the selected row, as in the trees. */
    iconColor?: string | number;
    label: string;
    description?: string;
    /** The second line of the row, under the label; without it (or with `""`) the row is one line. */
    detail?: string;
    shortcut?: string;
    hint?: string;
    badge?: string;
    /**
     * The item starts a group: upstream's `QuickPickItemKind.Separator` right before it. A line is drawn
     * above it and the text goes on its right, after the metadata; `""` is a group without a label.
     * Plain text: `$(icon)` is not expanded, as upstream's `textContent`.
     */
    separatorLabel?: string;
    /** At the right edge of the label's line, only while the item is active or under the mouse. */
    buttons?: readonly QuickPickItemButton[];
    /** Byte-offset ranges in `label` to highlight as fuzzy-match hits. */
    labelMatchRanges?: readonly [number, number][];
    /** Byte-offset ranges in `description` to highlight as fuzzy-match hits. */
    descriptionMatchRanges?: readonly [number, number][];
}

/** `error` blocks Enter. */
export type ValidationSeverity = "error" | "warning" | "info";

/** `"item"` accepts the list row, `"value"` accepts the typed text (the InputBox flavor). */
export type QuickPickAcceptMode = "item" | "value";
