import type { ITerminalBackend } from "@tuidom/core/backend/iTerminalBackend";
import type { TUIKeyboardEvent } from "@tuidom/core/dom/events/tuiKeyboardEvent";

import { RunOnceScheduler } from "../../../../base/common/async.ts";
import { trackSetChanges } from "../../../../base/common/event.ts";
import {
    combinedDisposable,
    Disposable,
    type IDisposable,
    MutableDisposable,
    toDisposable,
} from "../../../../base/common/lifecycle.ts";
import { EditorElement } from "../../../../editor/browser/editorElement.ts";
import type {
    EditorMouseLeaveEvent,
    IEditorMouseEvent,
    IScreenCell,
} from "../../../../editor/browser/editorMouseTarget.ts";
import type { ILanguageFeaturesService } from "../../../../editor/common/services/languageFeatures.ts";
import { LanguageFeaturesServiceDIToken } from "../../../../editor/common/services/languageFeatures.ts";
import { textResourceOverrides } from "../../../../editor/common/services/textResourceOverrides.ts";
import type { IConfigurationService } from "../../../../platform/configuration/common/iConfigurationService.ts";
import { IConfigurationServiceDIToken } from "../../../../platform/configuration/common/iConfigurationServiceDIToken.ts";
import type { IContextKeyContributor } from "../../../../platform/contextkey/common/contextKeyContributor.ts";
import type { ContextKeyService } from "../../../../platform/contextkey/common/contextKeyService.ts";
import { ContextKeyServiceDIToken } from "../../../../platform/contextkey/common/contextKeyService.ts";
import type { ContextMenuService } from "../../../../platform/contextview/browser/contextMenuService.ts";
import { ContextMenuServiceDIToken } from "../../../../platform/contextview/browser/contextMenuService.ts";
import { token } from "../../../../platform/instantiation/common/diContainer.ts";
import type { KeybindingRegistry } from "../../../../platform/keybinding/common/keybindingRegistry.ts";
import { KeybindingRegistryDIToken } from "../../../../platform/keybinding/common/keybindingRegistry.ts";
import { isModifierKey } from "../../../../platform/keybinding/common/modifierKeys.ts";
import type { MarkerService } from "../../../../platform/markers/common/markerService.ts";
import { MarkerServiceDIToken } from "../../../../platform/markers/common/markerService.ts";
import { TerminalBackendDIToken } from "../../../../platform/terminal/common/terminalBackendDIToken.ts";
import type { TextEditorPane } from "../../../browser/parts/editor/textEditorPane.ts";
import { bindActiveEditor } from "../../../services/editor/browser/activeEditorBinding.ts";
import type { IEditorService } from "../../../services/editor/common/editorService.ts";
import { EditorServiceDIToken } from "../../../services/editor/common/editorService.ts";
import type { FocusTracker } from "../../../services/focus/browser/focusTracker.ts";
import { FocusTrackerDIToken } from "../../../services/focus/browser/focusTracker.ts";
import type { LayoutService } from "../../../services/layout/browser/layoutService.ts";
import { LayoutServiceDIToken } from "../../../services/layout/browser/layoutService.ts";

import type { HoverComponent } from "./hoverComponent.ts";
import { HoverComponentDIToken } from "./hoverComponent.ts";
import { HoverOperation, type IHoverResult } from "./hoverOperation.ts";
import {
    canAdoptVisibleHover,
    findHoverAnchor,
    type HoverSource,
    type IEditorHoverParticipant,
    type IHoverAnchor,
    type IHoverPart,
    isValidForAnchor,
    sameAnchor,
} from "./hoverTypes.ts";
import { MarkdownHoverParticipant } from "./markdownHoverParticipant.ts";
import { MarkerHoverParticipant } from "./markerHoverParticipant.ts";

// Stryker disable next-line StringLiteral: token() returns a new Token and dependencies resolve by reference to it; the string inside is only a debug label
export const HoverServiceDIToken = token<HoverService>("HoverService");

