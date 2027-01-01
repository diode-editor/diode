import { Point } from "@tuidom/core/common/geometryPromitives";
import type { OverlaySessionHandle } from "@tuidom/core/dom/overlayLayer";
import type { TUIElement } from "@tuidom/core/dom/tuiElement";
import type { BodyElement } from "@tuidom/elements/body/bodyElement";
import { MenuBarElement } from "@tuidom/elements/menu/menuBarElement";

import { token } from "../../../../platform/instantiation/common/diContainer.ts";
import { Component } from "../../component.ts";

import type { QuickInputHoverService } from "./quickInputButtonHover.ts";
import { QuickPickElement } from "./quickPickElement.ts";

export const QuickInputComponentDIToken = token<QuickInputComponent>("QuickInputComponent");

/**
 * Owns the SINGLE {@link QuickPickElement} and its overlay session: the widget is shared by
 * QuickInputService and QuickOpenService, and at most one is open at a time.
 */
export class QuickInputComponent extends Component {
    public static dependencies = [] as const;

    public readonly view: QuickPickElement;

    /** Fires on ANY session close, so cancellation reaches whoever opened the picker through one path. */
    public onDidClose: (() => void) | null = null;

    /** `workbench.quickOpen.closeOnFocusLost`; the workbench supplies it. */
    public closeOnFocusLost: () => boolean = () => true;

    /** Upstream `returnFocus`: takes the focus when what had it before the picker is gone. */
    public returnFocus: () => void = () => undefined;

    private host: BodyElement | null = null;
    private session: OverlaySessionHandle | null = null;
    /** Upstream `previousFocusElement`: gets the focus back on close; the last one the user clicked, not the first. */
    private previousFocus: TUIElement | null = null;

    public constructor() {
        super();
        this.view = new QuickPickElement();
        this.view.id = "quickInput";
        this.register({
            dispose: () => {
                this.view.setBusy(false);
                this.session?.dispose();
                this.session = null;
            },
        });
    }

    /**
     * Gives the buttons their tooltips. Not a dependency: the hover service opens links in the editors, whose file
     * dialogs are this picker.
     */
    public attachHover(hover: QuickInputHoverService): void {
        this.view.attachHover(hover);
    }

    /** Must be called before the picker is first shown. */
    public attachHost(host: BodyElement): void {
        this.host = host;
        this.session = host.overlayLayer.createSession(this.view, new Point(0, 0), {
            visible: false,
            closeOnEscape: true,
            shouldCloseOnEscape: () => !this.staysOpen() || this.hasFocus(),
            pointerPolicy: "close-on-outside",
            ownsTarget: () => this.staysOpen(),
            // Depends on the focus, so the workbench asks `hasFocus` instead.
            capturesKeyboard: false,
            onClose: () => {
                this.view.resetButtonHover();
                this.view.setBusy(false);
                this.restoreFocus(host);
                this.onDidClose?.();
            },
        });
        this.view.addEventListener("focus", (event) => {
            const from = event.relatedTarget;
            // Tab can leave a picker that a click would close; the user has not gone to work elsewhere.
            if (from === null || !this.staysOpen()) return;
            // The menu bar, a menu or a dialog over the picker only borrows the focus; the picker is in that layer too.
            if (from instanceof MenuBarElement || from.getAncestorPath().includes(host.overlayLayer)) return;
            this.previousFocus = from;
        });
    }

    public isOpen(): boolean {
        return this.session?.isOpen() ?? false;
    }

    /** An open picker the user has clicked away from does not: the keys belong to what has the focus. */
    public hasFocus(): boolean {
        const active = this.host?.focusManager?.activeElement ?? null;
        return this.isOpen() && active !== null && this.contains(active);
    }

    /** Without an attached host, positioning and the session are no-ops. */
    public show(): void {
        this.updatePosition();
        this.previousFocus = this.host?.focusManager?.activeElement ?? null;
        this.session?.open();
        this.view.focus();
    }

    /** No-op if already closed. */
    public hide(): void {
        if (this.session?.isOpen()) {
            this.session.close();
        }
    }

    private staysOpen(): boolean {
        return this.view.ignoreFocusOut || !this.closeOnFocusLost();
    }

    private contains(element: TUIElement): boolean {
        return element.getAncestorPath().includes(this.view);
    }

    /** A focus moved elsewhere stays there. */
    private restoreFocus(host: BodyElement): void {
        const previous = this.previousFocus;
        // Not kept while closed: it would hold a closed editor with its document.
        this.previousFocus = null;
        const active = host.focusManager?.activeElement ?? null;
        if (active !== null && !this.contains(active)) return;
        // Closed or hidden while the picker stayed open.
        if (previous?.getRoot() !== host || previous.getAncestorPath().some(({ hidden }) => hidden)) {
            this.returnFocus();
            return;
        }
        previous.focus();
    }

    private updatePosition(): void {
        if (!this.host) return;

        const screenW = this.host.layoutSize.width;
        const screenH = this.host.layoutSize.height;

        const width = Math.min(80, Math.max(40, screenW - 4));
        const px = Math.max(0, Math.floor((screenW - width) / 2));
        // Below the menu bar (row 0).
        const py = Math.max(1, Math.floor(screenH * 0.1));

        this.view.preferredWidth = width;
        this.session?.setPosition(new Point(px, py));
    }
}
