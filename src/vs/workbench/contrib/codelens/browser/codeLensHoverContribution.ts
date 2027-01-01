import { trackSetChanges } from "../../../../base/common/event.ts";
import { Disposable, type IDisposable, toDisposable } from "../../../../base/common/lifecycle.ts";
import type { CodeLensHoverEvent } from "../../../../editor/browser/editorElement.ts";
import { token } from "../../../../platform/instantiation/common/diContainer.ts";
import {
    type IManagedHoverTarget,
    type ManagedHoverService,
    ManagedHoverServiceDIToken,
} from "../../../services/hover/browser/managedHoverService.ts";

/** `TextEditorPane` matches structurally; the DI module does the binding. */
export interface ICodeLensHoverEditor {
    onDidHoverCodeLens(listener: (event: CodeLensHoverEvent) => void): IDisposable;
}

export interface ICodeLensHoverEditorSource {
    /** The tabs' text editors of every group: the diff and the panels have no lenses. */
    getEditors(): readonly ICodeLensHoverEditor[];
    onDidChangeEditors(listener: () => void): IDisposable;
}

export const CodeLensHoverEditorSourceDIToken = token<ICodeLensHoverEditorSource>("CodeLensHoverEditorSource");
export const CodeLensHoverContributionDIToken = token<CodeLensHoverContribution>("CodeLensHoverContribution");

/**
 * Upstream `CodeLensContentWidget.withCommands`: the `title` of each command is its `tooltip`, here in the window's
 * popup. Not in the editor's own assembly (`TextEditorPaneBuilder`): the popup's service opens links in editors, so it
 * is built over them.
 */
export class CodeLensHoverContribution extends Disposable {
    public static dependencies = [CodeLensHoverEditorSourceDIToken, ManagedHoverServiceDIToken] as const;

    /** The command the mouse is on. */
    private target: IManagedHoverTarget | null = null;

    public constructor(
        editors: ICodeLensHoverEditorSource,
        private readonly hover: Pick<ManagedHoverService, "enter" | "leave" | "hide" | "update">,
    ) {
        super();
        this.register(
            trackSetChanges(
                () => new Set(editors.getEditors()),
                (listener) =>
                    editors.onDidChangeEditors(() => {
                        listener(undefined);
                    }),
                (editor) => {
                    const subscription = editor.onDidHoverCodeLens((event) => {
                        this.handleHover(event);
                    });
                    return toDisposable(() => {
                        subscription.dispose();
                        // A closed editor does not tell that its command is gone.
                        this.leave();
                    });
                },
            ),
        );
    }

    private handleHover(event: CodeLensHoverEvent): void {
        switch (event.type) {
            case "enter":
                this.target = { content: event.command.tooltip, anchor: event.anchor };
                this.hover.enter(this.target);
                return;
            case "change":
                if (this.target === null) return;
                this.target.content = event.command.tooltip;
                this.target.anchor = event.anchor;
                this.hover.update(this.target);
                return;
            case "press":
                this.hover.hide(this.target);
                return;
            case "leave":
                this.leave();
        }
    }

    private leave(): void {
        this.hover.leave(this.target);
        this.target = null;
    }
}