export const HIDE_HOVER_COMMAND_ID = "editor.action.hideHover";

/** The keys of Ctrl and Meta, the opposite of `alt`, the default of upstream's `editor.multiCursorModifier`. */
const TRIGGER_MODIFIERS: ReadonlySet<string> = new Set(["Control", "Meta", "Super"]);

/** What the open popup shows. */
interface IVisibleHover extends IHoverResult {
    readonly editor: TextEditorPane;
    readonly source: HoverSource;
    readonly anchor: IHoverAnchor;
    /** The parts left after the mouse moved along the line; all of them at the anchor itself. */
    readonly shownParts: readonly IHoverPart[];
}

interface IEditorMove {
    readonly editor: TextEditorPane;
    readonly event: IEditorMouseEvent;
}

/**
 * Upstream `ContentHoverController` and its `ContentHoverWidgetWrapper`, one for all editors: a terminal has one mouse
 * and one caret. The hover opens by the command at the caret of the active editor, or by the mouse at rest over the
 * text of any editor; both ask the same participants and share the popup. See docs/arch/Editor.md.
 */
export class HoverService extends Disposable implements IContextKeyContributor {
    public static dependencies = [
        HoverComponentDIToken,
        EditorServiceDIToken,
        FocusTrackerDIToken,
        LanguageFeaturesServiceDIToken,
        MarkerServiceDIToken,
        IConfigurationServiceDIToken,
        ContextMenuServiceDIToken,
        KeybindingRegistryDIToken,
        ContextKeyServiceDIToken,
        LayoutServiceDIToken,
        TerminalBackendDIToken,
    ] as const;

    private readonly participants: readonly IEditorHoverParticipant[];
    private readonly operation = this.register(new MutableDisposable<HoverOperation>());
    private visible: IVisibleHover | null = null;
    /** The mouse at rest: what a press of Ctrl alone shows with `onKeyboardModifier`. */
    private lastMove: IEditorMove | null = null;
    /** The last place the hover reacted to: while the grace runs, the mouse is already elsewhere. */
    private reactedAt: IScreenCell = { screenX: 0, screenY: 0 };
    /** The least distance from the mouse to the popup since its show; not known until the first move after it. */
    private closest: number | undefined;
    /** Upstream `_reactToEditorMouseMoveRunner`: the grace of `editor.hover.hidingDelay`. */
    private readonly grace = this.register(
        new RunOnceScheduler(() => {
            // An edit meanwhile forgets the move.
            if (this.lastMove !== null) this.react(this.lastMove);
        }, 0),
    );

    public constructor(
        private readonly component: HoverComponent,
        private readonly editors: IEditorService,
        focusTracker: FocusTracker,
        languageFeatures: ILanguageFeaturesService,
        markers: MarkerService,
        private readonly configuration: IConfigurationService,
        private readonly contextMenu: ContextMenuService,
        private readonly keybindings: KeybindingRegistry,
        private readonly contextKeys: ContextKeyService,
        layout: LayoutService,
        backend: ITerminalBackend,
    ) {
        super();
        this.participants = [new MarkerHoverParticipant(markers), new MarkdownHoverParticipant(languageFeatures)];
        this.register(
            focusTracker.onDidChangeFocus((active) => {
                if (!(active instanceof EditorElement)) this.closeFrom("keyboard");
            }),
        );
        this.register(
            bindActiveEditor(this.editors, (editor, store) => {
                // In the app an editor change comes with a focus change; this close is
                // for a programmatic change without focus (session restore, split).
                // Stryker disable next-line CallExpression,StringLiteral: see above
                this.closeFrom("keyboard");
                if (editor === null) return;
                // The cursor subscription is enough for edits too: an edit moves or recomputes
                // the cursor in the same tick.
                store.add(
                    editor.onDidChangeCursorPosition(() => {
                        this.closeFrom("keyboard");
                    }),
                );
            }),
        );
        this.register(
            trackSetChanges(
                () => new Set(this.editors.listCodeEditors()),
                (listener) =>
                    this.editors.onDidChangeEditors(() => {
                        listener(undefined);
                    }),
                (editor) => this.attachMouse(editor),
            ),
        );
        component.view.addEventListener("mouseleave", ({ screenX, screenY }) => {
            // Back over the editor its own move decides.
            if (this.visibleHover?.editor.containsScreenCell(screenX, screenY) === true) return;
            if (!this.holdsKeyboardHover()) this.close();
        });
        // Capture on the root, registered before the keybinding dispatcher's: in the middle of a chord that one stops
        // the key.
        layout.mainContainer.addEventListener("keydown", this.onKeyDown, { capture: true });
        this.register(
            contextMenu.onDidShowContextMenu(() => {
                this.closeFrom("mouse");
            }),
        );
        this.register(
            configuration.onDidChangeConfiguration(() => {
                const { current } = this;
                if (current?.source === "mouse" && this.enabled(current.editor) === "off") this.close();
            }),
        );
        // One service per window, like the backend: nobody unsubscribes.
        backend.onResize(() => {
            this.closeFrom("mouse");
        });
    }

