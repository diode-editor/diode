import { Size } from "@tuidom/core/common/geometryPromitives";
import type { PopupMenuElement } from "@tuidom/elements/menu/popupMenuElement";
import { TerminalViewElement } from "@tuidom/elements/terminal/terminalViewElement";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { simulateClick } from "../../../TestUtils/simulateClick.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../TestUtils/TempWorkspace.ts";
import { createTestConfigurationService } from "../../../TestUtils/testConfigurationService.ts";
import { IConfigurationServiceDIToken } from "../../platform/configuration/common/iConfigurationServiceDIToken.ts";
import {
    type TerminalPanelComponent,
    TerminalPanelComponentDIToken,
} from "../contrib/terminal/browser/terminalPanelComponent.ts";
import { TerminalProfileServiceDIToken } from "../contrib/terminal/browser/terminalProfileService.ts";
import { type TerminalService, TerminalServiceDIToken } from "../contrib/terminal/browser/terminalService.ts";

describe("Workbench — the menu of the terminal tab list's empty area", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;
    let terminal: TerminalService;
    let component: TerminalPanelComponent;

    function boot(terminals = 2, settings: Readonly<Record<string, unknown>> = {}): void {
        ws = createTempWorkspace({ prefix: "diode-terminal-empty-area-" });
        h = createAppTestHarness({
            workspaceFolder: ws.dir,
            configurationService: createTestConfigurationService(settings),
            size: new Size(100, 40),
        });
        terminal = h.container.get(TerminalServiceDIToken);
        component = h.container.get(TerminalPanelComponentDIToken);
        for (let i = 0; i < terminals; i++) h.commands.execute("workbench.action.terminal.new");
        h.testApp.render();
    }

    afterEach(() => {
        h.dispose();
        ws.dispose();
    });

    const lines = (): string[] => {
        h.testApp.render();
        return h.testApp.backend.screenToString().split("\n");
    };
    const popup = (): PopupMenuElement | null => {
        h.testApp.render();
        return h.testApp.querySelector("PopupMenuElement") as PopupMenuElement | null;
    };

    /** A right click on line `y` of the list; the rows are one line each. */
    function rightClick(y: number): void {
        const { x, y: top } = component.tabs.list.globalPosition;
        simulateClick(h.testApp, x + 3, top + y, "right");
    }

    function pick(label: string): void {
        const frame = lines();
        const y = frame.findIndex((line) => line.includes(`│ ${label} `));
        expect(y).toBeGreaterThan(-1);
        simulateClick(h.testApp, frame[y].indexOf(label), y);
    }

    it("a right click right below the last tab shows it, at the pointer", () => {
        boot();
        const { y } = component.tabs.list.globalPosition;
        rightClick(2);
        expect(popup()?.entries.map((entry) => (entry.type === "separator" ? "-" : entry.label))).toStrictEqual([
            "New Terminal",
            "New Terminal With Profile...",
            "-",
            "Hide Tabs",
        ]);
        const frame = lines();
        const first = frame.findIndex((line) => line.includes("│ New Terminal "));
        // The popup starts on the line under the pointer, with its border.
        expect(first).toBe(y + 2 + 2);
        expect(frame[first + 1]).toContain("│ New Terminal With Profile... ");
        expect(frame[first + 3]).toContain("│ Hide Tabs ");
    });

    it("a tab still has its own menu", () => {
        boot();
        rightClick(1);
        const frame = lines().join("\n");
        expect(frame).toContain("Kill Terminal");
        expect(frame).not.toContain("Hide Tabs");
    });

    it("New Terminal makes one, active and focused", () => {
        boot(1, { "terminal.integrated.tabs.hideCondition": "never" });
        rightClick(1);
        pick("New Terminal");
        expect(terminal.getInstances()).toHaveLength(2);
        expect(terminal.getActiveInstance()).toBe(terminal.getInstances()[1]);
        expect(popup()).toBeNull();
        expect(h.testApp.focusedElement).toBeInstanceOf(TerminalViewElement);
    });

    it("New Terminal With Profile... opens the picker of the shell and the extensions' profiles", async () => {
        boot();
        h.container
            .get(TerminalProfileServiceDIToken)
            .setContributedProfiles([{ extensionIdentifier: "test.demo", id: "demo", title: "Demo REPL" }]);
        rightClick(2);
        pick("New Terminal With Profile...");
        const frame = lines().join("\n");
        expect(frame).toContain("Select the terminal profile to create");
        expect(frame).toContain("Demo REPL");
        // The first row is the default shell.
        h.testApp.sendKey("Enter");
        await vi.waitFor(() => {
            expect(terminal.getInstances()).toHaveLength(3);
        });
    });

    it("Hide Tabs turns the list off for the dropdown in the title", async () => {
        boot();
        rightClick(2);
        pick("Hide Tabs");
        await vi.waitFor(() => {
            expect(component.tabsVisible).toBe(false);
        });
        expect(h.container.get(IConfigurationServiceDIToken).get("terminal.integrated.tabs.enabled")).toBe(false);
        expect(lines().find((line) => line.includes("TERMINAL"))).toContain("2: bash");
    });

    it("the keyboard walks it, Escape and a click elsewhere close it without a new terminal", () => {
        boot();
        rightClick(2);
        h.testApp.render();
        h.testApp.sendKey("Escape");
        expect(popup()).toBeNull();

        rightClick(2);
        expect(popup()).not.toBeNull();
        simulateClick(h.testApp, 5, 5);
        expect(popup()).toBeNull();
        expect(terminal.getInstances()).toHaveLength(2);

        rightClick(2);
        h.testApp.render();
        h.testApp.sendKey("ArrowDown");
        h.testApp.sendKey("ArrowUp");
        h.testApp.sendKey("Enter");
        expect(terminal.getInstances()).toHaveLength(3);
    });
});
