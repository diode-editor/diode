import type { CodeLensCommand } from "../../../editor/common/languages/iCodeLensSource.ts";
import {
    CURSOR_MOVE_DIRECTIONS,
    CURSOR_MOVE_UNITS,
    type CursorMoveDirection,
    type CursorMoveUnit,
    EDITOR_SCROLL_UNITS,
    type EditorScrollUnit,
    type IEditorScrollArgs,
    type RangeRevealType,
} from "../../../editor/common/viewModel/editorViewState.ts";
import { type CommandAction, HIDDEN_FROM_PALETTE } from "../../../platform/actions/common/commandAction.ts";
import { MenuId } from "../../../platform/actions/common/menuId.ts";
import { CommandRegistryDIToken } from "../../../platform/commands/common/commandRegistry.ts";
import { parseChord, parseKeybinding } from "../../../platform/keybinding/common/keybindingRegistry.ts";
import { runCodeLensCommand } from "../../services/editor/browser/codeLensCommand.ts";
import { EditorServiceDIToken } from "../../services/editor/common/editorService.ts";
import { HistoryServiceDIToken } from "../../services/history/browser/historyService.ts";
import { NotificationServiceDIToken } from "../../services/notification/browser/notificationService.ts";
import { QuickInputServiceDIToken } from "../parts/quickinput/quickInputService.ts";

export const cursorLeftAction: CommandAction = {
    id: "cursorLeft",
    title: "Cursor Left",
    keybinding: parseKeybinding("left"),
    when: "textViewFocus",
    run(accessor) {
        accessor.get(EditorServiceDIToken).getActiveViewState()?.cursorLeft();
    },
};

export const cursorLeftSelectAction: CommandAction = {
    id: "cursorLeftSelect",
    title: "Cursor Left Select",
    keybinding: parseKeybinding("shift+left"),
    when: "textViewFocus",
    run(accessor) {
        accessor.get(EditorServiceDIToken).getActiveViewState()?.cursorLeft(true);
    },
};

export const cursorRightAction: CommandAction = {
    id: "cursorRight",
    title: "Cursor Right",
    keybinding: parseKeybinding("right"),
    when: "textViewFocus",
    run(accessor) {
        accessor.get(EditorServiceDIToken).getActiveViewState()?.cursorRight();
    },
};

export const cursorRightSelectAction: CommandAction = {
    id: "cursorRightSelect",
    title: "Cursor Right Select",
    keybinding: parseKeybinding("shift+right"),
    when: "textViewFocus",
    run(accessor) {
        accessor.get(EditorServiceDIToken).getActiveViewState()?.cursorRight(true);
    },
};

export const cursorUpAction: CommandAction = {
    id: "cursorUp",
    title: "Cursor Up",
    keybinding: parseKeybinding("up"),
    when: "textViewFocus",
    run(accessor) {
        accessor.get(EditorServiceDIToken).getActiveViewState()?.cursorUp();
    },
};

export const cursorUpSelectAction: CommandAction = {
    id: "cursorUpSelect",
    title: "Cursor Up Select",
    keybinding: parseKeybinding("shift+up"),
    when: "textViewFocus",
    run(accessor) {
        accessor.get(EditorServiceDIToken).getActiveViewState()?.cursorUp(true);
    },
};

export const cursorDownAction: CommandAction = {
    id: "cursorDown",
    title: "Cursor Down",
    keybinding: parseKeybinding("down"),
    when: "textViewFocus",
    run(accessor) {
        accessor.get(EditorServiceDIToken).getActiveViewState()?.cursorDown();
    },
};

export const cursorDownSelectAction: CommandAction = {
    id: "cursorDownSelect",
    title: "Cursor Down Select",
    keybinding: parseKeybinding("shift+down"),
    when: "textViewFocus",
    run(accessor) {
        accessor.get(EditorServiceDIToken).getActiveViewState()?.cursorDown(true);
    },
};

export const cursorHomeAction: CommandAction = {
    id: "cursorHome",
    title: "Cursor Home",
    keybinding: parseKeybinding("home"),
    when: "textViewFocus",
    run(accessor) {
        accessor.get(EditorServiceDIToken).getActiveViewState()?.cursorHome();
    },
};