    /** The command: at the caret, whatever `editor.hover.enabled` says; opens once every provider has answered. */
    public async showHover(): Promise<void> {
        const editor = this.editors.getActiveEditor();
        if (editor === null) return;
        this.closeFrom("mouse");
        const { line, character } = editor.viewState.selections[0].active;
        const target = { type: "text", position: { line, character } } as const;
        await this.start(editor, { target, priority: 0 }, "keyboard").run();
    }

    public isOpen(): boolean {
        return this.component.isOpen();
    }

    public close(): void {
        this.grace.cancel();
        this.operation.clear();
        this.visible = null;
        this.component.close();
    }

    public updateContextKeys(contextKeys: ContextKeyService): void {
        contextKeys.set("editorHoverVisible", this.isOpen());
    }

    private attachMouse(editor: TextEditorPane): IDisposable {
        const { viewState } = editor;
        let { scrollTop, scrollLeft } = viewState;
        return combinedDisposable(
            editor.onMouseMove((event) => {
                this.onMouseMove(editor, event);
            }),
            editor.onMouseLeave((event) => {
                this.onMouseLeave(editor, event);
            }),
            editor.onMouseDown(() => {
                this.closeFrom("mouse");
            }),
            // Folds and search matches change the view too; only a scroll takes the text from under the mouse.
            viewState.onDidChangeView(() => {
                if (viewState.scrollTop === scrollTop && viewState.scrollLeft === scrollLeft) return;
                ({ scrollTop, scrollLeft } = viewState);
                this.forgetMove(editor);
                if (this.currentEditor === editor) this.closeFrom("mouse");
            }),
            editor.onDidChangeContent(() => {
                this.forgetMove(editor);
                if (this.currentEditor === editor) this.cancelPendingMouse();
            }),
            toDisposable(() => {
                this.onMouseLeave(editor, null);
            }),
        );
    }

    private onMouseMove(editor: TextEditorPane, event: IEditorMouseEvent): void {
        if (this.contextMenu.isContextMenuVisible()) return;
        const move = { editor, event };
        this.lastMove = move;
        if (this.holdsKeyboardHover()) return;
        const { visibleHover } = this;
        if (visibleHover !== null) this.isGettingCloser(event);
        const hidingDelay = this.configuration.get("editor.hover.hidingDelay", textResourceOverrides(editor));
        if (visibleHover === null || !this.sticky(editor) || hidingDelay === 0) this.react(move);
        else if (!this.grace.isScheduled()) this.grace.schedule(hidingDelay);
    }

