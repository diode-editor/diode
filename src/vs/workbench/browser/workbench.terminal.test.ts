import type { TUIElement } from "@tuidom/core/dom/tuiElement";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { FakeTerminalSurface } from "../../../TestUtils/FakeTerminalSurface.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../TestUtils/TempWorkspace.ts";
import { createTestConfigurationService } from "../../../TestUtils/testConfigurationService.ts";
import { ContextKeyService, ContextKeyServiceDIToken } from "../../platform/contextkey/common/contextKeyService.ts";
import {
    TERMINAL_VIEW_ID,
    TerminalService,
    TerminalServiceDIToken,
} from "../contrib/terminal/browser/terminalService.ts";

import type { PanelContainerElement } from "./parts/panel/panelContainerElement.ts";

const TOGGLE_TERMINAL = "workbench.action.terminal.toggleTerminal";
const NEW_TERMINAL = "workbench.action.terminal.new";

describe("Workbench — integrated terminal", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;
    let contextKeys: ContextKeyService;
    let terminal: TerminalService;

    beforeEach(() => {
        ws = createTempWorkspace({ prefix: "diode-shell-" });
        h = createAppTestHarness({ workspaceFolder: ws.dir });
        contextKeys = h.container.get(ContextKeyServiceDIToken);
        terminal = h.container.get(TerminalServiceDIToken);
    });

    afterEach(() => {
        h.dispose();
        ws.dispose();
    });

    function panel(): PanelContainerElement {
        return h.workbench.workbenchLayout.getBottomPanel() as PanelContainerElement;
    }

    it("Toggle Terminal shows the panel with TERMINAL active and spawns/focuses a terminal", () => {
        h.commands.execute(TOGGLE_TERMINAL);

        expect(h.workbench.workbenchLayout.getBottomPanelVisible()).toBe(true);
        expect(panel().getActiveViewId()).toBe(TERMINAL_VIEW_ID);
        expect(terminal.hasOpenTerminals).toBe(true);

        h.testApp.render();
        const screen = h.testApp.backend.screenToString();
        expect(screen).toContain("TERMINAL");

        expect(contextKeys.get("terminalFocus")).toBe(true);
        expect(contextKeys.get("terminalIsOpen")).toBe(true);
    });

    it("Toggle Terminal again hides the panel", () => {
        h.commands.execute(TOGGLE_TERMINAL);
        h.commands.execute(TOGGLE_TERMINAL);

        expect(h.workbench.workbenchLayout.getBottomPanelVisible()).toBe(false);
        h.testApp.render();
        expect(h.testApp.backend.screenToString()).not.toContain("TERMINAL");
        // The shell keeps running while the panel is only hidden.
        expect(contextKeys.get("terminalIsOpen")).toBe(true);
    });

    it("terminalIsOpen tracks whether a terminal is open", () => {
        expect(terminal.hasOpenTerminals).toBe(false);
        h.commands.execute(TOGGLE_TERMINAL);
        expect(contextKeys.get("terminalIsOpen")).toBe(true);
    });

    it("Create New Terminal opens a second instance", () => {
        h.commands.execute(TOGGLE_TERMINAL);
        const activeWidget = (): TUIElement => {
            const widgets = panel().querySelectorAll("TerminalWidgetElement");
            expect(widgets).toHaveLength(1);
            return widgets[0];
        };
        const firstWidget = activeWidget();

        h.commands.execute(NEW_TERMINAL);
        expect(panel().getActiveViewId()).toBe(TERMINAL_VIEW_ID);
        expect(terminal.hasOpenTerminals).toBe(true);
        // Compare via a boolean expression, not `toBe`: a failed `toBe` on a TUI tree
        // node prints the whole graph and makes the worker run out of memory.
        expect(activeWidget() === firstWidget).toBe(false);
    });

    it("the last shell exiting hides the panel (terminal.integrated.hideOnLastClosed)", () => {
        h.commands.execute(TOGGLE_TERMINAL);
        const session = terminal.getActiveInstance()?.session as FakeTerminalSurface;

        session.emitExit(0);

        expect(terminal.hasOpenTerminals).toBe(false);
        expect(h.workbench.workbenchLayout.getBottomPanelVisible()).toBe(false);
        h.commands.execute(TOGGLE_TERMINAL);
        expect(h.workbench.workbenchLayout.getBottomPanelVisible()).toBe(true);
        expect(terminal.hasOpenTerminals).toBe(true);
    });

    it("Toggle Terminal after the shell exited spawns a new one instead of hiding the panel (hideOnLastClosed off)", () => {
        h.dispose();
        h = createAppTestHarness({
            workspaceFolder: ws.dir,
            configurationService: createTestConfigurationService({ "terminal.integrated.hideOnLastClosed": false }),
        });
        terminal = h.container.get(TerminalServiceDIToken);
        h.commands.execute(TOGGLE_TERMINAL);
        const session = terminal.getActiveInstance()?.session as FakeTerminalSurface;

        session.emitExit(0); // `exit` in the shell: the tab stays with a placeholder
        expect(terminal.hasOpenTerminals).toBe(false);
        expect(h.workbench.workbenchLayout.getBottomPanelVisible()).toBe(true);

        h.commands.execute(TOGGLE_TERMINAL);

        expect(h.workbench.workbenchLayout.getBottomPanelVisible()).toBe(true);
        expect(panel().getActiveViewId()).toBe(TERMINAL_VIEW_ID);
        expect(terminal.hasOpenTerminals).toBe(true);
    });

    it("activating the TERMINAL tab lazily spawns a shell", () => {
        expect(terminal.hasOpenTerminals).toBe(false);

        // Tab click: setActiveView, then onActivateView, which triggers the lazy TerminalService spawn.
        panel().setActiveView(TERMINAL_VIEW_ID);
        panel().onActivateView?.(TERMINAL_VIEW_ID);

        expect(terminal.hasOpenTerminals).toBe(true);
        // Only the "+" and Kill buttons sit next to it in the tab row.
        expect(panel().querySelectorAll("TerminalWidgetElement")).toHaveLength(1);
    });
});
