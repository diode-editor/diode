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

    it("the fifth surrounding snippet is behind More..., which opens Surround with Snippet", async () => {
        app = startSnippetsApp({ text: "word", snippets: MANY });
        app.harness.testApp.sendKey("Shift+End");
        const menu = await openMenu();
        expect(menu).toContain("Surround With: Wrap D");
        expect(menu).not.toContain("Wrap E");
        typeText(app.harness.testApp, "More");
        await vi.waitFor(() => {
            expect(app.screen()).not.toContain("Wrap A");
        });
        app.harness.testApp.sendKey("Enter");
        await vi.waitFor(() => {
            expect(app.screen()).toContain("Select a snippet");
        });
        expect(app.screen()).toContain("Wrap E");
    });

    it("the fifth file template is behind Start with Snippet, which opens Fill File with Snippet", async () => {
        app = startSnippetsApp({ text: "", snippets: MANY });
        const menu = await openMenu();
        expect(menu).toContain("Start with: Start D");
        expect(menu).not.toContain("Start E");
        typeText(app.harness.testApp, "Start with Snippet");
        await vi.waitFor(() => {
            expect(app.screen()).not.toContain("Start A");
        });
        app.harness.testApp.sendKey("Enter");
        await vi.waitFor(() => {
            expect(app.screen()).toContain("Start E");
        });
        expect(app.screen()).toContain("Select a snippet");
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
