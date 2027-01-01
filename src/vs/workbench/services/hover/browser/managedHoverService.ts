import type { ITerminalBackend } from "@tuidom/core/backend/iTerminalBackend";
import { Point } from "@tuidom/core/common/geometryPromitives";
import type { TUIKeyboardEvent } from "@tuidom/core/dom/events/tuiKeyboardEvent";
import type { OverlaySessionHandle } from "@tuidom/core/dom/overlayLayer";
import type { BodyElement } from "@tuidom/elements/body/bodyElement";

import { disposableTimeout } from "../../../../base/common/async.ts";
import { CancellationTokenSource, type ICancellationToken } from "../../../../base/common/cancellation.ts";
import { Disposable, MutableDisposable, toDisposable } from "../../../../base/common/lifecycle.ts";
import type { LinkedTextNode } from "../../../../base/common/linkedText.ts";
import type { IConfigurationService } from "../../../../platform/configuration/common/iConfigurationService.ts";
import { IConfigurationServiceDIToken } from "../../../../platform/configuration/common/iConfigurationServiceDIToken.ts";
import type { ContextKeyService } from "../../../../platform/contextkey/common/contextKeyService.ts";
import { ContextKeyServiceDIToken } from "../../../../platform/contextkey/common/contextKeyService.ts";
import { HOVER_BOX_DEFAULT_MAX_WIDTH } from "../../../../platform/hover/browser/hoverBox.ts";
import { type HoverBlock, HoverElement } from "../../../../platform/hover/browser/hoverElement.ts";
import {
    containsMarkdownLink,
    type IMarkdownTooltip,
    splitMarkdownSectionsLinked,
} from "../../../../platform/hover/common/markdownPlainText.ts";
import { token } from "../../../../platform/instantiation/common/diContainer.ts";
import type { KeybindingRegistry } from "../../../../platform/keybinding/common/keybindingRegistry.ts";
import { KeybindingRegistryDIToken } from "../../../../platform/keybinding/common/keybindingRegistry.ts";
import { isModifierKey } from "../../../../platform/keybinding/common/modifierKeys.ts";
import { TerminalBackendDIToken } from "../../../../platform/terminal/common/terminalBackendDIToken.ts";
import type { IProductIconService } from "../../../../platform/theme/common/productIconService.ts";
import { ProductIconServiceDIToken } from "../../../../platform/theme/common/productIconService.ts";
import type { LayoutService } from "../../layout/browser/layoutService.ts";
import { LayoutServiceDIToken } from "../../layout/browser/layoutService.ts";
import type { OpenerService } from "../../opener/browser/openerService.ts";
import { OpenerServiceDIToken } from "../../opener/browser/openerService.ts";

export const ManagedHoverServiceDIToken = token<ManagedHoverService>("ManagedHoverService");

/** Upstream `WorkbenchHoverDelegate`'s `instantHover` window: a hover closed this recently opens the next at once. */
const INSTANT_HOVER_MS = 200;
/** Upstream statusbar's `appearance.maxHeightRatio`. */
const MAX_HEIGHT_RATIO = 0.9;
/** Upstream `CompositeMouseTracker`'s `_hideDelay`: a popup with links outlives the mouse leaving it by this much. */
const STICKY_HIDE_MS = 200;

/**
 * Upstream `IManagedHoverContent`: a string is shown literally, markdown without its markup but the links; nodes are
 * literal text with links, for an owner that builds its content itself.
 */
export type ManagedHoverContent = string | IMarkdownTooltip | readonly LinkedTextNode[];

