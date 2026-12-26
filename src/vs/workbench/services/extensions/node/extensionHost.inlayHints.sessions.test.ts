import { describe, expect, it, vi } from "vitest";

import { createExtensionTestHarness, extensionFixture } from "../../../../../TestUtils/ExtensionTestHarness.ts";
import { waitUntil } from "../../../../../TestUtils/timing.ts";
import { CancellationTokenNone, CancellationTokenSource } from "../../../../base/common/cancellation.ts";
import { setUnexpectedErrorHandler } from "../../../../base/common/errors.ts";
import { createRange } from "../../../../editor/common/core/iRange.ts";
import type { InlayHintLabelPart } from "../../../../editor/common/languages/iInlayHintsSource.ts";
import type { ILanguageService } from "../../../../editor/common/languages/iLanguageService.ts";
import { InlayHintItem } from "../../../../editor/contrib/inlayHints/browser/inlayHints.ts";
import { DEFAULT_INLAY_HINTS_OPTIONS } from "../../../../editor/contrib/inlayHints/browser/inlayHintsController.ts";

// What the subprocess still holds of the hints it answered, seen by the extension's own weak references.

const TS_LANGUAGE_SERVICE: ILanguageService = {
    getLanguageIdForResource: () => "typescript",
    getLanguageDisplayName: () => "TypeScript",
    getRegisteredLanguageIds: () => [],
    getExtensionForLanguage: () => ".ts",
    requestLanguageFeatures: () => undefined,
    onDidRequestLanguageFeatures: () => ({ dispose: () => undefined }),
};

async function open() {
    const harness = await createExtensionTestHarness({
        initialFile: { name: "main.ts", content: "abc\n" },
        languageService: TS_LANGUAGE_SERVICE,
        extensions: [extensionFixture("test.inlayHintsSessions", "inlayHintsSessions.cjs")],
    });
    const editor = harness.group.getActiveEditor();
    if (editor === null) throw new Error("no active editor");
    const run = (name: string, ...args: unknown[]): Promise<unknown> =>
        Promise.resolve(harness.commandRegistry.execute(`inlayHintsSessions.${name}`, ...args));
    const provider = () => {
        const [first] = harness.languageFeatures.inlayHintsProvider.ordered(editor.model);
        return first;
    };
    await waitUntil("the provider", () => harness.languageFeatures.inlayHintsProvider.ordered(editor.model).length > 0);
    const provide = async (token = CancellationTokenNone) =>
        provider().provideInlayHints(editor.model, createRange(0, 0, 0, 3), token);
    return { harness, editor, run, provider, provide };
}

