import { describe, expect, it, vi } from "vitest";

import { CancellationTokenNone } from "../../../../base/common/cancellation.ts";
import { Emitter } from "../../../../base/common/event.ts";
import type { InlayHint } from "../../../../editor/common/languages/iInlayHintsSource.ts";
import { InlayHintItem } from "../../../../editor/contrib/inlayHints/browser/inlayHints.ts";
import { RenderedInlayHintLabelPart } from "../../../../editor/contrib/inlayHints/browser/inlayHintsController.ts";
import { CommandRegistry } from "../../../../platform/commands/common/commandRegistry.ts";
import type { IEditorService } from "../../../services/editor/common/editorService.ts";
import type { NotificationService } from "../../../services/notification/browser/notificationService.ts";

import { InlayHintLinksService } from "./inlayHintLinksService.ts";

describe("InlayHintLinksService", () => {
    it("does nothing for a part whose link a resolve took away between the frame and the click", async () => {
        const clicked = new Emitter<RenderedInlayHintLabelPart>();
        const editors = {
            getActiveEditor: () => ({ onDidClickInlayHintPart: clicked.event }),
            onActiveEditorChanged: () => ({ dispose: () => undefined }),
        } as unknown as IEditorService;
        const goToDefinitionAt = vi.fn();
        const show = vi.fn();
        const commands = new CommandRegistry();
        const execute = vi.spyOn(commands, "execute");
        const service = new InlayHintLinksService(editors, { goToDefinitionAt }, commands, {
            show,
        } as unknown as NotificationService);

        const hint: InlayHint = {
            position: { line: 0, character: 0 },
            label: [{ label: "left", command: { id: "cmd", title: "" } }],
        };
        const item = new InlayHintItem(hint, {
            provideInlayHints: () => null,
            resolveInlayHint: () => ({ ...hint, label: "left" }),
        });
        const part = new RenderedInlayHintLabelPart(item, 0);
        expect(part.isLink).toBe(true);
        await item.resolve(CancellationTokenNone);
        // A plain string label has no parts, not a part per character.
        expect(part.part).toBeUndefined();
        clicked.fire(part);
        await Promise.resolve();

        expect(goToDefinitionAt).not.toHaveBeenCalled();
        expect(execute).not.toHaveBeenCalled();
        expect(show).not.toHaveBeenCalled();
        service.dispose();
    });
});
