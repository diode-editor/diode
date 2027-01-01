import { BoxConstraints, Size } from "@tuidom/core/common/geometryPromitives";
import { TUIElement } from "@tuidom/core/dom/tuiElement";
import { TextLabelElement } from "@tuidom/elements/text/textLabelElement";

import { RunOnceScheduler } from "../../../../base/common/async.ts";
import { SPINNER_FRAMES } from "../../../../platform/progress/common/progressService.ts";

import { QuickInputButtonBarElement } from "./quickInputButtonBarElement.ts";
import { DISABLED_STATE } from "./quickInputDisabledStyle.ts";

/** Buttons never squeeze the query below this. */
const MIN_QUERY_WIDTH = 10;

/** Upstream `busyDelay`: a quick answer shows no progress. */
const BUSY_DELAY_MS = 800;

/** Same pace as a toast's spinner. */
const BUSY_SPINNER_INTERVAL_MS = 100;

/** Between the OK button and what is left of it. */
const OK_GAP = 1;

/**
 * The query line, the busy spinner, the buttons at its end (`location: Input`), the ones to the right of it
 * (`Inline`) and the OK button.
 */
export class QuickPickQueryRowElement extends TUIElement {
    public readonly inputButtons = new QuickInputButtonBarElement();
    public readonly inlineButtons = new QuickInputButtonBarElement();

    /** A label and not a `ButtonElement`: the picker handles the clicks, and the focus stays in the query. Empty when off. */
    public readonly okButton = new TextLabelElement("");

    /** Upstream runs a progress bar under the field; a terminal shows a spinner. Empty while there is nothing to show. */
    private readonly spinner = new TextLabelElement("");
    private frame = 0;
    /** Scheduled while busy: after the delay, then for every next frame. */
    private readonly spin = new RunOnceScheduler(() => {
        this.spinner.setText(` ${SPINNER_FRAMES[this.frame]}`);
        this.frame = (this.frame + 1) % SPINNER_FRAMES.length;
        this.spin.schedule();
    }, BUSY_SPINNER_INTERVAL_MS);

    public constructor(private readonly query: TUIElement) {
        super();
        this.spinner.style = { fg: "descriptionForeground" };
        this.okButton.style = {
            fg: "button.foreground",
            bg: "button.background",
            when: [
                { states: ["hover"], bg: "button.hoverBackground" },
                { states: [`in:${DISABLED_STATE}`], fg: "disabledForeground", bg: "button.secondaryBackground" },
            ],
        };
        for (const child of [query, this.spinner, this.inputButtons, this.inlineButtons, this.okButton]) {
            this.appendChild(child);
        }
    }

    /** `undefined` takes the button away. */
    public setOkLabel(label: string | undefined): void {
        this.okButton.setText(label === undefined ? "" : `[ ${label} ]`);
    }

    public setBusy(busy: boolean): void {
        if (busy === this.spin.isScheduled()) return;
        if (busy) {
            this.frame = 0;
            this.spin.schedule(BUSY_DELAY_MS);
            return;
        }
        this.spin.cancel();
        this.spinner.setText("");
    }

    protected override performLayout(constraints: BoxConstraints): Size {
        const size = super.performLayout(constraints);
        const room = size.width - MIN_QUERY_WIDTH;
        const inputWidth = this.inputButtons.fittingWidth(room);
        const inlineWidth = this.inlineButtons.fittingWidth(room - inputWidth);
        // Last in line for the room: Enter does the same, the other buttons have no key.
        const okLabelWidth = this.okButton.getMaxIntrinsicWidth(1);
        const okFits = okLabelWidth > 0 && okLabelWidth + OK_GAP <= room - inputWidth - inlineWidth;
        const okWidth = okFits ? okLabelWidth : 0;
        const okGap = okFits ? OK_GAP : 0;
        // The spinner takes its columns from the query: a button must not move or vanish when it appears.
        const spinnerWidth = this.spinner.getMaxIntrinsicWidth(1);
        const queryWidth = size.width - spinnerWidth - inputWidth - inlineWidth - okGap - okWidth;
        let x = 0;
        for (const [child, width] of [
            [this.query, queryWidth],
            [this.spinner, spinnerWidth],
            [this.inputButtons, inputWidth],
            [this.inlineButtons, inlineWidth],
        ] as const) {
            this.layoutChild(child, x, 0, BoxConstraints.tight(new Size(width, 1)));
            x += width;
        }
        this.layoutChild(this.okButton, x + okGap, 0, BoxConstraints.tight(new Size(okWidth, 1)));
        return size;
    }
}
