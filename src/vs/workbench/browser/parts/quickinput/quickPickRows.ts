import { DisplayLine } from "@tuidom/core/common/displayLine";
import { abbreviatePath, truncateEnd } from "@tuidom/core/common/textTruncation";
import type { TUIElement } from "@tuidom/core/dom/tuiElement";
import { FillerElement } from "@tuidom/elements/layout/fillerElement";
import { HFlexElement, hflexFill, hflexFixed } from "@tuidom/elements/layout/hFlexElement";
import { PaddingContainerElement } from "@tuidom/elements/layout/paddingContainerElement";
import { VFlexElement, vflexFixed } from "@tuidom/elements/layout/vFlexElement";
import { TextLabelElement } from "@tuidom/elements/text/textLabelElement";

import { escapeRegExpCharacters } from "../../../../base/common/strings.ts";
import type { QuickPickItem } from "../../../common/quickPickItem.ts";

import { DIMMED_WHEN_DISABLED } from "./quickInputDisabledStyle.ts";
import { QuickPickButtonLineElement } from "./quickPickButtonLineElement.ts";
import { CONTENT_PAD } from "./quickPickFrameElement.ts";

/**
 * Row layout is computed here, at a known width: mutating text in `performLayout` would mark the tree
 * dirty every frame. The label is shown in full while it fits, the description shrinks to whatever
 * is left, and metadata is always shown in full.
 */

const GAP = "  ";
const ICON_WIDTH = 2;
const CHECKBOX_WIDTH = 4;
/** Not `☐`/`☑`: their terminal width is ambiguous (East Asian Ambiguous). */
const CHECKED_BOX = "[✓] ";
const UNCHECKED_BOX = "[ ] ";

/**
 * A separate `when` variant instead of recomputing on cursor change: `ListViewElement` itself sets
 * `selected` on the host row, and `in:` sees it on the ancestor.
 */
function dimmed(fg: string): { fg: string; when: readonly { states: readonly string[]; fg: string }[] } {
    return {
        fg,
        when: [{ states: ["in:selected"], fg: "list.activeSelectionForeground" }, DIMMED_WHEN_DISABLED],
    };
}

export function rowId(index: number): string {
    return `quickPickItem-${String(index)}`;
}

/** Which columns exist is decided for the whole list, otherwise labels would misalign between rows. */
export interface IRowColumns {
    readonly hasIcons: boolean;
    /** `undefined` means no checkbox column (single select). */
    readonly checked?: boolean;
    /** Group labels ({@link QuickPickItem.separatorLabel}) are drawn: off while a query filters the list. */
    readonly groups: boolean;
    /** The query the details were searched with; its first occurrence in a detail is highlighted. */
    readonly detailQuery: string | undefined;
}

/** Screen lines of the item's row. */
export function rowHeight(item: QuickPickItem): number {
    return hasDetail(item) ? 2 : 1;
}

function hasDetail(item: QuickPickItem): item is QuickPickItem & { detail: string } {
    return item.detail !== undefined && item.detail !== "";
}

export interface IItemRow {
    readonly row: TUIElement;
    /** Only of an item with buttons. */
    readonly buttonLine: QuickPickButtonLineElement | undefined;
}

/** {@link rowHeight} lines: the label's and, under the label, the detail's. */
export function buildItemRow(item: QuickPickItem, index: number, innerWidth: number, columns: IRowColumns): IItemRow {
    const buttonLine =
        item.buttons === undefined || item.buttons.length === 0
            ? undefined
            : new QuickPickButtonLineElement(item.buttons, innerWidth, (width) =>
                  buildLabelLine(item, width, columns, width < innerWidth),
              );
    const labelLine = buttonLine ?? buildLabelLine(item, innerWidth, columns);
    const row = hasDetail(item) ? stack(labelLine, buildDetailLine(item.detail, innerWidth, columns)) : labelLine;
    row.id = rowId(index);
    row.style = {
        when: [
            {
                states: ["in:selected"],
                fg: "list.activeSelectionForeground",
                bg: "list.activeSelectionBackground",
            },
            DIMMED_WHEN_DISABLED,
        ],
    };
    return { row, buttonLine };
}

/** The checkbox and the icon, left of the label. */
function leadingWidth({ hasIcons, checked }: IRowColumns): number {
    return (checked !== undefined ? CHECKBOX_WIDTH : 0) + (hasIcons ? ICON_WIDTH : 0);
}

function stack(...lines: TUIElement[]): VFlexElement {
    for (const line of lines) line.layoutStyle = { height: vflexFixed(1), width: "fill" };
    const row = new VFlexElement();
    row.replaceChildren(lines);
    return row;
}

function buildDetailLine(detail: string, innerWidth: number, columns: IRowColumns): PaddingContainerElement {
    const left = CONTENT_PAD + leadingWidth(columns);
    // One for one, so a multi-line detail (a snippet's body) stays on its line and match offsets hold.
    const text = detail.replace(/\s/gu, " ");
    const shown = truncateEnd(text, innerWidth - left - CONTENT_PAD);
    const label = styled(shown, "descriptionForeground");
    if (columns.detailQuery !== undefined) {
        // Not an offset in the lower-cased text: a letter can grow in lower case (`İ`).
        const match = new RegExp(escapeRegExpCharacters(columns.detailQuery.trim()), "i").exec(text);
        if (match !== null) applyMatchHighlight(label, shown, [[match.index, match.index + match[0].length]]);
    }
    return new PaddingContainerElement(label, { left, right: CONTENT_PAD });
}