export const cursorHomeSelectAction: CommandAction = {
    id: "cursorHomeSelect",
    title: "Cursor Home Select",
    keybinding: parseKeybinding("shift+home"),
    when: "textViewFocus",
    run(accessor) {
        accessor.get(EditorServiceDIToken).getActiveViewState()?.cursorHome(true);
    },
};

export const cursorEndAction: CommandAction = {
    id: "cursorEnd",
    title: "Cursor End",
    keybinding: parseKeybinding("end"),
    when: "textViewFocus",
    run(accessor) {
        accessor.get(EditorServiceDIToken).getActiveViewState()?.cursorEnd();
    },
};

export const cursorEndSelectAction: CommandAction = {
    id: "cursorEndSelect",
    title: "Cursor End Select",
    keybinding: parseKeybinding("shift+end"),
    when: "textViewFocus",
    run(accessor) {
        accessor.get(EditorServiceDIToken).getActiveViewState()?.cursorEnd(true);
    },
};

// No PC bindings of their own, as upstream: on the Mac these are Ctrl+A / Ctrl+E (Home/End
// scroll the buffer in Mac terminals); the bindings live in the Mac delta table.

export const cursorLineStartAction: CommandAction = {
    id: "cursorLineStart",
    title: "Cursor Line Start",
    when: "textViewFocus",
    run(accessor) {
        accessor.get(EditorServiceDIToken).getActiveViewState()?.cursorLineStart();
    },
};

export const cursorLineEndAction: CommandAction = {
    id: "cursorLineEnd",
    title: "Cursor Line End",
    when: "textViewFocus",
    run(accessor) {
        accessor.get(EditorServiceDIToken).getActiveViewState()?.cursorEnd();
    },
};

export const cursorTopAction: CommandAction = {
    id: "cursorTop",
    title: "Cursor Top",
    keybinding: parseKeybinding("ctrl+home"),
    when: "textViewFocus",
    run(accessor) {
        accessor.get(EditorServiceDIToken).getActiveViewState()?.cursorTop();
    },
};

export const cursorTopSelectAction: CommandAction = {
    id: "cursorTopSelect",
    title: "Cursor Top Select",
    keybinding: parseKeybinding("ctrl+shift+home"),
    when: "textViewFocus",
    run(accessor) {
        accessor.get(EditorServiceDIToken).getActiveViewState()?.cursorTop(true);
    },
};

export const cursorBottomAction: CommandAction = {
    id: "cursorBottom",
    title: "Cursor Bottom",
    keybinding: parseKeybinding("ctrl+end"),
    when: "textViewFocus",
    run(accessor) {
        accessor.get(EditorServiceDIToken).getActiveViewState()?.cursorBottom();
    },
};

export const cursorBottomSelectAction: CommandAction = {
    id: "cursorBottomSelect",
    title: "Cursor Bottom Select",
    keybinding: parseKeybinding("ctrl+shift+end"),
    when: "textViewFocus",
    run(accessor) {
        accessor.get(EditorServiceDIToken).getActiveViewState()?.cursorBottom(true);
    },
};

// The fallbacks are UNCONDITIONAL, not under `tier == 'legacy'`: under tmux the tier rises on
// the env hint and the first CSI-u key, yet tmux does not deliver extended keys —
// the gate disabled the fallback exactly where it is needed (docs/arch/workbench/Keyboard.md).
export const cursorWordLeftAction: CommandAction = {
    id: "cursorWordLeft",
    title: "Cursor Word Left",
    keybinding: parseKeybinding("ctrl+left"),
    keybindings: [parseKeybinding("alt+left"), parseChord("ctrl+k left")],
    when: "textViewFocus",
    run(accessor) {
        accessor.get(EditorServiceDIToken).getActiveViewState()?.cursorWordLeft();
    },
};

export const cursorWordLeftSelectAction: CommandAction = {
    id: "cursorWordLeftSelect",
    title: "Cursor Word Left Select",
    keybinding: parseKeybinding("ctrl+shift+left"),
    keybindings: [parseChord("ctrl+k shift+left")],
    when: "textViewFocus",
    run(accessor) {
        accessor.get(EditorServiceDIToken).getActiveViewState()?.cursorWordLeft(true);
    },
};