    /** Upstream `_reactToEditorMouseMove`. */
    private react({ editor, event }: IEditorMove): void {
        const enabled = this.enabled(editor);
        if (enabled === "on" || (enabled === "onKeyboardModifier" && event.ctrlKey)) this.hoverAt(editor, event);
        else this.close();
    }

    private onMouseLeave(editor: TextEditorPane, to: EditorMouseLeaveEvent): void {
        this.forgetMove(editor);
        if (this.currentEditor !== editor || this.holdsKeyboardHover()) return;
        const ontoPopup = to !== null && this.isOpen() && this.component.containsScreenCell(to.screenX, to.screenY);
        // What the mouse passed on its way is not what the user went to read.
        if (ontoPopup && this.sticky(editor)) {
            this.grace.cancel();
            this.cancelPendingMouse();
        } else this.close();
    }

    /** Upstream `ContentHoverWidgetWrapper._startShowingOrUpdateHover`. */
    private hoverAt(editor: TextEditorPane, event: IEditorMouseEvent): void {
        // The command's hover of another editor: a mouse one went when the mouse left.
        if (this.currentEditor !== editor) this.close();
        const visible = this.visibleHover;
        const getsCloser = visible !== null && this.sticky(editor) && this.isGettingCloser(event);
        this.reactedAt = event;
        const anchor = findHoverAnchor(this.participants, editor, event);
        if (anchor === null) {
            if (getsCloser) this.cancelPendingMouse();
            else this.close();
            return;
        }
        if (visible !== null) {
            if (sameAnchor(anchor, visible.anchor)) {
                if (visible.isComplete) {
                    // Back at the anchor: whole again, and what the mouse passed meanwhile is not asked about.
                    this.operation.clear();
                    this.keepParts(visible, () => true);
                    return;
                }
            } else if (!getsCloser) {
                if (canAdoptVisibleHover(anchor, visible.anchor)) {
                    this.keepParts(visible, (part) => isValidForAnchor(part, anchor));
                } else this.close();
            }
        }
        const running = this.operation.value;
        if (running !== undefined && sameAnchor(running.anchor, anchor)) return;
        // The kept hover still waits for its own answers: to ask here would cancel them, and `Loading...` would stay.
        if (getsCloser && !visible.isComplete && running?.anchor === visible.anchor) return;
        this.start(editor, anchor, "mouse", getsCloser).schedule(
            this.configuration.get("editor.hover.delay", textResourceOverrides(editor)),
        );
    }

    /**
     * Upstream `ContentHoverWidget.isMouseGettingCloser`, to be asked of every move: the closest one counts. Upstream's
     * tolerance of 4 pixels is less than a cell. The start is measured late: until a frame the popup has no place.
     */
    private isGettingCloser({ screenX, screenY }: IScreenCell): boolean {
        const distance = this.component.distanceTo(screenX, screenY);
        this.closest ??= this.component.distanceTo(this.reactedAt.screenX, this.reactedAt.screenY);
        this.closest = Math.min(this.closest, distance);
        return distance === this.closest;
    }

    /** Upstream `ContentHoverResult.filter`: always of the whole content, so a part comes back with the mouse. */
    private keepParts(visible: IVisibleHover, keeps: (part: IHoverPart) => boolean): void {
        this.show({ ...visible, shownParts: visible.parts.filter(keeps) });
    }

    /** `keepsVisible` — upstream `insistOnKeepingHoverVisible`: only a whole hover with content replaces the open one. */
    private start(
        editor: TextEditorPane,
        anchor: IHoverAnchor,
        source: HoverSource,
        keepsVisible = false,
    ): HoverOperation {
        const operation = new HoverOperation(this.participants, editor, anchor, source, (result) => {
            this.onResult(operation, result, keepsVisible);
        });
        this.operation.value = operation;
        return operation;
    }

