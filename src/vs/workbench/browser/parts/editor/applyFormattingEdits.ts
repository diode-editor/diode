import type { IPosition } from "../../../../editor/common/core/iPosition.ts";
import { createSelection, type ISelection } from "../../../../editor/common/core/iSelection.ts";
import type { ITextEdit } from "../../../../editor/common/core/iTextEdit.ts";

/** Structural subset of `TextEditorPane`, so tests can pass a fake. */
export interface IFormattableEditor {
    getText(): string;
    applyExternalEdits(edits: readonly ITextEdit[], label: string): void;
    readonly viewState: { selections: ISelection[] };
}

/**
 * Every selection stays at its previous position, clamped to the new text; none is dropped (VS Code's
 * `FormattingEdit.execute` keeps all of them). They are not shifted with the edits: `applyEdits` would put a
 * cursor inside a large replacement after the inserted text.
 */
export function applyFormattingEdits(editor: IFormattableEditor, edits: readonly ITextEdit[], label: string): void {
    const before = editor.viewState.selections;
    editor.applyExternalEdits(edits, label);
    const lines = editor.getText().split("\n");
    const clamp = ({ line, character }: IPosition): IPosition => {
        const clampedLine = Math.min(line, lines.length - 1);
        return { line: clampedLine, character: Math.min(character, lines[clampedLine].length) };
    };
    const origin = { line: 0, character: 0 };
    const kept = before.length === 0 ? [{ anchor: origin, active: origin }] : before;
    editor.viewState.selections = kept.map((selection) => {
        const anchor = clamp(selection.anchor);
        const active = clamp(selection.active);
        return createSelection(anchor.line, anchor.character, active.line, active.character);
    });
}
