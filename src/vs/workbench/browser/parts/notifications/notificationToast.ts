import type { TUIKeyboardEvent } from "@tuidom/core/dom/events/tuiKeyboardEvent";
import type { StyleColor } from "@tuidom/core/dom/styles/tuiStyle";
import { ButtonElement } from "@tuidom/elements/button/buttonElement";
import { HFlexElement, hflexFill, hflexFit, hflexFixed } from "@tuidom/elements/layout/hFlexElement";
import type { VStackElement } from "@tuidom/elements/layout/vStackElement";
import { TextLabelElement } from "@tuidom/elements/text/textLabelElement";

import { SPINNER_FRAMES } from "../../../../platform/progress/common/progressService.ts";
import { type IProductIconService, NERD_FONT_ICONS } from "../../../../platform/theme/common/productIconService.ts";
import type {
    IActiveNotification,
    NotificationSeverity,
} from "../../../services/notification/browser/notificationService.ts";
import type { LinkElement } from "../../linkElement.ts";
import { DialogComponent, type IDialogStyles } from "../dialogs/dialogComponent.ts";

import { NotificationMessageElement, TOAST_TEXT_WIDTH } from "./notificationMessageElement.ts";

const TOAST_STYLES: IDialogStyles = {
    bg: "notifications.background",
    fg: "notifications.foreground",
    borderFg: "notifications.border",
    descriptionFg: "descriptionForeground",
    warningFg: "notificationsWarningIcon.foreground",
    linkFg: "notificationLink.foreground",
};

/** Like `$(info)`/`$(warning)` upstream. */
const SEVERITY_HEADERS: Readonly<Record<NotificationSeverity, { readonly title: string; readonly fg: StyleColor }>> = {
    info: { title: "$(info) Information", fg: "notificationsInfoIcon.foreground" },
    warn: { title: "$(warning) Warning", fg: "notificationsWarningIcon.foreground" },
    error: { title: "$(error) Error", fg: "notificationsErrorIcon.foreground" },
};

/** Shared by all toasts: several can be shown at once, and selectors must match "any toast". */
export const TOAST_ELEMENT_ID = "notificationToast";

/** Like the "×" on an upstream toast (`notification.clear`). */
export const TOAST_CLOSE_LABEL = "×";

/** Same pace as the status bar spinner. */
export const TOAST_SPINNER_INTERVAL_MS = 100;

export const TOAST_HINT_FOCUSED = "←/→ · Enter — choose · Esc — close";

/**
 * A toast never takes focus, so first tell HOW to reach the buttons — otherwise
 * keyboard-only users cannot answer. The key combo comes from the current binding
 * (the user may rebind it); without a binding, name the command.
 */
export function toastUnfocusedHint(answerKeyLabel: string | undefined): string {
    if (answerKeyLabel === undefined) return '"Notifications: Focus Message" — reply';
    return `${answerKeyLabel} — reply`;
}

/**
 * A toast NEVER takes focus (as upstream): the message arrives unasked and must not
 * steal typing. Tab is handled here, not in the base class: the toast session is
 * passthrough, and without the interception focus would leave for the tree below —
 * for modal dialogs the session traps focus.
 */
export class NotificationToast extends DialogComponent {
    /** Index into `notification.items`. */
    public onSelect?: (index: number) => void;
    /** Closed without a choice (Escape). */
    public onClose?: () => void;
    /** A `[label](href)` link in the message was clicked or activated; the toast stays, nothing is answered. */
    public onOpenLink?: (href: string) => void;

    public notification: IActiveNotification;
    private readonly buttons: readonly ButtonElement[];
    private hint: TextLabelElement | null = null;
    private readonly unfocusedHint: string;
    private readonly stack: VStackElement;
    private message: NotificationMessageElement;
    /** Rows after the message: progress, spacer, buttons, hint. */
    private readonly tail: readonly (TextLabelElement | HFlexElement)[];
    private readonly progressLabel: TextLabelElement | null;
    private spinnerFrame = 0;

