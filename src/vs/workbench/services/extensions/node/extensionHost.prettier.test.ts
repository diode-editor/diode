import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createExtensionTestHarness } from "../../../../../TestUtils/ExtensionTestHarness.ts";
import { MARKETPLACE_OFFLINE } from "../../../../../TestUtils/marketplaceEnv.ts";
import {
    FORMATTED_JSON,
    FORMATTED_MD,
    type IInstalledPrettier,
    installPrettier,
    MESSY_JS,
    MESSY_JSON,
    MESSY_MD,
    PRETTIER_ID,
    PRETTIER_LANGUAGE_SERVICE,
} from "../../../../../TestUtils/prettierFixture.ts";
import { createTestConfigurationService } from "../../../../../TestUtils/testConfigurationService.ts";
import { settle } from "../../../../../TestUtils/timing.ts";
import { createSelection } from "../../../../editor/common/core/iSelection.ts";
import {
    type ILanguageFeaturesService,
    LanguageFeaturesServiceDIToken,
} from "../../../../editor/common/services/languageFeatures.ts";
import { registerAction } from "../../../../platform/actions/common/commandAction.ts";
import { IConfigurationServiceDIToken } from "../../../../platform/configuration/common/iConfigurationServiceDIToken.ts";
import { Container } from "../../../../platform/instantiation/common/diContainer.ts";
import { KeybindingRegistry } from "../../../../platform/keybinding/common/keybindingRegistry.ts";
import { formatDocumentAction, formatSelectionAction } from "../../../contrib/format/browser/formatActions.ts";
import { type StatusBarService, StatusBarServiceDIToken } from "../../../services/statusbar/common/statusBarService.ts";
import { EditorServiceDIToken } from "../../editor/common/editorService.ts";

// The subprocess runs under tsx, like `npm start`; prettier is ESM and the tsx hook sends
// `import … from "vscode"` to the CJS resolver, so the real ESM load path is proven on the
// built binary by e2e/prettierFormat.test.ts, not here.
let installed: IInstalledPrettier;

function registerFormatActions(harness: {
    commandRegistry: Parameters<typeof registerAction>[0];
    group: unknown;
    languageFeatures: ILanguageFeaturesService;
}): string[] {
    const notices: string[] = [];
    const statusBar = {
        addEntry: (entry: { text: string }) => {
            notices.push(entry.text);
            return { dispose: () => undefined };
        },
    } as unknown as StatusBarService;
    const accessor = new Container();
    accessor.bind(EditorServiceDIToken, () => harness.group as never);
    accessor.bind(LanguageFeaturesServiceDIToken, () => harness.languageFeatures);
    accessor.bind(IConfigurationServiceDIToken, () => createTestConfigurationService());
    accessor.bind(StatusBarServiceDIToken, () => statusBar);
    const keybindings = new KeybindingRegistry();
    registerAction(harness.commandRegistry, keybindings, accessor, formatDocumentAction);
    registerAction(harness.commandRegistry, keybindings, accessor, formatSelectionAction);
    return notices;
}

async function harnessWith(file: {
    name: string;
    content: string;
}): Promise<Awaited<ReturnType<typeof createExtensionTestHarness>>> {
    return createExtensionTestHarness({
        languageService: PRETTIER_LANGUAGE_SERVICE,
        initialFile: file,
        extensions: [installed.registration],
        activateEvents: ["onStartupFinished"],
    });
}

describe.skipIf(MARKETPLACE_OFFLINE)("ExtensionHost — stock prettier from the marketplace", () => {
    beforeAll(async () => {
        installed = await installPrettier();
        expect(installed.registration.id).toBe(PRETTIER_ID);
    }, 180_000);

    afterAll(() => {
        installed.dispose();
    });

    it("Format Document brings markdown to prettier's format", { timeout: 120_000 }, async () => {
        const harness = await harnessWith({ name: "doc.md", content: MESSY_MD });
        try {
            registerFormatActions(harness);
            await settle();

            await harness.commandRegistry.execute("editor.action.formatDocument");
            await settle();

            expect(harness.group.getActiveEditor()?.getText()).toBe(FORMATTED_MD);
        } finally {
            await harness.dispose();
        }
    });

    it("Format Document brings json to prettier's format", { timeout: 120_000 }, async () => {
        const harness = await harnessWith({ name: "doc.json", content: MESSY_JSON });
        try {
            registerFormatActions(harness);
            await settle();

            await harness.commandRegistry.execute("editor.action.formatDocument");
            await settle();

            expect(harness.group.getActiveEditor()?.getText()).toBe(FORMATTED_JSON);
        } finally {
            await harness.dispose();
        }
    });

    it("a formatted document is left untouched by a repeated call", { timeout: 120_000 }, async () => {
        const harness = await harnessWith({ name: "doc.md", content: FORMATTED_MD });
        try {
            registerFormatActions(harness);
            await settle();

            await harness.commandRegistry.execute("editor.action.formatDocument");
            await settle();

            expect(harness.group.getActiveEditor()?.getText()).toBe(FORMATTED_MD);
            // Nothing to change, so there must be no undo step either.
            harness.group.getActiveEditor()?.undo();
            expect(harness.group.getActiveEditor()?.getText()).toBe(FORMATTED_MD);
        } finally {
            await harness.dispose();
        }
    });

    it("Format Selection edits only the selected line", { timeout: 120_000 }, async () => {
        // The language is javascript: prettier's range formatting is truly partial only
        // there (it ignores markdown, and expands json to the whole document).
        const harness = await harnessWith({ name: "doc.js", content: MESSY_JS });
        try {
            registerFormatActions(harness);
            await settle();

            // Only the second line is selected (`const  b   =  2`).
            harness.group.getActiveEditor()!.viewState.selections = [createSelection(1, 0, 1, 15)];
            await harness.commandRegistry.execute("editor.action.formatSelection");
            await settle();

            expect(harness.group.getActiveEditor()?.getText()).toBe("const  a   =  1\nconst b = 2;\n");
        } finally {
            await harness.dispose();
        }
    });

    it(
        "Format Selection over two selections: prettier's whole-document edits clash, the ranges merge",
        { timeout: 120_000 },
        async () => {
            // Prettier 12 has no `provideDocumentRangesFormattingEdits`, so each range is its own call; each answer
            // replaces the whole document, the two answers intersect, and the union of the ranges is formatted anew
            // (upstream `formatDocumentRangesWithProvider` does the same), the line between included.
            const harness = await harnessWith({ name: "doc.js", content: `${MESSY_JS}const  c   =  3\n` });
            try {
                registerFormatActions(harness);
                await settle();

                const editor = harness.group.getActiveEditor()!;
                editor.viewState.selections = [createSelection(2, 0, 2, 15), createSelection(0, 0, 0, 15)];
                await harness.commandRegistry.execute("editor.action.formatSelection");
                await settle();

                expect(editor.getText()).toBe("const a = 1;\nconst b = 2;\nconst c = 3;\n");
            } finally {
                await harness.dispose();
            }
        },
    );
});
