import { describe, expect, it, vi } from "vitest";

import {
    createExtensionTestHarness,
    documentVersion,
    extensionFixture,
    provideInlineCompletions,
} from "../../../../../TestUtils/ExtensionTestHarness.ts";
import { settle } from "../../../../../TestUtils/timing.ts";
import { Uri } from "../../../../base/common/uri.ts";
import { createRange } from "../../../../editor/common/core/iRange.ts";
import { createTextEdit } from "../../../../editor/common/core/iTextEdit.ts";
import { InlineCompletionTriggerKind } from "../../../../editor/common/languages/iInlineCompletionSource.ts";

describe("ExtensionHost — the command of an inline completion (subprocess)", () => {
    it("[api:InlineCompletionItem.command] [api:languages.registerInlineCompletionItemProvider] runs in the subprocess with its own object and sees the edit made before it; an unknown one is a log line", async () => {
        const stderr: string[] = [];
        const record = (message: string): void => {
            stderr.push(message);
        };
        const harness = await createExtensionTestHarness({
            initialFile: { name: "main.ts", content: "he" },
            extensions: [extensionFixture("test.inlineCompletionCommand", "providesInlineCompletionCommand.cjs")],
            stderrLogger: {
                error: record,
                warn: record,
                info: record,
                debug: record,
                trace: record,
                isEnabled: () => true,
            },
        });
        try {
            await settle();
            const uri = Uri.file(`${harness.tmpDir}/main.ts`).toString();
            const [item, unknown] = await provideInlineCompletions(harness, {
                uri,
                languageId: "typescript",
                versionId: documentVersion(harness, uri),
                line: 0,
                character: 2,
                triggerKind: InlineCompletionTriggerKind.Invoke,
            });
            expect(await harness.commandRegistry.execute("inlineCommand.runs")).toEqual([]);

            harness.group
                .getActiveEditor()
                ?.applyExternalEdits([createTextEdit(createRange(0, 0, 0, 2), item.insertText)], "accept");
            item.command?.run();

            await vi.waitFor(async () => {
                expect(await harness.commandRegistry.execute("inlineCommand.runs")).toEqual([
                    { same: true, text: "hello()" },
                ]);
            });

            unknown.command?.run();
            await vi.waitFor(() => {
                expect(stderr.join("\n")).toContain('command "inlineCommand.missing" not found');
            });
        } finally {
            await harness.dispose();
        }
    });
});