    public constructor(
        notification: IActiveNotification,
        answerKeyLabel?: string,
        icons: IProductIconService = NERD_FONT_ICONS,
    ) {
        super(TOAST_ELEMENT_ID);
        this.notification = notification;
        this.unfocusedHint = toastUnfocusedHint(answerKeyLabel);

        const header = SEVERITY_HEADERS[notification.severity];
        const stack = this.buildFrame(icons.renderCodicons(header.title), header.fg);
        this.stack = stack;
        const tail: (TextLabelElement | HFlexElement)[] = [];
        this.tail = tail;
        this.message = this.buildMessage();

        // Upstream shows a progress bar under the message: here a spinner, then the percent as text.
        this.progressLabel = notification.progress === undefined ? null : new TextLabelElement(SPINNER_FRAMES[0]);
        if (this.progressLabel !== null) {
            this.progressLabel.style = { fg: TOAST_STYLES.descriptionFg };
            tail.push(this.progressLabel);
            // Upstream animates only an infinite progress: the ticker stops at the first percent.
            const timer = setInterval(() => {
                if (this.percent !== undefined) {
                    clearInterval(timer);
                    return;
                }
                this.spinnerFrame = (this.spinnerFrame + 1) % SPINNER_FRAMES.length;
                this.renderProgress();
            }, TOAST_SPINNER_INTERVAL_MS);
            this.register({
                dispose: () => {
                    clearInterval(timer);
                },
            });
        }

        const answerButtons: ButtonElement[] = notification.items.map((title, index) => {
            const button = new ButtonElement(title);
            button.onActivate = () => this.onSelect?.(index);
            return button;
        });
        // Every toast has it, as upstream: a message must be dismissable right away,
        // without waiting for the timeout or opening the palette. A running progress has none
        // (upstream `notificationsViewer.ts`: `canClose` is false while there is progress).
        const closeButton = new ButtonElement(TOAST_CLOSE_LABEL);
        closeButton.onActivate = () => this.onClose?.();
        const buttons = notification.progress === undefined ? [...answerButtons, closeButton] : answerButtons;
        this.buttons = buttons;

        if (buttons.length > 0) {
            // Stryker disable next-line StringLiteral: row width spec — an empty string gives the same layout, the frame does not change
            tail.push(new TextLabelElement(""));
            for (const row of splitIntoRows(buttons)) tail.push(buildButtonRow(row));
        }
        if (answerButtons.length > 0) {
            const hint = new TextLabelElement(this.unfocusedHint);
            hint.style = { fg: TOAST_STYLES.descriptionFg };
            this.hint = hint;
            tail.push(hint);
            for (const button of buttons) this.trackHint(button);
        }
        this.layoutRows();
    }

    /**
     * A progress notification changes in place (upstream `updateMessage`, `progress.worked`):
     * rebuilding the toast would take the focus off its Cancel button on every report.
     */
    public update(notification: IActiveNotification): void {
        const sameMessage = notification.message === this.notification.message;
        this.notification = notification;
        // A bare `increment` is the common report: only the percent line changes.
        if (sameMessage) {
            this.renderProgress();
            return;
        }
        const focusedButton = this.buttons.find((button) => button.isFocused);
        const focusedLink = this.message.links.findIndex((link) => link.isFocused);
        this.message = this.buildMessage();
        this.layoutRows();
        focusedButton?.focus();
        // The link with the same number keeps the focus; without one it goes to the first button, if any.
        if (focusedLink >= 0) (this.message.links.at(focusedLink) ?? this.buttons.at(0))?.focus();
    }

    /** Links of the message, then the buttons: upstream's DOM order, which is its Tab order. */
    private get focusables(): readonly (LinkElement | ButtonElement)[] {
        return [...this.message.links, ...this.buttons];
    }

    private buildMessage(): NotificationMessageElement {
        const message = new NotificationMessageElement(this.notification.message, (href) => {
            this.onOpenLink?.(href);
        });
        for (const link of message.links) this.trackHint(link);
        return message;
    }

