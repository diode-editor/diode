import { describe, expect, it } from "vitest";

import { createTestConfigurationService } from "../../../../../TestUtils/testConfigurationService.ts";
import { createTestEditorContextMenuController } from "../../../../../TestUtils/testEditorContextMenu.ts";
import { createEditorPane } from "../../../../../TestUtils/TextEditorPaneFactory.ts";
import { Uri } from "../../../../base/common/uri.ts";
import { NULL_LANGUAGE_SERVICE } from "../../../../editor/common/languages/iLanguageService.ts";
import { NULL_TOKEN_STYLE_RESOLVER } from "../../../../editor/common/languages/iTokenStyleResolver.ts";
import { TokenizationRegistry } from "../../../../editor/common/languages/tokenizationRegistry.ts";
import { NULL_FILE_WATCHER } from "../../../../platform/files/common/iFileWatcher.ts";
import { NULL_LOG_SERVICE } from "../../../../platform/log/common/nullLogService.ts";
import { WorkbenchTheme } from "../../../../platform/theme/common/workbenchTheme.ts";
import { UndoRedoService } from "../../../../platform/undoRedo/common/undoRedoService.ts";
import type { IEditorPane } from "../../../browser/parts/editor/iEditorPane.ts";
import { darkPlusTheme } from "../../themes/common/themes/darkPlus.ts";
import { ThemeService } from "../../themes/common/themeService.ts";

import { EditorService } from "./editorService.ts";

// Upstream `FileEditorInput.getName` asks `labelService.getUriBasenameLabel`; here every resource has a formatter.
const FORMATTED = "a.ts (1a2b3c4)";

function createService(): EditorService {
    return new EditorService(
        new ThemeService(WorkbenchTheme.fromThemeFile(darkPlusTheme)),
        new TokenizationRegistry(),
        NULL_TOKEN_STYLE_RESOLVER,
        NULL_LANGUAGE_SERVICE,
        createTestConfigurationService(),
        new UndoRedoService(),
        NULL_FILE_WATCHER,
        createTestEditorContextMenuController(),
        NULL_LOG_SERVICE,
        undefined,
        undefined,
        [],
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        null,
        { getUriBasenameLabel: () => FORMATTED },
    );
}

describe("EditorService.displayName — the label service names text tabs", () => {
    it("a text tab takes the formatted name", () => {
        const service = createService();
        const pane = createEditorPane();
        pane.model.openFile(Uri.file("/repo/a.ts"));

        expect(service.displayName(pane)).toBe(FORMATTED);
        pane.dispose();
        service.dispose();
    });

    it("a label the pane was given stands", async () => {
        const service = createService();
        service.virtualDocumentSource = {
            canProvide: (scheme) => scheme === "virt",
            provide: () => Promise.resolve("text\n"),
        };
        await service.openUri(Uri.parse("virt:/dir/b.txt"));

        expect(service.displayName(service.getActiveTabPane()!)).toBe("b.txt");
        service.dispose();
    });

    it("a pane that is not a text tab keeps its label", () => {
        const service = createService();
        const diff = { label: "a.ts ↔ a.ts", uri: Uri.parse("gitlens:/a.ts") } as IEditorPane;

        expect(service.displayName(diff)).toBe("a.ts ↔ a.ts");
        service.dispose();
    });
});
