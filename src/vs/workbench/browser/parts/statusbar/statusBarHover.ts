import type { ITerminalBackend } from "@tuidom/core/backend/iTerminalBackend";
import { Point } from "@tuidom/core/common/geometryPromitives";
import type { TUIKeyboardEvent } from "@tuidom/core/dom/events/tuiKeyboardEvent";
import type { OverlaySessionHandle } from "@tuidom/core/dom/overlayLayer";
import type { TUIElement } from "@tuidom/core/dom/tuiElement";
import type { BodyElement } from "@tuidom/elements/body/bodyElement";

import { disposableTimeout } from "../../../../base/common/async.ts";
import { Disposable, MutableDisposable } from "../../../../base/common/lifecycle.ts";
import type { LinkedTextNode } from "../../../../base/common/linkedText.ts";
import type { IConfigurationService } from "../../../../platform/configuration/common/iConfigurationService.ts";
import { IConfigurationServiceDIToken } from "../../../../platform/configuration/common/iConfigurationServiceDIToken.ts";
import type { ContextKeyService } from "../../../../platform/contextkey/common/contextKeyService.ts";
import { ContextKeyServiceDIToken } from "../../../../platform/contextkey/common/contextKeyService.ts";
import { HOVER_BOX_DEFAULT_MAX_WIDTH } from "../../../../platform/hover/browser/hoverBox.ts";
import { type HoverBlock, HoverElement } from "../../../../platform/hover/browser/hoverElement.ts";
import { splitMarkdownSectionsLinked } from "../../../../platform/hover/common/markdownPlainText.ts";
import { token } from "../../../../platform/instantiation/common/diContainer.ts";
import type { KeybindingRegistry } from "../../../../platform/keybinding/common/keybindingRegistry.ts";
import { KeybindingRegistryDIToken } from "../../../../platform/keybinding/common/keybindingRegistry.ts";
import { isModifierKey } from "../../../../platform/keybinding/common/modifierKeys.ts";
import { TerminalBackendDIToken } from "../../../../platform/terminal/common/terminalBackendDIToken.ts";
import type { IProductIconService } from "../../../../platform/theme/common/productIconService.ts";
import { ProductIconServiceDIToken } from "../../../../platform/theme/common/productIconService.ts";
import type { LayoutService } from "../../../services/layout/browser/layoutService.ts";
import { LayoutServiceDIToken } from "../../../services/layout/browser/layoutService.ts";
import {
    linkTargetOf,
    type OpenerService,
    OpenerServiceDIToken,
} from "../../../services/opener/browser/openerService.ts";
import type {
    IStatusBarEntry,
    IStatusBarMarkdownTooltip,
    StatusBarTooltip,
} from "../../../services/statusbar/common/statusBarService.ts";

export const StatusBarHoverDIToken = token<StatusBarHover>("StatusBarHover");

/** Upstream `WorkbenchHoverDelegate`'s `instantHover` window: a hover closed this recently opens the next at once. */
const INSTANT_HOVER_MS = 200;
/** Upstream statusbar's `appearance.maxHeightRatio`. */
const MAX_HEIGHT_RATIO = 0.9;
/** Upstream `CompositeMouseTracker`'s `_hideDelay`: a popup with links outlives the mouse leaving it by this much. */
const STICKY_HIDE_MS = 200;
/** Upstream markdown renderer's `allowedLinkSchemes`, `command` aside: it needs a trusted string. */
const LINK_SCHEMES = new Set(["http", "https", "mailto", "file"]);

/**
 * Upstream `markdownRenderer`: an `href` the popup will open. `command:` needs `isTrusted` or the command among
 * its `enabledCommands`; any other scheme is not a link at all.
 */
function isClickable(href: string, trust: IStatusBarMarkdownTooltip["isTrusted"]): boolean {
    const scheme = /^([a-z][\w+.-]*):/i.exec(href)?.[1].toLowerCase();
    if (scheme === undefined) return false;
    if (LINK_SCHEMES.has(scheme)) return true;
    if (scheme !== "command" || trust === undefined || trust === false) return false;
    if (trust === true) return true;
    const target = linkTargetOf(href);
    return "command" in target && trust.enabledCommands.includes(target.command);
}

/**
 * Upstream `hideOnHover: !containsLink` (`hoverWidget.ts`): its naive check, any `](` or `</a>` in markdown,
 * lets the mouse move from the entry onto the popup.
 */
function isSticky(tooltip: StatusBarTooltip | undefined): boolean {
    return typeof tooltip === "object" && (tooltip.value.includes("](") || tooltip.value.includes("</a>"));
}