    /** When moving between links and buttons blur arrives before focus, so {@link syncHint} checks them all. */
    private trackHint(element: LinkElement | ButtonElement): void {
        const sync = (): void => {
            this.syncHint();
        };
        element.addEventListener("focus", sync);
        element.addEventListener("blur", sync);
    }

    /** The message may rewrap to another line count, so the rows are laid out anew. */
    private layoutRows(): void {
        this.stack.replaceChildren([]);
        this.stack.addChild(this.message, { width: "stretch", height: this.message.lineCount });
        for (const row of this.tail) this.stack.addChild(row, { width: "stretch", height: 1 });
        this.renderProgress();
    }

    private get percent(): number | undefined {
        return this.notification.progress?.percent;
    }

    private renderProgress(): void {
        const percent = this.percent;
        this.progressLabel?.setText(
            percent === undefined ? SPINNER_FRAMES[this.spinnerFrame] : `${String(Math.round(percent))}%`,
        );
    }

    /** Every toast has a close button; it does not make the toast a question. */
    public get isInteractive(): boolean {
        return this.notification.items.length > 0;
    }

    /** Called on a question or an interactive progress toast: both have a button. */
    public focusDefault(): void {
        this.buttons[0].focus();
    }

    /** "Focus Message" on a passive toast: its first link, else ×; a progress without Cancel and links has neither. */
    public focusFirst(): boolean {
        const first = this.focusables.at(0);
        first?.focus();
        return first !== undefined;
    }

    public hintText(): string | null {
        return this.hint?.getText() ?? null;
    }

    private syncHint(): void {
        const focused = this.focusables.some((element) => element.isFocused);
        this.hint?.setText(focused ? TOAST_HINT_FOCUSED : this.unfocusedHint);
    }

    protected override styles(): IDialogStyles {
        return TOAST_STYLES;
    }

    protected override rowButtons(): readonly ButtonElement[] {
        return this.buttons;
    }

    protected override onDismiss(): void {
        this.onClose?.();
    }

    protected override handleExtraKeydown(event: TUIKeyboardEvent): void {
        if (event.key !== "Tab") return;
        // Stryker disable next-line CallExpression: unobservable — layer Tab traversal does not fire in this session (checked by a test with a neighboring focusable), and the global Tab binding never reaches the editor since focus is not there. The call states that "the row handles Tab itself"
        event.preventDefault();
        const focusables = this.focusables;
        const focused = focusables.findIndex((element) => element.isFocused);
        const step = event.shiftKey ? -1 : 1;
        // Wrap around: the session is passthrough, and without it Tab would move focus out of the toast.
        const next = (focused + step + focusables.length) % focusables.length;
        focusables[next].focus();
    }
}

/** A row wider than the toast would squeeze its last buttons to nothing, the close button first. */
function splitIntoRows(buttons: readonly ButtonElement[]): ButtonElement[][] {
    const rows: ButtonElement[][] = [];
    let free = 0;
    for (const button of buttons) {
        const width = button.getMaxIntrinsicWidth(1);
        if (width + 1 > free) {
            rows.push([button]);
            free = TOAST_TEXT_WIDTH - width;
        } else {
            rows[rows.length - 1].push(button);
            free -= width + 1;
        }
    }
    return rows;
}

function buildButtonRow(buttons: readonly ButtonElement[]): HFlexElement {
    const row = new HFlexElement();
    row.addChild(new TextLabelElement(""), { width: hflexFill(), height: 1 });
    for (const [index, button] of buttons.entries()) {
        // Stryker disable next-line ConditionalExpression,EqualityOperator: an extra gap BEFORE the first button is invisible — a stretching spacer right-aligns the row and just gets one column shorter
        if (index > 0) row.addChild(new TextLabelElement(""), { width: hflexFixed(1), height: 1 });
        row.addChild(button, { width: hflexFit(), height: 1 });
    }
    return row;
}