export const cursorWordRightAction: CommandAction = {
    id: "cursorWordRight",
    title: "Cursor Word Right",
    keybinding: parseKeybinding("ctrl+right"),
    keybindings: [parseKeybinding("alt+right"), parseChord("ctrl+k right")],
    when: "textViewFocus",
    run(accessor) {
        accessor.get(EditorServiceDIToken).getActiveViewState()?.cursorWordRight();
    },
};

export const cursorWordRightSelectAction: CommandAction = {
    id: "cursorWordRightSelect",
    title: "Cursor Word Right Select",
    keybinding: parseKeybinding("ctrl+shift+right"),
    keybindings: [parseChord("ctrl+k shift+right")],
    when: "textViewFocus",
    run(accessor) {
        accessor.get(EditorServiceDIToken).getActiveViewState()?.cursorWordRight(true);
    },
};

export const cursorPageDownAction: CommandAction = {
    id: "cursorPageDown",
    title: "Cursor Page Down",
    keybinding: parseKeybinding("pagedown"),
    when: "textViewFocus",
    run(accessor) {
        accessor.get(EditorServiceDIToken).getActiveViewState()?.cursorPageDown();
    },
};

export const cursorPageDownSelectAction: CommandAction = {
    id: "cursorPageDownSelect",
    title: "Cursor Page Down Select",
    keybinding: parseKeybinding("shift+pagedown"),
    when: "textViewFocus",
    run(accessor) {
        accessor.get(EditorServiceDIToken).getActiveViewState()?.cursorPageDown(true);
    },
};

export const cursorPageUpAction: CommandAction = {
    id: "cursorPageUp",
    title: "Cursor Page Up",
    keybinding: parseKeybinding("pageup"),
    when: "textViewFocus",
    run(accessor) {
        accessor.get(EditorServiceDIToken).getActiveViewState()?.cursorPageUp();
    },
};

export const cursorPageUpSelectAction: CommandAction = {
    id: "cursorPageUpSelect",
    title: "Cursor Page Up Select",
    keybinding: parseKeybinding("shift+pageup"),
    when: "textViewFocus",
    run(accessor) {
        accessor.get(EditorServiceDIToken).getActiveViewState()?.cursorPageUp(true);
    },
};

/** Upstream `scrollLineUp`: `editorScroll` up by one wrapped line. */
export const scrollLineUpAction: CommandAction = {
    id: "scrollLineUp",
    title: "Scroll Line Up",
    keybinding: parseKeybinding("ctrl+up"),
    when: "textViewFocus",
    run(accessor) {
        accessor.get(EditorServiceDIToken).getActiveViewState()?.editorScroll(scrollOneLine(-1));
    },
};

export const scrollLineDownAction: CommandAction = {
    id: "scrollLineDown",
    title: "Scroll Line Down",
    keybinding: parseKeybinding("ctrl+down"),
    when: "textViewFocus",
    run(accessor) {
        accessor.get(EditorServiceDIToken).getActiveViewState()?.editorScroll(scrollOneLine(1));
    },
};

function scrollOneLine(direction: 1 | -1): IEditorScrollArgs {
    return { direction, unit: "wrappedLine", value: 1 };
}

interface IRawEditorScrollArgs {
    readonly to: string;
    readonly by?: string;
    readonly value?: number;
    readonly revealCursor?: boolean;
    readonly select?: boolean;
}

/** Upstream `isEditorScrollArgs`, the constraint its command service checks before the command runs. */
function isEditorScrollArgs(arg: unknown): arg is IRawEditorScrollArgs {
    // A primitive has none of the properties, so it fails like upstream's `isObject`.
    const { to, by, value, revealCursor } = Object(arg) as Record<string, unknown>;
    return (
        typeof to === "string" &&
        (by === undefined || typeof by === "string") &&
        (value === undefined || typeof value === "number") &&
        (revealCursor === undefined || typeof revealCursor === "boolean")
    );
}

const VERTICAL_SCROLL_UNITS: ReadonlySet<string | undefined> = new Set(EDITOR_SCROLL_UNITS);