/**
 * The selection background spans the full `innerWidth`, so the line's edge fillers provide the padding.
 * `besideButtons`: a label that lacks room takes it from the texts on the right, the buttons stand in for them.
 */
function buildLabelLine(
    item: QuickPickItem,
    innerWidth: number,
    columns: IRowColumns,
    besideButtons = false,
): HFlexElement {
    const { hasIcons, checked, groups } = columns;
    const row = new HFlexElement();
    const contentWidth = Math.max(0, innerWidth - CONTENT_PAD * 2);
    row.addChild(new FillerElement(), { width: hflexFixed(CONTENT_PAD), height: 1 });

    if (checked !== undefined) {
        const box = new TextLabelElement(checked ? CHECKED_BOX : UNCHECKED_BOX);
        row.addChild(box, { width: hflexFixed(CHECKBOX_WIDTH), height: 1 });
    }

    if (hasIcons) {
        const icon = new TextLabelElement(item.icon ?? " ");
        icon.style = { fg: item.iconColor, when: [DIMMED_WHEN_DISABLED] };
        row.addChild(icon, { width: hflexFixed(ICON_WIDTH), height: 1 });
    }

    const avail = Math.max(0, contentWidth - leadingWidth(columns));

    const before: TextLabelElement[] = [];
    const after: TextLabelElement[] = [];
    if (item.badge !== undefined) {
        before.push(styled(` ★ ${item.badge}`, "quickPick.badgeForeground"));
    }
    if (item.shortcut !== undefined) {
        after.push(styled(`${GAP}${item.shortcut}`, "quickPick.shortcutForeground"));
    }
    if (item.hint !== undefined) {
        after.push(styled(`${GAP}${item.hint}`, "quickPick.hintForeground"));
    }
    const groupLabel = groups ? (item.separatorLabel ?? "") : "";
    if (groupLabel !== "") {
        // Upstream puts it last, after the keybinding. It is cut only once the label is down to its ellipsis.
        const otherMeta = [...before, ...after].reduce((sum, part) => sum + textWidth(part), 0);
        // Without room even for the ellipsis this is "": a label of zero width.
        after.push(styled(truncateEnd(`${GAP}${groupLabel}`, avail - otherMeta - 1), "pickerGroup.foreground"));
    }
    const labelNatural = new DisplayLine(item.label).displayWidth;
    const totalWidth = (parts: readonly TextLabelElement[]): number =>
        parts.reduce((sum, part) => sum + textWidth(part), 0);
    if (besideButtons && labelNatural + totalWidth([...before, ...after]) > avail) after.length = 0;

    const shared = Math.max(0, avail - totalWidth([...before, ...after]));
    const labelFits = labelNatural <= shared;
    const labelText = labelFits ? item.label : truncateEnd(item.label, shared);

    const label = new TextLabelElement(labelText);
    applyMatchHighlight(label, labelText, item.labelMatchRanges ?? []);
    row.addChild(label, { width: hflexFixed(new DisplayLine(labelText).displayWidth), height: 1 });

    row.addChild(new FillerElement(), { width: hflexFill(), height: 1 });

    const description = buildDescription(item, labelFits ? shared - labelNatural : 0);

    for (const part of [...before, ...(description ? [description] : []), ...after]) {
        row.addChild(part, { width: hflexFixed(textWidth(part)), height: 1 });
    }

    row.addChild(new FillerElement(), { width: hflexFixed(CONTENT_PAD), height: 1 });

    return row;
}

function buildDescription(item: QuickPickItem, budget: number): TextLabelElement | null {
    const text = item.description;
    if (text === undefined || text === "") return null;
    const dirBudget = budget - GAP.length;
    if (dirBudget < 1) return null;
    const shown = new DisplayLine(text).displayWidth <= dirBudget ? text : abbreviatePath(text, dirBudget);
    const label = styled(`${GAP}${shown}`, "descriptionForeground");
    if (item.descriptionMatchRanges !== undefined) {
        const ranges = visibleRanges(text, shown, item.descriptionMatchRanges);
        applyMatchHighlight(
            label,
            label.getText(),
            ranges.map(([start, end]) => [start + GAP.length, end + GAP.length]),
        );
    }
    return label;
}

/**
 * Ranges in `text` → in `shown`: `abbreviatePath` keeps its head and its tail around one ellipsis. Text shown in full
 * has none: it is all tail, not shifted.
 */
function visibleRanges(text: string, shown: string, ranges: readonly [number, number][]): readonly [number, number][] {
    const ellipsis = shown.indexOf("…");
    // The leading slash of an absolute path is dropped.
    const headOffset = text.indexOf(shown.slice(0, ellipsis));
    const tailOffset = text.length - shown.length;
    return ranges.flatMap(([start, end]): [number, number][] => [
        [Math.max(start - headOffset, 0), Math.min(end - headOffset, ellipsis)],
        [Math.max(start - tailOffset, ellipsis + 1), end - tailOffset],
    ]);
}

function styled(text: string, fg: string): TextLabelElement {
    const label = new TextLabelElement(text);
    label.style = dimmed(fg);
    return label;
}

function textWidth(label: TextLabelElement): number {
    return new DisplayLine(label.getText()).displayWidth;
}

/** Ranges are code-unit offsets into the original label; nothing past the end of truncated text is highlighted. */
function applyMatchHighlight(label: TextLabelElement, text: string, ranges: readonly [number, number][]): void {
    for (const [start, end] of ranges) {
        for (let i = start; i < Math.min(end, text.length); i++) {
            label.setCharStyle(i, { fg: "list.highlightForeground" });
        }
    }
}
