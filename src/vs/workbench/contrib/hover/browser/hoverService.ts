import type { ITerminalBackend } from "@tuidom/core/backend/iTerminalBackend";
import type { TUIKeyboardEvent } from "@tuidom/core/dom/events/tuiKeyboardEvent";

import { trackSetChanges } from "../../../../base/common/event.ts";
import {
    combinedDisposable,
    Disposable,
    type IDisposable,
    MutableDisposable,
    toDisposable,
} from "../../../../base/common/lifecycle.ts";
import { EditorElement } from "../../../../editor/browser/editorElement.ts";
import type { EditorMouseLeaveEvent, IEditorMouseEvent } from "../../../../editor/browser/editorMouseTarget.ts";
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

export const SHOW_HOVER_COMMAND_ID = "editor.action.showHover";
export const HIDE_HOVER_COMMAND_ID = "editor.action.hideHover";

type HoverSource = "mouse" | "keyboard";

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

interface IRunningHover {
    readonly source: HoverSource;
    readonly operation: HoverOperation;
    /** The popup shows what it gave: from here on it is not a hover about to open. */
    shown: boolean;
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
    private running: IRunningHover | null = null;
    private visible: IVisibleHover | null = null;
    /** The mouse at rest: what a press of Ctrl alone shows with `onKeyboardModifier`. */
    private lastMove: { readonly editor: TextEditorPane; readonly event: IEditorMouseEvent } | null = null;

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
                // Stryker disable next-line CallExpression: see above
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
            const editor = this.visibleHover?.editor;
            // Back over the editor its own move decides.
            if (editor === undefined || editor.containsScreenCell(screenX, screenY)) return;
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
                const editor = this.currentEditor;
                if (editor !== null && this.enabled(editor) === "off") this.closeFrom("mouse");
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
        this.cancel();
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
        this.lastMove = { editor, event };
        if (this.holdsKeyboardHover()) return;
        const enabled = this.enabled(editor);
        if (enabled === "on" || (enabled === "onKeyboardModifier" && event.ctrlKey)) this.hoverAt(editor, event);
        else this.close();
    }

    private onMouseLeave(editor: TextEditorPane, to: EditorMouseLeaveEvent): void {
        this.forgetMove(editor);
        if (this.currentEditor !== editor || this.holdsKeyboardHover()) return;
        const ontoPopup = to !== null && this.isOpen() && this.component.containsScreenCell(to.screenX, to.screenY);
        // What the mouse passed on its way is not what the user went to read.
        if (ontoPopup && this.sticky(editor)) this.cancelPendingMouse();
        else this.close();
    }

    /** Upstream `ContentHoverWidgetWrapper._startShowingOrUpdateHover`, without the grace of #1555. */
    private hoverAt(editor: TextEditorPane, event: IEditorMouseEvent): void {
        const anchor = findHoverAnchor(this.participants, editor, event);
        if (anchor === null) {
            this.close();
            return;
        }
        const visible = this.visibleHover;
        if (visible !== null) {
            if (visible.editor !== editor || !canAdoptVisibleHover(anchor, visible.anchor)) {
                this.close();
            } else if (!sameAnchor(anchor, visible.anchor)) {
                this.keepParts(visible, (part) => isValidForAnchor(part, anchor));
            } else if (visible.isComplete) {
                // Back at the anchor: whole again, and what the mouse passed meanwhile is not asked about.
                this.cancel();
                this.keepParts(visible, () => true);
                return;
            }
        }
        const running = this.running?.operation;
        if (running?.editor === editor && sameAnchor(running.anchor, anchor)) return;
        this.start(editor, anchor, "mouse").schedule(
            this.configuration.get("editor.hover.delay", textResourceOverrides(editor)),
        );
    }

    /** Upstream `ContentHoverResult.filter`: always of the whole content, so a part comes back with the mouse. */
    private keepParts(visible: IVisibleHover, keeps: (part: IHoverPart) => boolean): void {
        const shownParts = visible.parts.filter(keeps);
        if (shownParts.length !== visible.shownParts.length) this.show({ ...visible, shownParts });
    }

    private start(editor: TextEditorPane, anchor: IHoverAnchor, source: HoverSource): HoverOperation {
        const operation = new HoverOperation(this.participants, editor, anchor, (result) => {
            this.onResult(running, result);
        });
        const running: IRunningHover = { source, operation, shown: false };
        this.operation.value = operation;
        this.running = running;
        return operation;
    }

    private onResult(running: IRunningHover, result: IHoverResult): void {
        const { source, operation } = running;
        // A whole hover is replaced by a whole one: nothing flickers while the mouse goes along a line.
        if (!result.isComplete && (source === "keyboard" || this.visibleHover?.isComplete === true)) return;
        if (source === "keyboard") this.running = null;
        const { editor, anchor } = operation;
        running.shown = this.show({ editor, source, anchor, ...result, shownParts: result.parts });
    }

    /** `false`: nothing to show, or its place is not on the screen; the popup is closed then. */
    private show(hover: IVisibleHover): boolean {
        const { editor, anchor, source } = hover;
        const blocks = hover.shownParts.flatMap((part) => part.blocks);
        // The editor may have scrolled since, so take the current anchor.
        const at = source === "keyboard" ? editor.getCaretAnchor() : editor.getMouseTargetAnchor(anchor.target);
        this.component.setBlocks(blocks);
        if (this.component.view.isEmpty || at === null) {
            this.component.close();
            return false;
        }
        this.visible = hover;
        this.component.openAt(at, this.configuration.get("editor.hover.above", textResourceOverrides(editor)));
        return true;
    }

    /** The overlay closes the popup by itself too: a click outside it. */
    private get visibleHover(): IVisibleHover | null {
        return this.isOpen() ? this.visible : null;
    }

    private get current(): { readonly source: HoverSource; readonly editor: TextEditorPane } | null {
        if (this.running === null) return this.visibleHover;
        return { source: this.running.source, editor: this.running.operation.editor };
    }

    private get currentEditor(): TextEditorPane | null {
        return this.current?.editor ?? null;
    }

    private closeFrom(source: HoverSource): void {
        if (this.current?.source === source) this.close();
    }

    private cancel(): void {
        this.running = null;
        this.operation.clear();
    }

    /** The hover that has not opened yet; one that has gets its late answers. */
    private cancelPendingMouse(): void {
        if (this.running?.source === "mouse" && !this.running.shown) this.cancel();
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
        const isHoverCommand =
            resolution.kind === "command" &&
            (resolution.commandId === SHOW_HOVER_COMMAND_ID || resolution.commandId === HIDE_HOVER_COMMAND_ID);
        if (!isHoverCommand) this.close();
    };

    /** Only a terminal with the kitty keyboard protocol tells of a modifier pressed alone. */
    private onModifierDown(key: string): void {
        if (!TRIGGER_MODIFIERS.has(key) || this.lastMove === null || this.isOpen()) return;
        const { editor, event } = this.lastMove;
        if (this.enabled(editor) === "onKeyboardModifier") this.hoverAt(editor, event);
    }
}
