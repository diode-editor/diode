import { Point, Size } from "@tuidom/core/common/geometryPromitives";
import { TestApp } from "@tuidom/testing/TestApp";
import { describe, expect, it } from "vitest";

import { mouse } from "../../../../TestUtils/statusBarHoverHarness.ts";
import type { ILogger } from "../../../platform/log/common/iLogger.ts";
import { computeThemeVars } from "../../../platform/theme/browser/themeStyleVars.ts";
import { WorkbenchTheme } from "../../../platform/theme/common/workbenchTheme.ts";
import {
    createStatusBarHarness,
    segmentCells,
} from "../../browser/parts/statusbar/statusBarComponent.testUtils.ts";
import { darkModernTheme } from "../../services/themes/common/themes/darkModern.ts";
import type { ICommandService } from "../common/iCommandService.ts";
import type { IWireStatusBarItem } from "../common/wireTypes.ts";

import { ExtensionStatusBarAdapter } from "./extensionStatusBarAdapter.ts";

// VS Code paints the hover colors only on an item with a command (`.error-kind a:hover:not(.disabled)`; the label
// is `disabled` without one). An extension's `$(error) LSP down` without a command stays red under the mouse.
const vars = computeThemeVars(WorkbenchTheme.fromThemeFile(darkModernTheme, {}, {}));

const commands: ICommandService = {
    execute: () => undefined,
    holdInputUntil: () => undefined,
    listCommandIds: () => [],
    registerProxy: () => ({ dispose: () => undefined }),
} as unknown as ICommandService;

const logger = { error: () => undefined } as unknown as ILogger;

const errorItem: IWireStatusBarItem = {
    handle: 1,
    id: "lsp",
    alignment: "left",
    priority: 100,
    text: "LSP down",
    backgroundColor: { $themeColor: "statusBarItem.errorBackground" },
};

function hoveredBackground(items: readonly IWireStatusBarItem[]): unknown {
    const harness = createStatusBarHarness();
    const adapter = new ExtensionStatusBarAdapter(harness.statusBarService, commands, logger);
    const app = TestApp.createWithContent(harness.component.view, new Size(60, 1), vars);
    for (const item of items) {
        adapter.update(item);
        app.render();
    }
    const cells = segmentCells(harness.component.view, "LSP down");
    app.backend.simulateMouse(mouse(cells[1], 0));
    app.render();
    return app.backend.getBgAt(new Point(cells[1], 0));
}

describe("ExtensionStatusBarAdapter — hover of an extension item on the error background", () => {
    it("[api:StatusBarItem.backgroundColor] an item without a command keeps the error background under the mouse", () => {
        expect(hoveredBackground([errorItem])).toBe(vars["statusBarItem.errorBackground"]);
    });

    it("[api:StatusBarItem.backgroundColor] an item whose command was removed keeps the error background under the mouse", () => {
        expect(hoveredBackground([{ ...errorItem, command: "demo.run" }, errorItem])).toBe(
            vars["statusBarItem.errorBackground"],
        );
    });
});