/** What is under the mouse; its owner keeps the object to tell the service about it. */
export interface IManagedHoverTarget {
    content: ManagedHoverContent | undefined;
    /**
     * Upstream's `markdown` as a function: asked for the content once the delay is over, `undefined` is no popup;
     * must not reject. The token is cancelled when the mouse leaves first. Deviation: no "Loading..." meanwhile.
     */
    readonly resolve?: (token: ICancellationToken) => Promise<ManagedHoverContent | undefined>;
    /** The screen cell the popup opens at, on the first row it must not cover; asked when it opens. */
    anchor(): Point;
    /** The rows from the anchor down the popup must not cover; one unless told otherwise. */
    readonly rows?: number;
    /** Upstream `HoverPosition.ABOVE`: the popup opens above the target, below it only without room. */
    readonly above?: boolean;
    /** Upstream `IHoverOptions.linkHandler`: gets a click on a link instead of the opener. */
    readonly linkHandler?: (href: string) => void;
}

/** Content with links lets the mouse onto the popup. */
function isSticky(content: ManagedHoverContent | undefined): boolean {
    if (content === undefined || typeof content === "string") return false;
    if ("value" in content) return containsMarkdownLink(content.value);
    return content.some((node) => typeof node !== "string");
}

/**
 * Upstream's hover widget: a string is `textContent`, markdown goes through the markdown renderer. There is
 * no renderer here, so markdown is plain text as in the editor hover, links aside (a link it may not open is
 * its label); `supportThemeIcons` draws `$(name)` (an escaped `\$(name)` stays literal) before the markup is
 * stripped.
 */
export function managedHoverBlocks(content: ManagedHoverContent | undefined, icons: IProductIconService): HoverBlock[] {
    if (content === undefined) return [];
    if (typeof content === "string" || !("value" in content)) return [content];
    const value = content.supportThemeIcons === true ? icons.renderCodicons(content.value) : content.value;
    return splitMarkdownSectionsLinked(value, content.isTrusted);
}

/**
 * Upstream `IHoverService.setupManagedHover`, one popup for the window: it opens next to the target under the
 * mouse after `workbench.hover.delay`, below its row or above when there is no room, takes no focus and closes
 * when the mouse leaves, a mouse button goes down on the target or an unbound key is pressed. Only entering a
 * target schedules a show (upstream's `mouseover`): once closed, or entered with no content, the popup waits
 * for the next target. The owner of the targets (the status bar, a tree) reports the mouse; a report about a
 * target that is no longer the current one is ignored. Markdown with links lets the mouse onto the popup to
 * click them: it closes {@link STICKY_HIDE_MS} after the mouse is off both the target and the popup.
 */
export class ManagedHoverService extends Disposable {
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