/** Upstream `validateConstraint` message. */
function illegalArgument(): Error {
    return new Error(
        "argument does not match one of these constraints: arg instanceof constraint, arg.constructor === constraint, nor constraint(arg) === true",
    );
}

/**
 * Upstream `editorScroll` (`EditorScroll_.parse`): `by` defaults to `wrappedLine`, `value` to 1. Up and down take
 * the vertical units, left and right only `column`; another pair, or an unknown `to`, does nothing.
 * Like upstream, no title in the palette and no default key: for `keybindings.json` and extensions (vim).
 */
export const editorScrollAction: CommandAction = {
    id: "editorScroll",
    title: "Scroll Editor",
    menus: HIDDEN_FROM_PALETTE,
    run(accessor, ...args) {
        // Upstream checks only the arguments given: none parse as no direction, which does nothing.
        if (args.length === 0) return;
        if (!isEditorScrollArgs(args[0])) throw illegalArgument();
        const raw = args[0];
        const editor = accessor.get(EditorServiceDIToken).getActiveEditor();
        if (editor === null) return;
        // Upstream `parse`: an unknown or missing unit is `wrappedLine`.
        const by = raw.by === "column" || VERTICAL_SCROLL_UNITS.has(raw.by) ? raw.by : "wrappedLine";
        // Upstream `Math.floor(args.value || 1)`: 0 and NaN mean one; a negative value scrolls the other way.
        const value = Math.floor(Number(raw.value) || 1);
        if ((raw.to === "left" || raw.to === "right") && by === "column") {
            editor.scrollHorizontally((raw.to === "left" ? -1 : 1) * value);
            return;
        }
        if ((raw.to !== "up" && raw.to !== "down") || by === "column") return;
        editor.viewState.editorScroll({
            // Stryker disable next-line EqualityOperator: a value of 0 scrolls by nothing either way
            direction: (raw.to === "down") === value > 0 ? 1 : -1,
            unit: by as EditorScrollUnit,
            value: Math.abs(value),
            revealCursor: raw.revealCursor,
            select: raw.select === true,
        });
    },
};

interface IRawRevealLineArgs {
    readonly lineNumber: number | string;
    readonly at?: string;
}

/** Upstream `isRevealLineArgs`. */
function isRevealLineArgs(arg: unknown): arg is IRawRevealLineArgs {
    const { lineNumber, at } = Object(arg) as Record<string, unknown>;
    return (
        (typeof lineNumber === "number" || typeof lineNumber === "string") &&
        (at === undefined || typeof at === "string")
    );
}

const REVEAL_LINE_AT: ReadonlyMap<string | undefined, RangeRevealType> = new Map<string | undefined, RangeRevealType>([
    ["top", "top"],
    ["center", "center"],
    ["bottom", "bottom"],
]);

/**
 * Upstream `revealLine`: `lineNumber` is 0-based, a number or a numeric string, clamped to the document; `at` is
 * `top`, `center` or `bottom`, anything else scrolls just enough. The cursor stays; a line in a collapsed fold shows
 * its header. No title in the palette and no default key, as upstream.
 */
export const revealLineAction: CommandAction = {
    id: "revealLine",
    title: "Reveal Line",
    menus: HIDDEN_FROM_PALETTE,
    run(accessor, ...args) {
        if (args.length > 0 && !isRevealLineArgs(args[0])) throw illegalArgument();
        const raw = (args[0] ?? { lineNumber: 0 }) as IRawRevealLineArgs;
        const viewState = accessor.get(EditorServiceDIToken).getActiveViewState();
        if (viewState === null) return;
        // A string that is not a number reveals nothing.
        const parsed = Number.parseInt(String(raw.lineNumber), 10);
        if (Number.isNaN(parsed)) return;
        const line = Math.min(viewState.document.lineCount - 1, Math.max(0, parsed));
        // Stryker disable next-line StringLiteral: any other reveal type scrolls just enough, as `default`
        viewState.revealLineByType(line, REVEAL_LINE_AT.get(raw.at) ?? "default");
    },
};

interface IRawCursorMoveArgs {
    readonly to: string;
    readonly by?: string;
    readonly value?: number;
    readonly select?: boolean;
    readonly noHistory?: boolean;
}

