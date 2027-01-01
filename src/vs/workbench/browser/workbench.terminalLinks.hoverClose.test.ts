import { afterEach, describe, expect, it, vi } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../TestUtils/TempWorkspace.ts";
import { emulatorWith, type ITerminalWidgetDriver, terminalWidgetDriver } from "../../../TestUtils/terminalLinks.ts";
import { createTestConfigurationService } from "../../../TestUtils/testConfigurationService.ts";
import { TerminalServiceDIToken } from "../contrib/terminal/browser/terminalService.ts";

const FILE_TIP = "Open file in editor (ctrl + click)";

/** The mouse rests on the link the whole time: the terminal goes away from under it. */
describe("Workbench — the hover popup of a terminal link goes away with its terminal", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;
    let t: ITerminalWidgetDriver;

    afterEach(() => {
        h.dispose();
        ws.dispose();
    });

    async function bootWithPopup(where: "panel" | "editor"): Promise<void> {
        ws = createTempWorkspace({
            prefix: "diode-terminal-link-close-",
            files: { "src/a.ts": "1\n", "b.txt": "b\n" },
        });
        h = createAppTestHarness({
            workspaceFolder: ws.dir,
            ...(where === "editor" ? { openFile: ws.path("b.txt") } : {}),
            configurationService: createTestConfigurationService({ "workbench.hover.delay": 30 }),
        });
        t = terminalWidgetDriver(h);
        const session = await emulatorWith("\r\n\r\n\r\nsrc/a.ts\r\n");
        h.container.get(TerminalServiceDIToken).createInstance({ session, cwd: ws.dir });
        h.commands.execute("workbench.action.terminal.toggleTerminal");
        if (where === "editor") h.commands.execute("workbench.action.terminal.moveToEditor");
        t.mouse(t.widget(), 2, 3, "move");
        await vi.waitFor(() => {
            expect(screen()).toContain(FILE_TIP);
        });
    }

    function screen(): string {
        h.testApp.render();
        return h.testApp.backend.screenToString();
    }

    async function expectPopupGone(): Promise<void> {
        await vi.waitFor(() => {
            expect(screen()).not.toContain(FILE_TIP);
        });
    }

    it("another terminal takes its place in the panel", async () => {
        await bootWithPopup("panel");
        const other = await emulatorWith("\r\n\r\n\r\n\r\n\r\nother\r\n");
        const service = h.container.get(TerminalServiceDIToken);
        service.setActiveInstance(service.createInstance({ session: other, cwd: ws.dir }).id);
        expect(screen()).toContain("other");
        await expectPopupGone();
    });

    it("the terminal's tab is closed", async () => {
        await bootWithPopup("editor");
        h.commands.execute("workbench.action.terminal.killEditor");
        await vi.waitFor(() => {
            expect(h.testApp.querySelectorAll("TerminalWidgetElement")).toHaveLength(0);
        });
        await expectPopupGone();
    });

    it("another editor tab is shown over the terminal's tab", async () => {
        await bootWithPopup("editor");
        h.commands.execute("workbench.action.previousEditor");
        await vi.waitFor(() => {
            expect(screen()).not.toContain("src/a.ts");
        });
        await expectPopupGone();
    });
});
