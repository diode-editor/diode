import type { ITerminalBackend } from "@tuidom/core/backend/iTerminalBackend";
import { Point } from "@tuidom/core/common/geometryPromitives";
import type { TUIKeyboardEvent } from "@tuidom/core/dom/events/tuiKeyboardEvent";
import type { OverlaySessionHandle } from "@tuidom/core/dom/overlayLayer";
import type { TUIElement } from "@tuidom/core/dom/tuiElement";
import type { BodyElement } from "@tuidom/elements/body/bodyElement";

import { disposableTimeout } from "../../../../base/common/async.ts";
import { Disposable, MutableDisposable } from "../../../../base/common/lifecycle.ts";
import type { IConfigurationService } from "../../../../platform/configuration/common/iConfigurationService.ts";
import { IConfigurationServiceDIToken } from "../../../../platform/configuration/common/iConfigurationServiceDIToken.ts";
import type { ContextKeyService } from "../../../../platform/contextkey/common/contextKeyService.ts";
import { ContextKeyServiceDIToken } from "../../../../platform/contextkey/common/contextKeyService.ts";
import { HOVER_BOX_DEFAULT_MAX_WIDTH } from "../../../../platform/hover/browser/hoverBox.ts";
import { HoverElement } from "../../../../platform/hover/browser/hoverElement.ts";
import { splitMarkdownSections } from "../../../../platform/hover/common/markdownPlainText.ts";
import { token } from "../../../../platform/instantiation/common/diContainer.ts";
import type { KeybindingRegistry } from "../../../../platform/keybinding/common/keybindingRegistry.ts";
import { KeybindingRegistryDIToken } from "../../../../platform/keybinding/common/keybindingRegistry.ts";
import { isModifierKey } from "../../../../platform/keybinding/common/modifierKeys.ts";
import { TerminalBackendDIToken } from "../../../../platform/terminal/common/terminalBackendDIToken.ts";
import type { IProductIconService } from "../../../../platform/theme/common/productIconService.ts";
import { ProductIconServiceDIToken } from "../../../../platform/theme/common/productIconService.ts";
import type { LayoutService } from "../../../services/layout/browser/layoutService.ts";
import { LayoutServiceDIToken } from "../../../services/layout/browser/layoutService.ts";
import type { IStatusBarEntry, StatusBarTooltip } from "../../../services/statusbar/common/statusBarService.ts";

export const StatusBarHoverDIToken = token<StatusBarHover>("StatusBarHover");

/** Upstream `WorkbenchHoverDelegate`'s `instantHover` window: a hover closed this recently opens the next at once. */
const INSTANT_HOVER_MS = 200;
/** Upstream statusbar's `appearance.maxHeightRatio`. */
const MAX_HEIGHT_RATIO = 0.9;

/**
 * Upstream's hover widget: a string is `textContent`, markdown goes through the markdown renderer. There is
 * no renderer here, so markdown is plain text as in the editor hover; `supportThemeIcons` draws `$(name)`
 * (an escaped `\$(name)` stays literal) before the markup is stripped.
 */
export function statusBarTooltipBlocks(tooltip: StatusBarTooltip | undefined, icons: IProductIconService): string[] {
    if (tooltip === undefined) return [];
    if (typeof tooltip === "string") return [tooltip];
    const value = tooltip.supportThemeIcons === true ? icons.renderCodicons(tooltip.value) : tooltip.value;
    return splitMarkdownSections(value);
}

/** Extensions send a fresh object on every update (Rainbow CSV: every cursor move): compare what is shown. */
function sameTooltip(a: StatusBarTooltip | undefined, b: StatusBarTooltip | undefined): boolean {
    if (typeof a === "object" && typeof b === "object") {
        return a.value === b.value && a.supportThemeIcons === b.supportThemeIcons;
    }
    return a === b;
}

function isEmptyTooltip(tooltip: StatusBarTooltip | undefined, icons: IProductIconService): boolean {
    return statusBarTooltipBlocks(tooltip, icons).every((block) => block.trim() === "");
}

interface IHoverTarget {
    readonly label: TUIElement;
    readonly entryId: string;
    tooltip: StatusBarTooltip | undefined;
}

/**
 * Upstream `IHoverService.setupManagedHover` for status bar entries: the popup opens above the entry under the
 * mouse after `workbench.hover.delay`, takes no focus and closes when the mouse leaves, a mouse button goes down
 * on the entry or an unbound key is pressed. Only entering an entry schedules a show (upstream's `mouseover`):
 * once closed, or entered with no tooltip, the popup waits for the next entry. {@link StatusBarComponent}
 * reports the mouse and every re-render.
 */
export class StatusBarHover extends Disposable {
    public static dependencies = [
        LayoutServiceDIToken,
        IConfigurationServiceDIToken,
        ProductIconServiceDIToken,
        KeybindingRegistryDIToken,
        ContextKeyServiceDIToken,
        TerminalBackendDIToken,
    ] as const;

