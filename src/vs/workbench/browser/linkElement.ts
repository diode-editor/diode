import { StyleFlags } from "@tuidom/core/common/styleFlags";
import type { TUIEventBase } from "@tuidom/core/dom/events/tuiEventBase";
import { TUIKeyboardEvent } from "@tuidom/core/dom/events/tuiKeyboardEvent";
import type { AnyStyleToken } from "@tuidom/core/dom/styles/styleTokens";
import type { RenderContext } from "@tuidom/core/dom/tuiElement";
import { TUIElement } from "@tuidom/core/dom/tuiElement";

import type { ILinkedSegment } from "../../platform/hover/browser/linkedLines.ts";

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