describe("ExtensionHost — sessions of inlay hints (subprocess)", () => {
    it("the hints live as long as their list; an answer without a valid hint holds nothing", async () => {
        const { harness, run, provide } = await open();
        try {
            const list = await provide();
            expect(await run("alive")).toEqual([0]);
            list?.dispose();
            expect(await run("alive")).toEqual([]);

            await run("mode", "invalid");
            const empty = await provide();
            empty?.dispose();
            expect(await run("alive")).toEqual([]);
        } finally {
            await harness.dispose();
        }
    });

    it("a request cancelled while its answer is on the way leaves no session behind", async () => {
        const { harness, run, provide } = await open();
        try {
            await run("mode", "slow");
            const source = new CancellationTokenSource();
            const reply = provide(source.token).then(
                (list) => list?.dispose(),
                () => undefined,
            );
            // The subprocess has got the request; it answers while this process is busy, as during a long frame.
            await new Promise((done) => setTimeout(done, 50));
            Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 400);
            source.cancel();
            await reply;
            // Otherwise the provider saw the cancellation and there was no race.
            expect(await run("cancelledAtAnswer")).toEqual([false]);
            expect(await run("alive")).toEqual([]);
        } finally {
            await harness.dispose();
        }
    });

    it("edits keep the last answer only, turning the hints off frees it", async () => {
        const { harness, editor, run } = await open();
        try {
            editor.setInlayHints(DEFAULT_INLAY_HINTS_OPTIONS);
            const frame = (): string => {
                harness.app.render();
                return harness.app.backend.screenToString();
            };
            await waitUntil("the hint", () => frame().includes("ahintbc"));
            for (let i = 0; i < 5; i++) {
                editor.viewState.applyEdits([{ range: createRange(0, 0, 0, 0), text: "x" }], "test");
                await new Promise((done) => setTimeout(done, 120));
            }
            await waitUntil("the hint of the last text", () => frame().includes("xhintxxxxabc"));
            expect(await run("alive")).toHaveLength(1);
            editor.setInlayHints({ ...DEFAULT_INLAY_HINTS_OPTIONS, enabled: false });
            expect(await run("alive")).toEqual([]);
        } finally {
            await harness.dispose();
        }
    });

    it("closing the file frees its hints", async () => {
        const { harness, editor, run } = await open();
        try {
            editor.setInlayHints(DEFAULT_INLAY_HINTS_OPTIONS);
            await waitUntil("the hint", () => {
                harness.app.render();
                return harness.app.backend.screenToString().includes("ahintbc");
            });
            expect(await run("alive")).toHaveLength(1);
            await harness.group.closeAllEditors(harness.group.editorGroups.activeGroup);
            expect(await run("alive")).toEqual([]);
        } finally {
            await harness.dispose();
        }
    });

    it("a failed resolve is reported and asked again; the parts and their commands become those of the resolve", async () => {
        const { harness, run, provider, provide } = await open();
        try {
            await run("mode", "failOnce");
            const list = await provide();
            if (list === null || list === undefined) throw new Error("no hints");
            const item = new InlayHintItem(list.hints[0], provider());
            const parts = () => item.hint.label as readonly InlayHintLabelPart[];
            expect(parts()).toMatchObject([{ label: "hint", location: { uri: "git:/x/a%20b.ts?ref#f" } }]);
            await parts()[0].command?.run?.();

            const unexpected = vi.fn();
            setUnexpectedErrorHandler(unexpected);
            await item.resolve(CancellationTokenNone);
            expect(unexpected).toHaveBeenCalledExactlyOnceWith(
                expect.objectContaining({ message: expect.stringContaining("resolve exploded") as string }),
            );
            expect(item.hint).toBe(list.hints[0]);

            await Promise.all([item.resolve(CancellationTokenNone), item.resolve(CancellationTokenNone)]);
            expect(await run("resolves")).toBe(2);
            expect(item.hint).toMatchObject({ tooltip: "this is kept 😀\n**x**", textEdits: [] });
            expect(parts().map((part) => part.label)).toEqual(["first", "second"]);
            await parts()[1].command?.run?.();
            expect(await run("runs")).toEqual(["provided", "resolved"]);
        } finally {
            await harness.dispose();
        }
    });

    it("a cancelled resolve changes nothing and does not count: the next one completes the hint", async () => {
        const { harness, run, provider, provide } = await open();
        try {
            await run("mode", "slow");
            const list = await provide();
            if (list === null || list === undefined) throw new Error("no hints");
            const item = new InlayHintItem(list.hints[0], provider());
            const source = new CancellationTokenSource();
            const cancelled = item.resolve(source.token);
            await new Promise((done) => setTimeout(done, 30));
            source.cancel();
            await cancelled;
            expect(item.hint.tooltip).toBeUndefined();
            await item.resolve(CancellationTokenNone);
            expect(item.hint.tooltip).toContain("this is kept");
        } finally {
            await harness.dispose();
        }
    });

    it("thousands of hints arrive whole, with their unicode labels and markdown", async () => {
        const { harness, run, provide } = await open();
        try {
            await run("mode", "huge");
            const list = await provide();
            expect(list?.hints).toHaveLength(5000);
            expect(list?.hints[4999].label).toMatchObject([{ label: "é😀4999", tooltip: { value: "**4999**" } }]);
        } finally {
            await harness.dispose();
        }
    });
});
