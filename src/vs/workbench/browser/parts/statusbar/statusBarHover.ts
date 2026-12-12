import type { ITerminalBackend } from "@tuidom/core/backend/iTerminalBackend";
import { Point } from "@tuidom/core/common/geometryPromitives";
import type { TUIKeyboardEvent } from "@tuidom/core/dom/events/tuiKeyboardEvent";
import type { OverlaySessionHandle } from "@tuidom/core/dom/overlayLayer";
import type { TUIElement } from "@tuidom/core/dom/tuiElement";

import { RunOnceScheduler } from "../../../../base/common/async.ts";
import { Disposable } from "../../../../base/common/lifecycle.ts";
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
    if (typeof a !== "object" || typeof b !== "object") return a === b;
    return a.value === b.value && a.supportThemeIcons === b.supportThemeIcons;
}

interface IHoverTarget {
    readonly label: TUIElement;
    readonly entryId: string;
    tooltip: StatusBarTooltip | undefined;
    /** Upstream shows on `mouseover`: once pressed, or entered with no tooltip, the popup waits for the next entry. */
    armed: boolean;
}

/**
 * Upstream `IHoverService.setupManagedHover` for status bar entries: the popup opens above the entry under the
 * mouse after `workbench.hover.delay`, takes no focus and closes when the mouse leaves, a mouse button goes down
 * on the entry or an unbound key is pressed. {@link StatusBarComponent} reports the mouse and every re-render.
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
    private readonly pending = this.register(
        new RunOnceScheduler(() => {
            this.show();
        }, 0),
    );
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
                this.close();
                this.session?.dispose();
            },
        });
    }

    public isOpen(): boolean {
        return this.session?.isOpen() === true;
    }

    /** The entry label under the mouse: after a re-render the bar tells {@link sync} what it shows now. */
    public get hoveredLabel(): TUIElement | null {
        return this.target?.label ?? null;
    }

    public enter(label: TUIElement, entry: IStatusBarEntry): void {
        // After the leave: moving from one entry to the next, its mouseleave closes the open popup first.
        this.leave();
        const instant = Date.now() - this.closedAt < INSTANT_HOVER_MS;
        const armed = statusBarTooltipBlocks(entry.tooltip, this.icons).some((block) => block.trim() !== "");
        this.target = { label, entryId: entry.id, tooltip: entry.tooltip, armed };
        if (!armed) return;
        const delay = instant ? 0 : this.configuration.get("workbench.hover.delay");
        if (delay <= 0) {
            this.show();
            return;
        }
        this.pending.schedule(delay);
    }

    public leave(): void {
        this.pending.cancel();
        this.close();
        this.target = null;
    }

    /** Upstream `mousedown` on the entry (and a resize, an unbound key): the popup waits for the next entry. */
    public mouseDown(): void {
        this.pending.cancel();
        this.close();
        if (this.target !== null) this.target.armed = false;
    }

    /**
     * The bar re-rendered; `entry` is what the hovered label shows now (`null`: nothing). A different entry
     * under the mouse is the hovered one gone; a new tooltip replaces the open one in place.
     */
    public sync(entry: IStatusBarEntry | null): void {
        const target = this.target;
        if (target === null) return;
        if (entry?.id !== target.entryId) {
            this.mouseDown();
            return;
        }
        if (sameTooltip(entry.tooltip, target.tooltip)) return;
        target.tooltip = entry.tooltip;
        if (this.isOpen()) this.show();
    }

    /** The popup's bottom border sits right above the entry; the layer moves it left at the screen's right edge. */
    private show(): void {
        const target = this.target;
        if (target?.armed !== true) return;
        const blocks = statusBarTooltipBlocks(target.tooltip, this.icons);
        this.view.setBlocks(blocks);
        if (this.view.isEmpty) {
            this.close();
            return;
        }
        const handle = this.ensureSession();
        const anchor = target.label.globalPosition;
        const screen = this.layoutService.mainContainer.overlayLayer.layoutSize;
        this.view.maxWidth = Math.min(HOVER_BOX_DEFAULT_MAX_WIDTH, screen.width);
        this.view.maxHeight = Math.min(Math.floor(screen.height * MAX_HEIGHT_RATIO), anchor.y);
        // Below the last row the layer finds no room and flips the popup above the anchor.
        handle.setAnchor({ screenX: anchor.x, screenY: anchor.y, preferBelow: true });
        if (!handle.isOpen()) {
            handle.open();
            this.layoutService.mainContainer.addEventListener("keydown", this.onKeyDown, { capture: true });
        }
    }

    private close(): void {
        if (!this.isOpen()) return;
        this.session?.close();
        this.layoutService.mainContainer.removeEventListener("keydown", this.onKeyDown, { capture: true });
        this.closedAt = Date.now();
    }

    private ensureSession(): OverlaySessionHandle {
        this.session ??= this.layoutService.mainContainer.overlayLayer.createSession(this.view, new Point(0, 0), {
            visible: false,
            capturesKeyboard: false,
            pointerPolicy: "passthrough",
        });
        return this.session;
    }

    /**
     * Upstream `_keyDown`: a key with no binding closes the popup and still goes where it was going; a bound key
     * and a lone modifier leave it open.
     */
    private readonly onKeyDown = (event: TUIKeyboardEvent): void => {
        if (isModifierKey(event.key)) return;
        if (this.keybindings.softResolveKey(event, this.contextKeys).kind !== "none") return;
        this.mouseDown();
    };
}
