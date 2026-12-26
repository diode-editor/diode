import { afterEach, describe, expect, it, vi } from "vitest";

import {
    createExtensionTestHarness,
    extensionFixture,
    type IExtensionHarness,
} from "../../../../../TestUtils/ExtensionTestHarness.ts";
import { createTestConfigurationService } from "../../../../../TestUtils/testConfigurationService.ts";
import { settle } from "../../../../../TestUtils/timing.ts";
import { NULL_LANGUAGE_CONFIGURATION_SERVICE } from "../../../../editor/common/languages/iLanguageConfigurationService.ts";
import { InlineCompletionsService } from "../../../contrib/inlineCompletions/browser/inlineCompletionsService.ts";
import type { CompletionService } from "../../../contrib/suggest/browser/completionService.ts";

interface IReport {
    /** `[line, character]` of `activeTextEditor.selection.active` at each run of the command. */
    readonly carets: readonly (readonly [number, number])[];
    /** The caret line at each request to the provider. */
    readonly asked: readonly string[];
}

/** No suggest popup. */
const NO_POPUP = {
    isOpen: () => false,
    onDidClose: () => ({ dispose: () => undefined }),
    onDidShow: () => ({ dispose: () => undefined }),
    setInlineSuggestionsState: () => ({ dispose: () => undefined }),
} as unknown as CompletionService;

/** Upstream: the accept moves the caret, `stop()`s the model, and only then runs `completion.command`. */
describe("ExtensionHost — the command of an accepted inline completion edits the document", () => {
    let harness: IExtensionHarness | undefined;
    let service: InlineCompletionsService | undefined;

    afterEach(async () => {
        service?.dispose();
        service = undefined;
        await harness?.dispose();
        harness = undefined;
    });

    /** `content` with the caret at its end, the ghost shown and accepted, the command's edit landed. */
    async function acceptAndWaitForEdit(content: string): Promise<{ text: string; report: IReport }> {
        const h = await createExtensionTestHarness({
            initialFile: { name: "main.txt", content },
            extensions: [extensionFixture("test.inlineEdits", "inlineCompletionCommandEdits.cjs")],
        });
        harness = h;
        const editor = h.group.getActiveEditor();
        if (editor === null) throw new Error("no editor");
        editor.focusEditor();
        const end = { line: 0, character: content.length };
        editor.viewState.selections = [{ anchor: end, active: end, idealColumn: undefined }];
        await settle();
        service = new InlineCompletionsService(
            h.group,
            NO_POPUP,
            createTestConfigurationService({ "editor.inlineSuggest.delay": 0 }),
            h.languageFeatures,
            undefined,
            NULL_LANGUAGE_CONFIGURATION_SERVICE,
            undefined,
        );
        await service.trigger();
        expect(service.isOpen()).toBe(true);

        service.acceptCurrent();
        await vi.waitFor(() => {
            expect(editor.model.document.getText()).toContain("!");
        });
        // A follow-up request, if any, goes out after `editor.inlineSuggest.delay`.
        await settle();
        await settle();
        const report = (await h.commandRegistry.execute("inlineEdits.report")) as IReport;
        return { text: editor.model.document.getText(), report };
    }

    it("[api:InlineCompletionItem.command] the command sees the caret after the accepted text and inserts there", async () => {
        const { text, report } = await acceptAndWaitForEdit("he");
        expect(text).toBe("hello()!");
        expect(report.carets).toEqual([[0, 7]]);
    });

    it("[api:InlineCompletionItem.command] the command of a snippet item sees the caret at the tab stop", async () => {
        const { report } = await acceptAndWaitForEdit("sn");
        // `snip(x)` with the placeholder `x` selected.
        expect(report.carets).toEqual([[0, 6]]);
    });

    it("[api:InlineCompletionItem.command] the command's own edit asks for no new suggestion", async () => {
        const { report } = await acceptAndWaitForEdit("he");
        expect(report.asked).toEqual(["he"]);
    });
});
