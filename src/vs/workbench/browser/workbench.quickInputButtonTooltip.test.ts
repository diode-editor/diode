import { expect, it, onTestFinished } from "vitest";

import { createAppTestHarness } from "../../../TestUtils/AppTestHarness.ts";
import { simulateMouse } from "../../../TestUtils/simulateClick.ts";
import { createTestConfigurationService } from "../../../TestUtils/testConfigurationService.ts";

import { QuickInputServiceDIToken } from "./parts/quickinput/quickInputService.ts";

it("the workbench's picker shows the tooltips of its buttons", async () => {
    const h = createAppTestHarness({
        configurationService: createTestConfigurationService({ "workbench.hover.delay": 0 }),
    });
    onTestFinished(() => {
        h.dispose();
    });
    await h.workbench.activate();
    const screen = (): string[] => {
        h.testApp.render();
        return h.testApp.backend.screenToString().split("\n");
    };
    void h.container.get(QuickInputServiceDIToken).quickPick({
        title: "Files",
        items: [{ label: "a.ts", buttons: [{ id: 0, label: "x", tooltip: "Remove from list" }] }],
    });
    const y = screen().findIndex((line) => line.includes("a.ts"));
    simulateMouse(h.testApp, "move", screen()[y].indexOf(" x ") + 1, y);
    expect(screen().join("\n")).toContain("Remove from list");
});
