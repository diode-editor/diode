import { describe, expect, it, vi } from "vitest";

import {
    createExtensionTestHarness,
    extensionFixture,
    type IExtensionHarness,
} from "../../../../../TestUtils/ExtensionTestHarness.ts";
import { simulateClick, simulateMouse } from "../../../../../TestUtils/simulateClick.ts";
import { waitUntil } from "../../../../../TestUtils/timing.ts";
import { CancellationTokenNone } from "../../../../base/common/cancellation.ts";
import { createRange } from "../../../../editor/common/core/iRange.ts";
import type { InlayHintLabelPart } from "../../../../editor/common/languages/iInlayHintsSource.ts";
import type { ILanguageService } from "../../../../editor/common/languages/iLanguageService.ts";
import { InlayHintItem } from "../../../../editor/contrib/inlayHints/browser/inlayHints.ts";
import { DEFAULT_INLAY_HINTS_OPTIONS } from "../../../../editor/contrib/inlayHints/browser/inlayHintsController.ts";
import type { ILogger } from "../../../../platform/log/common/iLogger.ts";
import type { TextEditorPane } from "../../../browser/parts/editor/textEditorPane.ts";
import { InlayHintLinksService } from "../../../contrib/inlayHints/browser/inlayHintLinksService.ts";
import type { NotificationService } from "../../notification/browser/notificationService.ts";

// The whole path of `registerInlayHintsProvider`: an extension in the subprocess → the core's registry →
// the controller → a pill on the frame.

const TS_LANGUAGE_SERVICE: ILanguageService = {
    getLanguageIdForResource: () => "typescript",
    getLanguageDisplayName: () => "TypeScript",
    getRegisteredLanguageIds: () => [],
    getExtensionForLanguage: () => ".ts",
    requestLanguageFeatures: () => undefined,
    onDidRequestLanguageFeatures: () => ({ dispose: () => undefined }),
};

const FIXTURE = extensionFixture("test.providesInlayHints", "providesInlayHints.cjs");

interface IHintsHarness {
    readonly harness: IExtensionHarness;
    readonly editor: TextEditorPane;
    readonly stderr: string[];
    frame(): string;
}

async function open(content: string): Promise<IHintsHarness> {
    const stderr: string[] = [];
    const record = (message: string): void => {
        stderr.push(message);
    };
    const stderrLogger: ILogger = {
        error: record,
        warn: record,
        info: record,
        debug: record,
        trace: record,
        isEnabled: () => true,
    };
    const harness = await createExtensionTestHarness({
        initialFile: { name: "main.ts", content },
        languageService: TS_LANGUAGE_SERVICE,
        extensions: [FIXTURE],
        stderrLogger,
    });
    const editor = harness.group.getActiveEditor();
    if (editor === null) throw new Error("no active editor");
    // The harness has no configuration service to read `editor.inlayHints.enabled` from.
    editor.setInlayHints(DEFAULT_INLAY_HINTS_OPTIONS);
    const frame = (): string => {
        harness.app.render();
        return harness.app.backend.screenToString();
    };
    return { harness, editor, stderr, frame };
}