    private target: IManagedHoverTarget | null = null;
    /** The show `enter` scheduled, then the target's `resolve`; the target's content may change meanwhile. */
    private readonly pending = this.register(new MutableDisposable());
    /** The close a sticky popup waits for while the mouse is off the target and the popup. */
    private readonly pendingHide = this.register(new MutableDisposable());
    // Stryker disable next-line BooleanLiteral: equivalent — enter sets it before update can read it
    private overTarget = false;
    private closedAt = Number.NEGATIVE_INFINITY;
    /** Created on first show: the owners are resolved before the workbench root (the overlay host) is attached. */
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
        this.view.id = "managedHover";
        this.view.onDidClickLink = (link) => {
            // Stryker disable next-line OptionalChaining: equivalent — an open popup always has its target
            const linkHandler = this.target?.linkHandler;
            if (linkHandler === undefined) opener.open(link.href);
            else linkHandler(link.href);
        };
        this.view.addEventListener("mouseenter", () => {
            this.pendingHide.clear();
        });
        this.view.addEventListener("mouseleave", () => {
            this.hideLater();
        });
        // The popup is anchored to where its target was; after a resize that row is somewhere else, or, with its
        // part hidden, nowhere.
        this.register(
            layoutService.onDidChangeLayout(() => {
                this.close();
            }),
        );
        // One service per window, like the backend: nobody unsubscribes.
        backend.onResize(() => {
            this.close();
        });
    }

    public isOpen(): boolean {
        return this.session?.isOpen() === true;
    }

    /**
     * The mouse came onto the target. It left the previous one first, so nothing is pending here and only a sticky
     * popup is open: it closes, and this target's shows at once (`instantHover`), its own again when the mouse
     * came back to it.
     */
    public enter(target: IManagedHoverTarget): void {
        this.overTarget = true;
        this.close();
        this.target = target;
        // Nothing is open here, so the view is free to tell whether there is anything to show.
        this.view.setBlocks(managedHoverBlocks(target.content, this.icons));
        if (this.view.isEmpty && target.resolve === undefined) return;
        const instant = Date.now() - this.closedAt < INSTANT_HOVER_MS;
        const delay = instant ? 0 : this.configuration.get("workbench.hover.delay");
        if (delay <= 0) {
            this.open(target);
            return;
        }
        this.pending.value = disposableTimeout(() => {
            this.open(target);
        }, delay);
    }

    private open(target: IManagedHoverTarget): void {
        if (target.resolve === undefined) {
            this.show(target);
            return;
        }
        const source = new CancellationTokenSource();
        this.pending.value = toDisposable(() => {
            source.cancel();
        });
        void target.resolve(source.token).then((content) => {
            if (source.token.isCancellationRequested) return;
            target.content = content;
            this.show(target);
        });
    }

    public leave(target: IManagedHoverTarget | null): void {
        if (target !== this.target) return;
        this.overTarget = false;
        // Stryker disable next-line OptionalChaining: equivalent — an open popup always has its target
        if (this.isOpen() && isSticky(target?.content)) {
            this.hideLater();
            return;
        }
        this.close();
        this.target = null;
    }

    /** Upstream `mousedown` on the target, and whatever takes the target away: its popup closes or never opens. */
    public hide(target: IManagedHoverTarget | null): void {
        if (target === this.target) this.close();
    }

    /** The target's content changed: it replaces the open one in place. */
    public update(target: IManagedHoverTarget): void {
        if (target !== this.target || !this.isOpen()) return;
        // Links gone while the mouse is on the popup: it closes as a plain one would have on leaving the target.
        if (!this.overTarget && !isSticky(target.content)) this.close();
        else this.show(target);
    }

    /** Only while open: `leave` checks, and a closed popup gets no mouseleave. */
    private hideLater(): void {
        this.pendingHide.value = disposableTimeout(() => {
            this.close();
            this.target = null;
        }, STICKY_HIDE_MS);
    }

    /** Below the target, above it without room, or the other way around; the layer moves it left at the right edge. */
    private show(target: IManagedHoverTarget): void {
        const { content } = target;
        this.view.setBlocks(managedHoverBlocks(content, this.icons));
        if (this.view.isEmpty) {
            this.close();
            return;
        }
        // Upstream `hideOnHover`: a plain popup is not there for the mouse, the row under it is.
        this.view.takesMouse = isSticky(content);
        const root = this.layoutService.mainContainer;
        const screen = root.overlayLayer.layoutSize;
        const anchor = target.anchor();
        const lastRow = anchor.y + (target.rows ?? 1) - 1;
        const room = Math.max(anchor.y, screen.height - lastRow - 1);
        this.view.maxWidth = Math.min(HOVER_BOX_DEFAULT_MAX_WIDTH, screen.width);
        this.view.maxHeight = Math.min(Math.floor(screen.height * MAX_HEIGHT_RATIO), room);
        const session = this.ensureSession(root);
        const height = this.view.getMaxIntrinsicHeight(screen.width);
        session.setAnchor(
            height <= anchor.y && (target.above === true || lastRow + height >= screen.height)
                ? { screenX: anchor.x, screenY: anchor.y - height, preferBelow: false }
                : { screenX: anchor.x, screenY: lastRow },
        );
        session.open();
    }

    /** Whatever is open or about to: the target stays, for the mouse is still on it. */
    private close(): void {
        this.pending.clear();
        this.pendingHide.clear();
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
        this.close();
    };
}
