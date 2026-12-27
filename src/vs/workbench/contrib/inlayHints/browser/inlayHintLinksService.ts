import { onUnexpectedError } from "../../../../base/common/errors.ts";
import { Disposable } from "../../../../base/common/lifecycle.ts";
import type { RenderedInlayHintLabelPart } from "../../../../editor/contrib/inlayHints/browser/inlayHintsController.ts";
import { type CommandRegistry, CommandRegistryDIToken } from "../../../../platform/commands/common/commandRegistry.ts";
import { token } from "../../../../platform/instantiation/common/diContainer.ts";
import { bindActiveEditor } from "../../../services/editor/browser/activeEditorBinding.ts";
import { runCodeLensCommand } from "../../../services/editor/browser/codeLensCommand.ts";
import { EditorServiceDIToken, type IEditorService } from "../../../services/editor/common/editorService.ts";
import {
    type NotificationService,
    NotificationServiceDIToken,
} from "../../../services/notification/browser/notificationService.ts";
import { type DefinitionService, DefinitionServiceDIToken } from "../../gotoDefinition/browser/definitionService.ts";

export const InlayHintLinksServiceDIToken = token<InlayHintLinksService>("InlayHintLinksService");

/** The executing half of upstream `InlayHintsController._installLinkGesture`; the controller here only shows the links. */
export class InlayHintLinksService extends Disposable {
    public static dependencies = [
        EditorServiceDIToken,
        DefinitionServiceDIToken,
        CommandRegistryDIToken,
        NotificationServiceDIToken,
    ] as const;

    public constructor(
        editors: IEditorService,
        private readonly definitions: Pick<DefinitionService, "goToDefinitionAt">,
        private readonly commands: CommandRegistry,
        private readonly notifications: NotificationService,
    ) {
        super();
        this.register(
            // A press focuses its editor, so the release of a Ctrl+click always lands in the active one.
            bindActiveEditor(editors, (editor, store) => {
                if (editor === null) return;
                store.add(
                    editor.onDidClickInlayHintPart((part) => {
                        this.open(part).catch(onUnexpectedError);
                    }),
                );
            }),
        );
    }

    /** As upstream, the location wins over the command. */
    private async open({ part, item }: RenderedInlayHintLabelPart): Promise<void> {
        if (part?.location !== undefined) {
            await this.definitions.goToDefinitionAt(part.location);
        } else if (part?.command !== undefined) {
            await runCodeLensCommand(this.commands, this.notifications, part.command, item.provider.displayName);
        }
    }
}