/** Upstream `isCursorMoveArgs`, the constraint its command service checks before the command runs. */
function isCursorMoveArgs(arg: unknown): arg is IRawCursorMoveArgs {
    const { to, by, value, select, noHistory } = Object(arg) as Record<string, unknown>;
    return (
        typeof to === "string" &&
        (by === undefined || typeof by === "string") &&
        (value === undefined || typeof value === "number") &&
        (select === undefined || typeof select === "boolean") &&
        (noHistory === undefined || typeof noHistory === "boolean")
    );
}

const CURSOR_MOVE_TO: ReadonlySet<string> = new Set(CURSOR_MOVE_DIRECTIONS);
const CURSOR_MOVE_BY: ReadonlySet<string | undefined> = new Set(CURSOR_MOVE_UNITS);

/**
 * Upstream `cursorMove` (`CursorMove.parse`): an unknown `to`, or none, does nothing; an unknown `by` is the default
 * for `to`; `value` defaults to 1. `noHistory` keeps the move out of Go Back. Like upstream, no title in the palette
 * and no default key: for `keybindings.json` and extensions (vim).
 */
export const cursorMoveAction: CommandAction = {
    id: "cursorMove",
    title: "Move Cursor",
    menus: HIDDEN_FROM_PALETTE,
    run(accessor, ...args) {
        if (args.length > 0 && !isCursorMoveArgs(args[0])) throw illegalArgument();
        const raw = args[0] as IRawCursorMoveArgs | undefined;
        if (raw === undefined || !CURSOR_MOVE_TO.has(raw.to)) return;
        const viewState = accessor.get(EditorServiceDIToken).getActiveViewState();
        if (viewState === null) return;
        const move = () => {
            viewState.cursorMove({
                to: raw.to as CursorMoveDirection,
                by: CURSOR_MOVE_BY.has(raw.by) ? (raw.by as CursorMoveUnit) : undefined,
                // Upstream `args.value || 1`: 0 and NaN mean one. A fraction of a line or a character is cut off.
                value: Math.trunc(Number(raw.value) || 1),
                select: raw.select === true,
            });
        };
        if (raw.noHistory === true) accessor.get(HistoryServiceDIToken).untracked(move);
        else move();
    },
};

// No when, as in VS Code: it toggles the service's session state, not the editor.
export const toggleWordWrapAction: CommandAction = {
    id: "editor.action.toggleWordWrap",
    title: "View: Toggle Word Wrap",
    shortTitle: "Word Wrap",
    menus: [{ menuId: MenuId.MenubarViewMenu, group: "5_editor", order: 10 }],
    keybinding: parseKeybinding("alt+z"),
    run(accessor) {
        const editors = accessor.get(EditorServiceDIToken);
        editors.editorConfiguration.toggleWordWrap(editors.getActiveEditor());
    },
};

/** Our command: upstream holds Ctrl+Alt instead, and a terminal does not report key releases. No default key. */
export const toggleInlayHintsAction: CommandAction = {
    id: "diode.editor.inlayHints.toggle",
    title: "Toggle Inlay Hints",
    when: "textInputFocus",
    run(accessor) {
        const editors = accessor.get(EditorServiceDIToken);
        editors.editorConfiguration.toggleInlayHints(editors.getActiveEditor());
    },
};

/** Upstream `ShowLensesInCurrentLine`; no default key, as upstream. */
export const showLensesInCurrentLineAction: CommandAction = {
    id: "codelens.showLensesInCurrentLine",
    title: "Show CodeLens Commands for Current Line",
    when: "textInputFocus && editorHasCodeLensProvider",
    async run(accessor) {
        const editor = accessor.get(EditorServiceDIToken).getActiveEditor();
        if (editor === null) return;
        const picks = await editor.getCodeLensPicksAtLine(editor.viewState.primaryCursorLine);
        // No empty picker.
        if (picks.length === 0) return;
        const picked = (await accessor.get(QuickInputServiceDIToken).quickPick({
            placeholder: "Select a command",
            items: picks,
        })) as { readonly command: CodeLensCommand } | undefined;
        if (picked === undefined) return;
        await runCodeLensCommand(
            accessor.get(CommandRegistryDIToken),
            accessor.get(NotificationServiceDIToken),
            picked.command,
        );
    },
};
