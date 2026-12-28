import { Size } from "@tuidom/core/common/geometryPromitives";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { typeText } from "../../../TestUtils/domQueries.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../TestUtils/TempWorkspace.ts";
import { createTestConfigurationService } from "../../../TestUtils/testConfigurationService.ts";
import { createCursorSelection } from "../../editor/common/core/iSelection.ts";

/** vim `O` and `cc`: upstream `editor.action.insertLineBefore` and `editor.action.reindentselectedlines`. */
describe("Workbench — Insert Line Above and Reindent Selected Lines", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;

    beforeEach(() => {
        ws = createTempWorkspace({ prefix: "diode-insert-above-", files: { "a.ts": "if (x) {\n    call();\n}\n" } });
        h = createAppTestHarness({
            workspaceFolder: ws.dir,
            size: new Size(60, 12),
            openFile: ws.path("a.ts"),
            focusEditor: true,
            // The key needs extended keys; the tier is fixed at startup (#1049).
            configurationService: createTestConfigurationService({ "terminal.tier": "kitty" }),
        });
    });

    afterEach(() => {
        h.dispose();
        ws.dispose();
    });

    function screen(): string {
        h.testApp.render();
        return h.testApp.backend.screenToString();
    }

    it("Ctrl+Shift+Enter opens an indented line above the caret's line, typing goes there", () => {
        h.activeEditor().viewState.selections = [createCursorSelection(1, 8)];

        h.testApp.sendKey("Ctrl+Shift+Enter");
        typeText(h.testApp, "log();");

        expect(h.activeEditor().getText()).toBe("if (x) {\n    log();\n    call();\n}\n");
        const lines = screen().split("\n");
        const logRow = lines.findIndex((line) => line.includes("log();"));
        expect(lines[logRow + 1]).toContain("    call();");
    });

    it("the command palette lists Insert Line Above and the Reindent commands", () => {
        expect(h.commands.getTitle("editor.action.insertLineBefore")).toBe("Insert Line Above");
        expect(h.commands.getTitle("editor.action.reindentlines")).toBe("Reindent Lines");
        expect(h.commands.getTitle("editor.action.reindentselectedlines")).toBe("Reindent Selected Lines");
    });

    it("Reindent Selected Lines on a language without indentation rules changes nothing", async () => {
        h.activeEditor().viewState.selections = [createCursorSelection(1, 0)];

        await h.commands.execute("editor.action.reindentselectedlines");

        expect(h.activeEditor().getText()).toBe("if (x) {\n    call();\n}\n");
        expect(h.activeEditor().isModified).toBe(false);
    });
});
