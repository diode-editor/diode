import { TUIPasteEvent } from "@tuidom/core/dom/events/tuiPasteEvent";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../TestUtils/TempWorkspace.ts";
import { settle } from "../../../TestUtils/timing.ts";
import { Uri } from "../../base/common/uri.ts";
import type { EditorElement } from "../../editor/browser/editorElement.ts";
import type { DocumentPasteEdit } from "../../editor/common/languages/iDocumentPasteEditSource.ts";
import { LanguageFeaturesServiceDIToken } from "../../editor/common/services/languageFeatures.ts";
import { ClipboardDIToken } from "../../platform/clipboard/common/iClipboard.ts";
import { CommandRegistryDIToken } from "../../platform/commands/common/commandRegistry.ts";
import { IConfigurationServiceDIToken } from "../../platform/configuration/common/iConfigurationServiceDIToken.ts";
import { EditorServiceDIToken } from "../services/editor/common/editorService.ts";
import { StatusBarServiceDIToken } from "../services/statusbar/common/statusBarService.ts";

/** Both ways a paste comes in — Ctrl+V and the terminal's own — through the paste providers. */
describe("Workbench: paste edit providers", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;
    const provide = vi.fn((text: string): Partial<DocumentPasteEdit> => ({ insertText: text.toUpperCase() }));

    const editor = () => h.testApp.querySelector("EditorElement") as EditorElement;
    const frame = () => {
        h.testApp.render();
        return h.testApp.backend.screenToString();
    };

    async function bracketedPaste(text: string): Promise<void> {
        editor().dispatchEvent(new TUIPasteEvent(text));
        await settle();
    }

    async function ctrlV(text: string): Promise<void> {
        await h.container.get(ClipboardDIToken).writeText(text);
        h.testApp.sendKey("Ctrl+V");
        await settle();
    }

    beforeEach(() => {
        provide.mockClear();
        ws = createTempWorkspace({ prefix: "diode-paste-edits-", files: { "a.txt": "<>\n", "left.txt": "x\n" } });
        h = createAppTestHarness({ workspaceFolder: ws.dir, openFile: ws.path("a.txt") });
        h.container.get(LanguageFeaturesServiceDIToken).documentPasteEditProvider.register("*", {
            copyMimeTypes: [],
            pasteMimeTypes: ["text/plain"],
            providedPasteEditKinds: ["upper"],
            provideDocumentPasteEdits: ({ dataTransfer }) =>
                Promise.resolve({
                    edits: [{ title: "Upper", kind: "upper", insertText: "", ...provide(dataTransfer[0][1]) }],
                    dispose: () => undefined,
                }),
        });
        h.workbench.focusEditor();
        h.testApp.sendKey("ArrowRight");
    });

    afterEach(() => {
        h.dispose();
        ws.dispose();
    });

    it.each([
        ["bracketed paste", bracketedPaste],
        ["Ctrl+V", ctrlV],
    ])("%s: the provider's text is in the frame, the caret after it, one undo takes it back", async (_name, paste) => {
        await paste("abc");
        expect(frame()).toContain("<ABC>");
        expect(editor().viewState.selections).toMatchObject([{ active: { line: 0, character: 4 } }]);
        h.testApp.sendKey("Ctrl+Z");
        expect(frame()).toContain("<>");
    });

    it("the text and the additional edit are one undo step", async () => {
        const resource = Uri.file(ws.path("a.txt")).toString();
        const range = { start: { line: 1, character: 0 }, end: { line: 1, character: 0 } };
        provide.mockReturnValueOnce({
            insertText: { snippet: "${1:in}" },
            additionalEdit: [{ resource, edits: [{ range, text: "import" }] }],
        });
        await bracketedPaste("abc");
        expect(editor().viewState.document.getText()).toBe("<in>\nimport");
        h.testApp.sendKey("Ctrl+Z");
        expect(editor().viewState.document.getText()).toBe("<>\n");
    });

    it("what a provider put on copy comes back with the paste of that text, over Ctrl+V and the terminal", async () => {
        const mimeType = "application/x-demo";
        h.container.get(LanguageFeaturesServiceDIToken).documentPasteEditProvider.register("*", {
            copyMimeTypes: [mimeType],
            pasteMimeTypes: [mimeType],
            providedPasteEditKinds: ["from"],
            prepareDocumentPaste: ({ ranges }) => Promise.resolve([[mimeType, `from ${String(ranges.length)}`]]),
            provideDocumentPasteEdits: ({ dataTransfer }) =>
                Promise.resolve({
                    edits: [{ title: "From", kind: "from", insertText: `[${dataTransfer.at(-1)?.[1] ?? ""}]` }],
                    dispose: () => undefined,
                }),
        });
        h.testApp.sendKey("Shift+ArrowRight");
        h.testApp.sendKey("Ctrl+X");
        await settle();
        expect(editor().viewState.document.getText()).toBe("<\n");
        h.testApp.sendKey("Ctrl+V");
        await settle();
        expect(frame()).toContain("<[from 1]");
        await bracketedPaste(">");
        expect(frame()).toContain("<[from 1][from 1]");
        await bracketedPaste("abc");
        expect(frame()).toContain("<[from 1][from 1]ABC");
    });

    it("editor.pasteAs.enabled off: the text as it is, at once", async () => {
        await h.container.get(IConfigurationServiceDIToken).updateValue("editor.pasteAs.enabled", false);
        editor().dispatchEvent(new TUIPasteEvent("abc"));
        expect(frame()).toContain("<abc>");
        expect(provide).not.toHaveBeenCalled();
    });

    it("editor.pasteAs.preferences: the preferred edit goes in", async () => {
        await h.container.get(IConfigurationServiceDIToken).updateValue("editor.pasteAs.preferences", ["text"]);
        await ctrlV("abc");
        expect(frame()).toContain("<abc>");
    });

    describe("Paste As", () => {
        const commands = () => h.container.get(CommandRegistryDIToken);

        /** The command, which is over only when the user has picked. */
        let command: Promise<unknown>;

        async function pasteAs(text: string, args?: unknown): Promise<void> {
            await h.container.get(ClipboardDIToken).writeText(text);
            command = Promise.resolve(commands().execute("editor.action.pasteAs", args));
            await settle();
        }

        it("the picker is in the frame; the pick goes in, the plain text among them", async () => {
            await pasteAs("abc");
            const picker = frame();
            for (const shown of [
                "Select Paste Action",
                /Upper +upper/,
                /Insert Plain Text +text\.plain/,
                /│─+│ │\n.*Configure preferred paste action\.\.\. +│/,
            ]) {
                expect(picker).toMatch(shown);
            }
            h.testApp.sendKey("ArrowDown");
            h.testApp.sendKey("Enter");
            await settle();
            expect(frame()).toContain("<abc>");
            expect(frame()).not.toContain("Select Paste Action");

            await pasteAs("de");
            h.testApp.sendKey("Enter");
            await settle();
            expect(frame()).toContain("<abcDE>");
        });

        it("Escape pastes nothing", async () => {
            await pasteAs("abc");
            h.testApp.sendKey("Escape");
            await command;
            expect(frame()).toContain("<>");
        });

        it("Configure preferred paste action... opens the user settings and pastes nothing", async () => {
            const open = vi.fn();
            commands().register("workbench.action.openSettingsJson", open);
            await pasteAs("abc");
            h.testApp.sendKey("ArrowDown");
            h.testApp.sendKey("ArrowDown");
            h.testApp.sendKey("Enter");
            await settle();
            expect(open).toHaveBeenCalledWith({ revealSetting: { key: "editor.pasteAs.preferences", edit: true } });
            expect(frame()).toContain("<>");
        });

        it.each([
            [{ kind: "upper" }, "<ABC>"],
            [{ kind: "text" }, "<abc>"],
            [{ preferences: ["none", "text.plain"] }, "<abc>"],
        ])("%j needs no picker", async (args, expected) => {
            await pasteAs("abc", args);
            expect(frame()).toContain(expected);
        });

        it("no edit of the kind: a message in the status bar", async () => {
            await pasteAs("abc", { kind: "none" });
            // Cut short by the width of the status bar.
            expect(frame()).toContain("No paste edits for 'none' fou");
            const entries = h.container.get(StatusBarServiceDIToken).entries();
            expect(entries.map(({ id }) => id)).toContain("pasteAs.notice");
            expect(frame()).toContain("<>");
        });

        it("Paste as Text goes past the providers", async () => {
            await h.container.get(ClipboardDIToken).writeText("abc");
            await commands().execute("editor.action.pasteAsText");
            expect(frame()).toContain("<abc>");
            expect(provide).not.toHaveBeenCalled();
        });

        it("both work in the editable side of a diff, again and again", async () => {
            const [left, right] = ["left.txt", "a.txt"].map((name) => Uri.file(ws.path(name)));
            await commands().execute("vscode.diff", left, right, "DIFF");
            h.workbench.focusEditor();
            await settle();
            const { document } = h.container.get(EditorServiceDIToken).getActiveEditor()!.viewState;
            await pasteAs("a", { kind: "upper" });
            expect(document.getText()).toBe("A<>\n");
            await commands().execute("editor.action.pasteAsText");
            expect(document.getText()).toBe("Aa<>\n");

            // Nothing of the two commands is left behind: a diff has no providers for an ordinary paste.
            provide.mockClear();
            h.workbench.view.focusManager?.activeElement?.dispatchEvent(new TUIPasteEvent("b"));
            await settle();
            expect(document.getText()).toBe("Aab<>\n");
            expect(provide).not.toHaveBeenCalled();
        });

        it("an ordinary paste with the picker open goes in once", async () => {
            await pasteAs("a");
            await bracketedPaste("bc");
            expect(provide.mock.calls).toEqual([["a"], ["bc"]]);
            expect(editor().viewState.document.getText()).toBe("<BC>\n");
        });

        it("an empty clipboard: neither of the two does anything", async () => {
            await pasteAs("");
            await command;
            await commands().execute("editor.action.pasteAsText");
            expect(frame()).not.toContain("Select Paste Action");
            expect(frame()).toContain("<>");
        });

        // Upstream's CopyPasteController.pasteAs starts with editor.focus(): the user goes on typing after the pasted text.
        it.each([
            ["Paste as Text", () => commands().execute("editor.action.pasteAsText")],
            ["Paste As with a kind", () => commands().execute("editor.action.pasteAs", { kind: "text" })],
            [
                "Paste As with a pick",
                async () => {
                    void commands().execute("editor.action.pasteAs");
                    await settle();
                    h.testApp.sendKey("ArrowDown");
                    h.testApp.sendKey("Enter");
                },
            ],
        ])("%s run while the file tree has the focus: typing goes on in the editor", async (_name, run) => {
            await h.container.get(ClipboardDIToken).writeText("abc");
            await commands().execute("workbench.view.explorer");
            await settle();
            expect(h.workbench.view.focusManager?.activeElement).not.toBe(editor());
            await run();
            await settle();
            expect(frame()).toContain("<abc>");
            h.testApp.sendKey("x");
            await settle();
            expect(frame()).toContain("<abcx>");
        });

        it("without an open editor there is nothing to paste into", async () => {
            await commands().execute("workbench.action.closeActiveEditor");
            await pasteAs("abc");
            await commands().execute("editor.action.pasteAsText");
            expect(frame()).not.toContain("Select Paste Action");
        });
    });
});
