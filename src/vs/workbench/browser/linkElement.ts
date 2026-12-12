import { DisplayLine } from "@tuidom/core/common/displayLine";
import { StyleFlags } from "@tuidom/core/common/styleFlags";
import type { TUIEventBase } from "@tuidom/core/dom/events/tuiEventBase";
import { TUIKeyboardEvent } from "@tuidom/core/dom/events/tuiKeyboardEvent";
import type { AnyStyleToken } from "@tuidom/core/dom/styles/styleTokens";
import type { RenderContext } from "@tuidom/core/dom/tuiElement";
import { TUIElement } from "@tuidom/core/dom/tuiElement";
import { wrapText } from "@tuidom/elements/completionlist/completionDetailsElement";

/**
 * Focus and keyboard activation of one link in text (upstream `<a tabIndex=0>`). The owner paints the
 * label (it may wrap over several rows) and takes the clicks on it, so this element has no area of its own.
 */
export class LinkElement extends TUIElement {
    public enabled = true;

    public constructor(
        owner: TUIElement,
        public readonly activate: () => void,
    ) {
        super();
        this.focusable = true;
        // The owner paints the label: its focus look follows this element's focus.
        const repaint = (): void => {
            owner.markDirty();
        };
        this.addEventListener("focus", repaint);
        this.addEventListener("blur", repaint);
    }

    /** Enter and Space, as on a button. */
    protected override performDefaultAction(event: TUIEventBase): void {
        if (event.type !== "keydown" || !(event instanceof TUIKeyboardEvent)) return;
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        this.activate();
    }
}

/** A run of a wrapped line: plain text (`link: -1`) or the label of link number `link`. */
export interface ILinkedSegment {
    readonly text: string;
    readonly link: number;
}

/**
 * `wrapText` of text with links in it, one segment per run of one owner; links are numbered in order from
 * `firstLink`. Wrapping only drops whitespace (a run of it becomes one space or a line break), so the lines
 * are walked against the source to find each character's owner.
 */
export function wrapLinked(
    nodes: readonly (string | { readonly label: string })[],
    width: number,
    firstLink = 0,
): ILinkedSegment[][] {
    let text = "";
    const owners: number[] = [];
    let links = firstLink;
    for (const node of nodes) {
        const label = typeof node === "string" ? node : node.label;
        const owner = typeof node === "string" ? -1 : links++;
        text += label;
        owners.push(...new Array<number>(label.length).fill(owner));
    }
    const result: ILinkedSegment[][] = [];
    let position = 0;
    const skipSpaces = (): void => {
        // `charAt` past the end is "", not a space.
        while (/\s/.test(text.charAt(position))) position++;
    };
    for (const line of wrapText(text, width)) {
        skipSpaces();
        const segments: ILinkedSegment[] = [];
        for (const char of line) {
            const link = owners[position];
            const last = segments.at(-1);
            if (last?.link === link) segments[segments.length - 1] = { text: last.text + char, link };
            else segments.push({ text: char, link });
            if (char === " ") skipSpaces();
            else position += char.length;
        }
        result.push(segments);
    }
    return result;
}

/** The link under column `column` of a line drawn from column `x`; -1 for plain text or past the end. */
export function linkAtColumn(segments: readonly ILinkedSegment[], x: number, column: number): number {
    let start = x;
    for (const segment of segments) {
        const end = start + new DisplayLine(segment.text).displayWidth;
        if (column >= start && column < end) return segment.link;
        start = end;
    }
    return -1;
}

/**
 * Draws a wrapped line at `(x, y)` in `owner`'s colors. A link is upstream `.monaco-link`: `linkFg`,
 * underlined; focused like a focused button, dimmed when disabled.
 */
export function drawLinkedLine(
    context: RenderContext,
    owner: TUIElement,
    position: { readonly x: number; readonly y: number },
    segments: readonly ILinkedSegment[],
    links: readonly LinkElement[],
    linkFg: AnyStyleToken,
): void {
    const { fg, bg } = owner.resolvedStyle;
    let x = position.x;
    for (const segment of segments) {
        const style = segment.link < 0 ? { fg, bg } : linkStyle(owner, links[segment.link], bg, linkFg);
        // No `maxWidth`: lines are already wrapped to the owner's width, its clip cuts the rest.
        x += context.drawText(x, position.y, segment.text, style);
    }
}

function linkStyle(
    owner: TUIElement,
    link: LinkElement,
    bg: number,
    linkFg: AnyStyleToken,
): { fg: number; bg: number; style: number } {
    if (!link.enabled) return { fg: owner.styleVar("disabledForeground"), bg, style: StyleFlags.None };
    if (link.isFocused) {
        return {
            fg: owner.styleVar("button.foreground"),
            bg: owner.styleVar("button.background"),
            style: StyleFlags.Underline,
        };
    }
    return { fg: owner.styleVar(linkFg), bg, style: StyleFlags.Underline };
}
