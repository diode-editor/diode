import { afterEach, describe, expect, it, vi } from "vitest";

import { typeText } from "../../../../../TestUtils/domQueries.ts";
import { drawSelections } from "../../../../../TestUtils/snippetPane.ts";
import { type ISnippetsApp, startSnippetsApp } from "../../../../../TestUtils/snippetsApp.ts";
import { CancellationTokenNone } from "../../../../base/common/cancellation.ts";
import { createRange } from "../../../../editor/common/core/iRange.ts";
import { LanguageFeaturesServiceDIToken } from "../../../../editor/common/services/languageFeatures.ts";
import { getCodeActions } from "../../../../editor/contrib/codeAction/codeAction.ts";
import { IConfigurationServiceDIToken } from "../../../../platform/configuration/common/iConfigurationServiceDIToken.ts";

const surround = (name: string): { body: string } => ({ body: `${name}($TM_SELECTED_TEXT)$0` });
const template = (name: string): { body: string; isFileTemplate: true } => ({
    body: `${name} \${1:x}`,
    isFileTemplate: true,
});

const SNIPPETS = {
    plaintext: {
        Bold: { prefix: "bold", body: "<b>$TM_SELECTED_TEXT</b>$0" },
        Plain: { prefix: "plain", body: "plain $0" },
        Letter: { prefix: "letter", body: "Dear ${1:name},\n$0", isFileTemplate: true },
    },
};

/** Five of each: the fifth goes behind the overflow action. */
const MANY = {
    plaintext: {
        ...Object.fromEntries(["A", "B", "C", "D", "E"].map((name) => [`Wrap ${name}`, surround(name)])),
        ...Object.fromEntries(["A", "B", "C", "D", "E"].map((name) => [`Start ${name}`, template(name)])),
    },
};