/**
 * Upstream's hover widget: a string is `textContent`, markdown goes through the markdown renderer. There is
 * no renderer here, so markdown is plain text as in the editor hover, links aside (a link it may not open is
 * its label); `supportThemeIcons` draws `$(name)` (an escaped `\$(name)` stays literal) before the markup is
 * stripped.
 */
export function statusBarTooltipBlocks(
    tooltip: StatusBarTooltip | undefined,
    icons: IProductIconService,
): HoverBlock[] {
    if (tooltip === undefined) return [];
    if (typeof tooltip === "string") return [tooltip];
    const value = tooltip.supportThemeIcons === true ? icons.renderCodicons(tooltip.value) : tooltip.value;
    return splitMarkdownSectionsLinked(value).map((nodes) =>
        nodes.map(
            (node): LinkedTextNode =>
                typeof node === "string" || isClickable(node.href, tooltip.isTrusted) ? node : node.label,
        ),
    );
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
 * reports the mouse and every re-render. A markdown tooltip with links lets the mouse onto the popup to click
 * them: it closes {@link STICKY_HIDE_MS} after the mouse is off both the entry and the popup.
 */
export class StatusBarHover extends Disposable {
    public static dependencies = [
        LayoutServiceDIToken,
        IConfigurationServiceDIToken,
        ProductIconServiceDIToken,
        KeybindingRegistryDIToken,
        ContextKeyServiceDIToken,
        TerminalBackendDIToken,
        OpenerServiceDIToken,
    ] as const;

    public readonly view = new HoverElement();

    private target: IHoverTarget | null = null;
    /** The show `enter` scheduled; `sync` may change the target's tooltip meanwhile. */
    private readonly pending = this.register(new MutableDisposable());
    /** The close a sticky popup waits for while the mouse is off the entry and the popup. */
    private readonly pendingHide = this.register(new MutableDisposable());
    private overLabel = false;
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
        opener: Pick<OpenerService, "open">,
    ) {
        super();
        this.view.id = "statusBarHover";
        this.view.onDidClickLink = (link) => {
            opener.open(link.href);
        };
        this.view.addEventListener("mouseenter", () => {
            this.pendingHide.clear();
        });
        this.view.addEventListener("mouseleave", () => {
            this.hideLater();
        });
        // The popup is anchored to where the bar was; after a resize that row is somewhere else.
        // One hover per window, like the backend: nobody unsubscribes.
        backend.onResize(() => {
            this.mouseDown();
        });
        this.register({
            dispose: () => {
                this.session?.dispose();
            },
        });
    }

    public isOpen(): boolean {
        return this.session?.isOpen() === true;
    }

    /**
     * The label's mouseleave comes first, so nothing is pending here and only a sticky popup is open: back on its
     * entry it stays, another entry replaces it.
     */
    public enter(label: TUIElement, entry: IStatusBarEntry): void {
        this.overLabel = true;
        if (this.isOpen() && this.target?.label === label) {
            this.pendingHide.clear();
            return;
        }
        this.mouseDown();
        const target: IHoverTarget = { label, entryId: entry.id, tooltip: entry.tooltip };
        this.target = target;
        // Nothing is open here, so the view is free to tell whether there is anything to show.
        this.view.setBlocks(statusBarTooltipBlocks(entry.tooltip, this.icons));
        if (this.view.isEmpty) return;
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
        this.overLabel = false;
        this.pending.clear();
        if (this.isOpen() && isSticky(this.target?.tooltip)) {
            this.hideLater();
            return;
        }
        this.mouseDown();
    }

    /** Upstream `mousedown` on the entry (and an unbound key, a resize): the click still runs. */
    public mouseDown(): void {
        this.pending.clear();
        this.pendingHide.clear();
        this.close();
        if (!this.overLabel) this.target = null;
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
        target.tooltip = entry.tooltip;
        if (!this.isOpen()) return;
        // Links gone while the mouse is on the popup: it closes as a plain one would have on leaving the entry.
        if (!this.overLabel && !isSticky(target.tooltip)) this.mouseDown();
        else this.show(target);
    }

    private hideLater(): void {
        if (!this.isOpen()) return;
        this.pendingHide.value = disposableTimeout(() => {
            this.mouseDown();
        }, STICKY_HIDE_MS);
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
        // Stryker disable next-line ConditionalExpression: equivalent — a second session replaces the first for the same element at the same anchor, and a second keydown listener closes the same popup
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
