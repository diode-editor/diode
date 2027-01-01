import { Disposable, DisposableMap, type IDisposable } from "../../../../base/common/lifecycle.ts";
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

    private readonly attached = this.register(new DisposableMap<ICodeLensHoverEditor>());
    /** The command the mouse is on. */
    private target: IManagedHoverTarget | null = null;

    public constructor(
        private readonly editors: ICodeLensHoverEditorSource,
        private readonly hover: Pick<ManagedHoverService, "enter" | "leave" | "update">,
    ) {
        super();
        this.register(
            editors.onDidChangeEditors(() => {
                this.syncEditors();
            }),
        );
        this.syncEditors();
    }

    private syncEditors(): void {
        // A closed editor is not heard any more.
        this.leave();
        this.attached.clearAndDisposeAll();
        for (const editor of this.editors.getEditors()) {
            this.attached.set(
                editor,
                editor.onDidHoverCodeLens((event) => {
                    this.handleHover(event);
                }),
            );
        }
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
            case "leave":
                this.leave();
        }
    }

    private leave(): void {
        this.hover.leave(this.target);
        this.target = null;
    }
}