    public readonly view = new HoverElement();

    private target: IHoverTarget | null = null;
    /** The show `enter` scheduled; `sync` may change the target's tooltip meanwhile. */
    private readonly pending = this.register(new MutableDisposable());
    private closedAt = Number.NEGATIVE_INFINITY;
    /** Created on first show: the bar is resolved before the workbench root (the overlay host) is attached. */
    private session: OverlaySessionHandle | null = null;

    public constructor(
        private readonly layoutService: LayoutService,
        private readonly configuration: IConfigurationService,
        private readonly icons: IProductIconService,
        private readonly keybindings: KeybindingRegistry,
        private readonly contextKeys: ContextKeyService,
        backend: ITerminalBackend,
    ) {
        super();
        this.view.id = "statusBarHover";
        // The popup is anchored to where the bar was; after a resize that row is somewhere else.
        // One hover per window, like the backend: nobody unsubscribes.
        backend.onResize(() => {
            this.mouseDown();
        });
        this.register({
            dispose: () => {
                this.mouseDown();
                this.session?.dispose();
            },
        });
    }

    public isOpen(): boolean {
        return this.session?.isOpen() === true;
    }

    /** The label's mouseleave comes first, so nothing is pending or open here. */
    public enter(label: TUIElement, entry: IStatusBarEntry): void {
        const target: IHoverTarget = { label, entryId: entry.id, tooltip: entry.tooltip };
        this.target = target;
        if (isEmptyTooltip(entry.tooltip, this.icons)) return;
        const instant = Date.now() - this.closedAt < INSTANT_HOVER_MS;
        const delay = instant ? 0 : this.configuration.get("workbench.hover.delay");
        if (delay <= 0) {
            this.show(target);
            return;
        }
        this.pending.value = disposableTimeout(() => {
            this.show(target);
        }, delay);
    }

    public leave(): void {
        this.mouseDown();
        this.target = null;
    }

    /** Upstream `mousedown` on the entry (and an unbound key, a resize): the click still runs. */
    public mouseDown(): void {
        this.pending.clear();
        this.close();
    }

    /**
     * The bar re-rendered; `entryOf` tells what the hovered label shows now (`null`: nothing). A different entry
     * under the mouse is the hovered one gone; a new tooltip replaces the open one in place.
     */
    public sync(entryOf: (label: TUIElement) => IStatusBarEntry | null): void {
        const target = this.target;
        if (target === null) return;
        const entry = entryOf(target.label);
        if (entry?.id !== target.entryId) {
            this.mouseDown();
            return;
        }
        if (sameTooltip(entry.tooltip, target.tooltip)) return;
        target.tooltip = entry.tooltip;
        if (this.isOpen()) this.show(target);
    }

    /** The popup's bottom border sits right above the entry; the layer moves it left at the screen's right edge. */
    private show(target: IHoverTarget): void {
        this.view.setBlocks(statusBarTooltipBlocks(target.tooltip, this.icons));
        if (this.view.isEmpty) {
            this.close();
            return;
        }
        const root = this.layoutService.mainContainer;
        const screen = root.overlayLayer.layoutSize;
        const anchor = target.label.globalPosition;
        this.view.maxWidth = Math.min(HOVER_BOX_DEFAULT_MAX_WIDTH, screen.width);
        this.view.maxHeight = Math.min(Math.floor(screen.height * MAX_HEIGHT_RATIO), anchor.y);
        // Below the last row the layer finds no room and flips the popup above the anchor.
        const session = this.ensureSession(root);
        session.setAnchor({ screenX: anchor.x, screenY: anchor.y });
        session.open();
    }

    private close(): void {
        const session = this.session;
        if (session?.isOpen() !== true) return;
        session.close();
        this.closedAt = Date.now();
    }

    private ensureSession(root: BodyElement): OverlaySessionHandle {
        if (this.session === null) {
            // Passthrough also leaves the keyboard to global shortcuts: the popup takes neither focus nor keys.
            this.session = root.overlayLayer.createSession(this.view, new Point(0, 0), {
                pointerPolicy: "passthrough",
            });
            // Capture: a widget that stops the key on its way does not keep the popup open.
            root.addEventListener("keydown", this.onKeyDown, { capture: true });
        }
        return this.session;
    }

    /**
     * Upstream `_keyDown`: a key with no binding closes the popup and still goes where it was going; a bound key
     * and a lone modifier leave it open.
     */
    private readonly onKeyDown = (event: TUIKeyboardEvent): void => {
        if (!this.isOpen() || isModifierKey(event.key)) return;
        if (this.keybindings.softResolveKey(event, this.contextKeys).kind !== "none") return;
        this.mouseDown();
    };
}