describe("ExtensionHost — inlay hints providers (subprocess)", () => {
    it("[api:languages.registerInlayHintsProvider] [api:InlayHintsProvider.provideInlayHints] pills of two providers are merged on the frame", async () => {
        const { harness, frame } = await open("const a = f(1);\n");
        try {
            await waitUntil("both hints", () => frame().includes("const a : number = f(count: 1);"));
        } finally {
            await harness.dispose();
        }
    });

    it("a file opened after the provider is registered shows its pills with no edit", async () => {
        const { harness, frame } = await open("const a = 1;\n");
        try {
            await waitUntil("the hint in the first file", () => frame().includes("const a : number = 1;"));
            harness.group.openFile(harness.writeFile("second.ts", "const b = 2;\n"));
            // The first request is scheduled, so setting the options right after the opening is in time for it.
            harness.group.getActiveEditor()?.setInlayHints(DEFAULT_INLAY_HINTS_OPTIONS);
            await waitUntil("the hint in the second file", () => frame().includes("const b : number = 2;"));
        } finally {
            await harness.dispose();
        }
    });

    it("[api:InlayHintsProvider.resolveInlayHint] [api:InlayHintLabelPart.command] the core's hint has its location and command, a resolve completes it, a disposed list has nothing left to run", async () => {
        const { harness, editor, frame } = await open("f(1);\n");
        try {
            await waitUntil("the hint", () => frame().includes("f(count: 1);"));
            // The registry's order of the two providers is not the subject: only one of them can resolve.
            const provider = harness.languageFeatures.inlayHintsProvider
                .ordered(editor.model)
                .find((candidate) => candidate.resolveInlayHint !== undefined);
            const range = createRange(0, 0, 0, 5);
            const list = await provider?.provideInlayHints(editor.model, range, CancellationTokenNone);
            if (provider === undefined || list === null || list === undefined) throw new Error("no hints");
            const item = new InlayHintItem(list.hints[0], provider);
            const partOf = (): InlayHintLabelPart => (item.hint.label as readonly InlayHintLabelPart[])[0];
            expect(partOf().location).toEqual({ uri: editor.model.uri.toString(), range });
            await partOf().command?.run?.();

            await item.resolve(CancellationTokenNone);
            expect(item.hint.tooltip).toMatchObject({ value: "the **count**" });
            expect(item.hint.textEdits).toEqual([{ range: createRange(0, 2, 0, 2), text: "/* count */ " }]);
            expect(item.hint.paddingRight).toBe(true);
            await partOf().command?.run?.();

            list.dispose();
            await partOf().command?.run?.();
            const received = { isPosition: true, isMarker: true };
            expect(await harness.commandRegistry.execute("providesInlayHints.runs")).toEqual([
                { stage: "provided", ...received },
                { stage: "resolved", ...received },
            ]);
        } finally {
            await harness.dispose();
        }
    });

    it("[api:InlayHint.textEdits] [api:InlayHintsProvider.resolveInlayHint] a double click writes the hint into the text, with edits of the answer or of the resolve, and the hint goes away", async () => {
        const { harness, editor, frame } = await open("const a = f(1);\n");
        const doubleClick = (text: string): void => {
            const rows = frame().split("\n");
            const y = rows.findIndex((row) => row.includes(text));
            for (let i = 0; i < 2; i++) simulateClick(harness.app, rows[y].indexOf(text), y);
        };
        try {
            await waitUntil("both hints", () => frame().includes("const a : number = f(count: 1);"));
            doubleClick(": number");
            await waitUntil("the type in the text", () => editor.getText() === "const a: number = f(1);\n");
            await waitUntil("only the other hint", () => frame().includes("const a: number = f(count: 1);"));

            doubleClick("count");
            await waitUntil("the resolved edit in the text", () =>
                editor.getText().includes("const a: number = f(/* count */ 1);"),
            );
            await waitUntil("no hints", () => frame().includes("const a: number = f(/* count */ 1);"));
        } finally {
            await harness.dispose();
        }
    });

    it("turning the setting off removes the pills, turning it on brings them back", async () => {
        const { harness, editor, frame } = await open("const a = 1;\n");
        try {
            await waitUntil("the hint", () => frame().includes("const a : number = 1;"));
            editor.setInlayHints({ ...DEFAULT_INLAY_HINTS_OPTIONS, enabled: false });
            await waitUntil("no hint", () => frame().includes("const a = 1;"));
            editor.setInlayHints({ ...DEFAULT_INLAY_HINTS_OPTIONS, enabled: true });
            await waitUntil("the hint again", () => frame().includes("const a : number = 1;"));
        } finally {
            await harness.dispose();
        }
    });

    it("[api:InlayHintLabelPart.command] a Ctrl+click on a part runs its command in the subprocess with the extension's own arguments; a failure is a toast naming the extension", async () => {
        const { harness, frame } = await open("g(1);\n");
        const show = vi.fn();
        const links = new InlayHintLinksService(harness.group, { goToDefinitionAt: vi.fn() }, harness.commandRegistry, {
            show,
        } as unknown as NotificationService);
        try {
            await waitUntil("the hint", () => frame().includes("g(runfail1);"));
            const ctrlClick = (text: string): void => {
                const rows = frame().split("\n");
                const y = rows.findIndex((row) => row.includes("g(runfail1);"));
                for (const action of ["press", "release"] as const) {
                    simulateMouse(harness.app, action, rows[y].indexOf(text), y, { ctrlKey: true });
                }
            };
            ctrlClick("run");
            ctrlClick("fail");
            await waitUntil("the toast", () => show.mock.calls.length > 0);
            expect(show.mock.calls).toMatchObject([
                [{ severity: "error", message: "command exploded\nSource: test.providesInlayHints" }],
            ]);
            expect(await harness.commandRegistry.execute("providesInlayHints.runs")).toEqual([
                { stage: "clicked", isPosition: true, isMarker: true },
            ]);
        } finally {
            links.dispose();
            await harness.dispose();
        }
    });

    it("[api:InlayHintsProvider.onDidChangeInlayHints] the provider's event brings its new answer to the frame", async () => {
        const { harness, frame } = await open("const a = 1;\n");
        try {
            await waitUntil("the hint", () => frame().includes("const a : number = 1;"));
            await harness.commandRegistry.execute("providesInlayHints.refresh");
            await waitUntil("the new hint", () => frame().includes("const a : string = 1;"));
        } finally {
            await harness.dispose();
        }
    });

    it("an edit moves the pill with the text, then the provider answers for the new text", async () => {
        const { harness, editor, frame } = await open("const a = 1;\n");
        try {
            await waitUntil("the hint", () => frame().includes("const a : number = 1;"));
            editor.viewState.applyEdits([{ range: createRange(0, 0, 0, 0), text: "const b = 2;\n" }], "test");
            await waitUntil("both hints", () => {
                const text = frame();
                return text.includes("const b : number = 2;") && text.includes("const a : number = 1;");
            });
        } finally {
            await harness.dispose();
        }
    });

    it("a throwing provider is logged with its extension, the other provider's hints stay, the editor lives on", async () => {
        const { harness, editor, stderr, frame } = await open("/* THROW */ const a = f(1);\n");
        try {
            await waitUntil("the other provider's hint", () => frame().includes("const a = f(count: 1);"));
            await waitUntil("the failure in the log", () =>
                stderr.some((line) =>
                    line.includes("[test.providesInlayHints] provideInlayHints failed: Error: hints exploded"),
                ),
            );
            // Fixing the text brings the hints back after the edit's recompute.
            editor.viewState.applyEdits([{ range: createRange(0, 0, 0, 12), text: "" }], "test");
            await waitUntil("the hint after the edit", () => frame().includes("const a : number = f(count: 1);"));
        } finally {
            await harness.dispose();
        }
    });

    it("the pills go away once the registrations are disposed", async () => {
        const { harness, frame } = await open("const a = 1;\n");
        try {
            await waitUntil("the hint", () => frame().includes("const a : number = 1;"));
            await harness.commandRegistry.execute("providesInlayHints.unregister");
            await waitUntil("no hint", () => frame().includes("const a = 1;"));
        } finally {
            await harness.dispose();
        }
    });
});