    private onResult({ editor, anchor, source }: HoverOperation, result: IHoverResult, keepsVisible: boolean): void {
        const { visibleHover } = this;
        const keepsOther = keepsVisible && visibleHover !== null && visibleHover.anchor !== anchor;
        // A whole hover is replaced by a whole one: nothing flickers while the mouse goes along a line.
        if (!result.isComplete && (source === "keyboard" || keepsOther || visibleHover?.isComplete === true)) return;
        if (keepsOther && result.parts.every(({ blocks }) => blocks.length === 0)) return;
        // The mouse at the same place asks nothing again; the command does.
        if (source === "keyboard") this.operation.clear();
        this.show({ editor, source, anchor, ...result, shownParts: result.parts });
    }

    /** Closes when there is nothing to show, or its place is not on the screen. */
    private show(hover: IVisibleHover): void {
        const { editor, anchor, source } = hover;
        // The editor may have scrolled since, so take the current anchor.
        const at = source === "keyboard" ? editor.getCaretAnchor() : editor.getMouseTargetAnchor(anchor.target);
        this.component.setBlocks(hover.shownParts.flatMap((part) => part.blocks));
        if (this.component.view.isEmpty || at === null) {
            this.visible = null;
            this.component.close();
            return;
        }
        this.visible = hover;
        this.closest = undefined;
        this.component.openAt(at, this.configuration.get("editor.hover.above", textResourceOverrides(editor)));
    }

    /** The overlay closes the popup by itself too: a click outside it. */
    private get visibleHover(): IVisibleHover | null {
        return this.isOpen() ? this.visible : null;
    }

    private get current(): { readonly source: HoverSource; readonly editor: TextEditorPane } | null {
        return this.operation.value ?? this.visibleHover;
    }

    private get currentEditor(): TextEditorPane | null {
        return this.current?.editor ?? null;
    }

    private closeFrom(source: HoverSource): void {
        if (this.current?.source === source) this.close();
    }

    /** The hover that has not opened yet; one that has gets its late answers. */
    private cancelPendingMouse(): void {
        const operation = this.operation.value;
        if (operation?.source === "mouse" && this.visibleHover?.anchor !== operation.anchor) this.operation.clear();
    }

    private forgetMove(editor: TextEditorPane): void {
        if (this.lastMove?.editor === editor) this.lastMove = null;
    }

    /** Upstream `isStickyAndVisibleFromKeyboard`: the mouse leaves the command's hover alone. */
    private holdsKeyboardHover(): boolean {
        const { current } = this;
        return current?.source === "keyboard" && this.sticky(current.editor);
    }

    private enabled(editor: TextEditorPane): "on" | "off" | "onKeyboardModifier" {
        return this.configuration.get("editor.hover.enabled", textResourceOverrides(editor));
    }

    private sticky(editor: TextEditorPane): boolean {
        return this.configuration.get("editor.hover.sticky", textResourceOverrides(editor));
    }

    /** Upstream `_onKeyDown`, for a key going anywhere: the key itself does what it does. */
    private readonly onKeyDown = (event: TUIKeyboardEvent): void => {
        if (isModifierKey(event.key)) {
            this.onModifierDown(event.key);
            return;
        }
        if (this.current?.source !== "mouse") return;
        // The dispatcher updates the keys after us, and Escape is the hover's while it is open.
        this.updateContextKeys(this.contextKeys);
        const resolution = this.keybindings.softResolveKey(event, this.contextKeys);
        if (resolution.kind === "chord") return;
        // Show Hover replaces the hover by itself; Hide Hover is enabled only while there is one.
        if (resolution.commandId === HIDE_HOVER_COMMAND_ID) return;
        this.close();
    };

    /** Only a terminal with the kitty keyboard protocol tells of a modifier pressed alone. */
    private onModifierDown(key: string): void {
        if (!TRIGGER_MODIFIERS.has(key) || this.lastMove === null || this.isOpen()) return;
        const { editor, event } = this.lastMove;
        if (this.enabled(editor) === "onKeyboardModifier") this.hoverAt(editor, event);
    }
}