describe("snippet code actions", () => {
    let app: ISnippetsApp;

    afterEach(() => {
        app.dispose();
    });

    async function openMenu(): Promise<string> {
        app.harness.testApp.sendKey("Ctrl+K");
        app.harness.testApp.sendKey("Ctrl+Q");
        await vi.waitFor(() => {
            expect(app.screen()).toMatch(/Select Code Action|No code actions available/);
        });
        return app.screen();
    }

    it("a selection: Ctrl+. offers the snippets that surround it; one applied wraps it", async () => {
        app = startSnippetsApp({ text: "word", snippets: SNIPPETS });
        app.harness.testApp.sendKey("Shift+End");
        const menu = await openMenu();
        expect(menu).toMatch(/Surround With: Bold\s+refactor\.surround/);
        expect(menu).not.toContain("Surround With: Plain");
        expect(menu).not.toContain("Letter");
        expect(menu).not.toContain("More...");
        app.harness.testApp.sendKey("Enter");
        await vi.waitFor(() => {
            expect(drawSelections(app.pane())).toBe("<b>word</b>|");
        });
    });

    it("an empty file: Ctrl+. offers its language's file templates; one applied fills the file", async () => {
        app = startSnippetsApp({ text: "", snippets: SNIPPETS });
        const menu = await openMenu();
        expect(menu).toMatch(/Start with: Letter\s+refactor\.surround/);
        expect(menu).not.toContain("Surround With");
        app.harness.testApp.sendKey("Enter");
        await vi.waitFor(() => {
            expect(drawSelections(app.pane())).toBe("Dear [name],\n");
        });
    });

    it("no selection in a file with text: neither", async () => {
        app = startSnippetsApp({ text: "word", snippets: SNIPPETS });
        expect(await openMenu()).toContain("No code actions available");
    });

    it.each([
        { text: "word", shown: "Surround With: Wrap D", hidden: "Wrap E", more: "More...", first: "Wrap A" },
        { text: "", shown: "Start with: Start D", hidden: "Start E", more: "Start with Snippet", first: "Start A" },
    ])("the fifth is behind $more, which opens the command's picker", async ({ text, shown, hidden, more, first }) => {
        app = startSnippetsApp({ text, snippets: MANY });
        app.harness.testApp.sendKey("Shift+End");
        const menu = await openMenu();
        expect(menu).toContain(shown);
        expect(menu).not.toContain(hidden);
        typeText(app.harness.testApp, more);
        await vi.waitFor(() => {
            expect(app.screen()).not.toContain(first);
        });
        app.harness.testApp.sendKey("Enter");
        await vi.waitFor(() => {
            expect(app.screen()).toContain("Select a snippet");
        });
        expect(app.screen()).toContain(hidden);
    });

    it("four: all of them, no overflow action", async () => {
        const four = Object.fromEntries(["A", "B", "C", "D"].map((name) => [`Wrap ${name}`, surround(name)]));
        app = startSnippetsApp({ text: "word", snippets: { plaintext: four } });
        app.harness.testApp.sendKey("Shift+End");
        const menu = await openMenu();
        expect(menu).toContain("Surround With: Wrap D");
        expect(menu).not.toContain("More...");
    });

    it("of kind refactor.surround: not among the source actions", async () => {
        app = startSnippetsApp({ text: "word", snippets: SNIPPETS });
        app.harness.testApp.sendKey("Shift+End");
        void app.harness.commands.execute("editor.action.sourceAction");
        await vi.waitFor(() => {
            expect(app.screen()).toContain("No source actions available");
        });
    });

    it("editor.snippets.codeActions.enabled: false — none in the menu; true again brings them back", async () => {
        app = startSnippetsApp({ text: "", snippets: SNIPPETS });
        const configuration = app.harness.container.get(IConfigurationServiceDIToken);
        await configuration.updateValue("editor.snippets.codeActions.enabled", false);
        expect(await openMenu()).toContain("No code actions available");
        await configuration.updateValue("editor.snippets.codeActions.enabled", true);
        await vi.waitFor(async () => {
            expect(await openMenu()).toContain("Start with: Letter");
        });
    });

    it("applied by id: one of the last answer goes in; an unknown id, or one of an earlier answer, does nothing", async () => {
        app = startSnippetsApp({ text: "", snippets: SNIPPETS });
        const registry = app.harness.container.get(LanguageFeaturesServiceDIToken).codeActionProvider;
        const pane = app.pane();
        const request = {
            uri: pane.uri.toString(),
            languageId: pane.languageId,
            versionId: pane.model.document.versionId,
            range: createRange(0, 0, 0, 0),
        };
        const [item] = await getCodeActions(registry, pane, request, CancellationTokenNone);
        const [latest] = await getCodeActions(registry, pane, request, CancellationTokenNone);
        await expect(item.provider.applyCodeAction("unknown")).resolves.toBe(false);
        await expect(item.provider.applyCodeAction(item.action.id)).resolves.toBe(false);
        expect(pane.getText()).toBe("");
        await expect(latest.provider.applyCodeAction(latest.action.id)).resolves.toBe(true);
        expect(pane.getText()).toBe("Dear name,\n");
    });

    it("with no editor, an offered action does not apply", async () => {
        app = startSnippetsApp({ text: "", snippets: SNIPPETS });
        const registry = app.harness.container.get(LanguageFeaturesServiceDIToken).codeActionProvider;
        const pane = app.pane();
        const request = {
            uri: pane.uri.toString(),
            languageId: pane.languageId,
            versionId: pane.model.document.versionId,
            range: createRange(0, 0, 0, 0),
        };
        const [item] = await getCodeActions(registry, pane, request, CancellationTokenNone);
        await app.harness.commands.execute("workbench.action.closeAllEditors");
        await expect(item.provider.applyCodeAction(item.action.id)).resolves.toBe(false);
    });

    it("an action offered for another version of the file, or for another file, does not apply", async () => {
        app = startSnippetsApp({ text: "", snippets: SNIPPETS });
        const registry = app.harness.container.get(LanguageFeaturesServiceDIToken).codeActionProvider;
        const pane = app.pane();
        const request = {
            uri: pane.uri.toString(),
            languageId: pane.languageId,
            versionId: pane.model.document.versionId,
            range: createRange(0, 0, 0, 0),
        };
        const [item] = await getCodeActions(registry, pane, request, CancellationTokenNone);
        expect(item.action.title).toBe("Start with: Letter");
        // Another file: none for it; and the one offered does not go into the editor that took over.
        expect(
            await getCodeActions(registry, pane, { ...request, uri: "file:///elsewhere.txt" }, CancellationTokenNone),
        ).toEqual([]);
        await app.harness.commands.execute("workbench.action.files.newUntitledFile");
        await vi.waitFor(() => {
            expect(app.pane()).not.toBe(pane);
        });
        await expect(item.provider.applyCodeAction(item.action.id)).resolves.toBe(false);
        expect(app.pane().getText()).toBe("");
        await app.harness.commands.execute("workbench.action.navigateBack");
        await vi.waitFor(() => {
            expect(app.pane()).toBe(pane);
        });

        const [again] = await getCodeActions(registry, pane, request, CancellationTokenNone);
        typeText(app.harness.testApp, "x");
        await expect(again.provider.applyCodeAction(again.action.id)).resolves.toBe(false);
        expect(pane.getText()).toBe("x");
    });
});
