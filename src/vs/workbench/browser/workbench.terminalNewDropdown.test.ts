import { Size } from "@tuidom/core/common/geometryPromitives";
import type { PopupMenuElement } from "@tuidom/elements/menu/popupMenuElement";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { simulateClick } from "../../../TestUtils/simulateClick.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../TestUtils/TempWorkspace.ts";
import { ProductIconServiceDIToken } from "../../platform/theme/common/productIconService.ts";
import {
    type TerminalProfileService,
    TerminalProfileServiceDIToken,
} from "../contrib/terminal/browser/terminalProfileService.ts";
import { type TerminalService, TerminalServiceDIToken } from "../contrib/terminal/browser/terminalService.ts";

const ARROW = "▾";
const DEMO = { extensionIdentifier: "test.demo", id: "demo.profile", title: "Demo REPL" };

describe("Workbench — the arrow at the + of the TERMINAL title", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;
    let terminal: TerminalService;
    let profiles: TerminalProfileService;

    function boot(): void {
        ws = createTempWorkspace({ prefix: "diode-terminal-dropdown-", files: { "alpha.txt": "Alpha" } });
        h = createAppTestHarness({
            workspaceFolder: ws.dir,
            openFile: ws.path("alpha.txt"),
            size: new Size(100, 40),
        });
        terminal = h.container.get(TerminalServiceDIToken);
        profiles = h.container.get(TerminalProfileServiceDIToken);
        h.commands.execute("workbench.action.terminal.new");
    }

    afterEach(() => {
        h.dispose();
        ws.dispose();
    });

    const lines = (): string[] => {
        h.testApp.render();
        return h.testApp.backend.screenToString().split("\n");
    };

    function click(text: string): void {
        const frame = lines();
        const y = frame.findIndex((line) => line.includes(text));
        expect(y).toBeGreaterThan(-1);
        simulateClick(h.testApp, frame[y].indexOf(text), y);
    }

    /** The rows of the opened popup, top to bottom; a separator is `-`. */
    function menu(): (string | undefined)[] {
        click(ARROW);
        const popup = h.testApp.querySelector("PopupMenuElement") as PopupMenuElement;
        return popup.entries.map((entry) => (entry.type === "separator" ? "-" : entry.label));
    }

    it("[api:window.registerTerminalProfileProvider] lists New Terminal, the profiles, the settings and the tasks", () => {
        boot();
        profiles.setContributedProfiles([DEMO]);
        expect(menu()).toStrictEqual([
            "New Terminal",
            "-",
            "bash (Default)",
            "Demo REPL",
            "-",
            "Configure Terminal Settings",
            "-",
            "Run Task...",
            "Configure Tasks...",
        ]);
        const frame = lines();
        const top = frame.findIndex((line) => line.includes("│ New Terminal "));
        expect(frame[top + 2]).toContain("│ bash (Default) ");
        expect(frame[top + 3]).toContain("│ Demo REPL ");
    });

    it("only the + has an arrow, not Kill Terminal next to it", async () => {
        boot();
        const trash = h.container.get(ProductIconServiceDIToken).codicon("trash");
        // The button comes with the context keys, after the terminal has opened.
        await vi.waitFor(() => {
            expect(lines().join("")).toContain(trash);
        });
        expect(lines().join("").split(ARROW)).toHaveLength(2);
    });

    it("the + itself still makes a terminal, and so does New Terminal of the menu", () => {
        boot();
        const title = lines().find((line) => line.includes(ARROW))!;
        // The glyph of the plus sits two cells left of the arrow glued to it.
        click(title.slice(title.indexOf(ARROW) - 2, title.indexOf(ARROW) + 1));
        expect(terminal.getInstances()).toHaveLength(2);
        click(ARROW);
        click("New Terminal");
        expect(terminal.getInstances()).toHaveLength(3);
    });

    it("follows the contributed profiles from one opening to the next, in the order of their extensions", () => {
        boot();
        expect(menu().slice(2, 4)).toStrictEqual(["bash (Default)", "-"]);
        h.testApp.sendKey("Escape");
        profiles.setContributedProfiles([DEMO, { extensionIdentifier: "test.b", id: "b", title: "A Shell" }]);
        expect(menu().slice(2, 6)).toStrictEqual(["bash (Default)", "Demo REPL", "A Shell", "-"]);
        h.testApp.sendKey("Escape");
        profiles.setContributedProfiles([]);
        expect(menu().slice(2, 4)).toStrictEqual(["bash (Default)", "-"]);
    });

    it("the profiles of AI agents come first, in a group of their own, as upstream", () => {
        boot();
        profiles.setContributedProfiles([
            DEMO,
            { extensionIdentifier: "Anthropic.claude-code", id: "a", title: "Agent" },
            { extensionIdentifier: "GitHub.copilot-chat", id: "b", title: "Chat" },
            { extensionIdentifier: "test.c", id: "c", title: "My Claude" },
            { extensionIdentifier: "test.d", id: "d", title: "copilot CLI" },
        ]);
        expect(menu().slice(1, 10)).toStrictEqual([
            "-",
            "Agent",
            "Chat",
            "My Claude",
            "copilot CLI",
            "-",
            "bash (Default)",
            "Demo REPL",
            "-",
        ]);
    });

    it("the default shell opens a terminal", () => {
        boot();
        click(ARROW);
        click("bash (Default)");
        expect(lines().join("\n")).not.toContain("Could not find terminal profile");
        expect(terminal.getInstances()).toHaveLength(2);
    });

    it("[api:TerminalProfile] a profile starts its extension and asks its provider", async () => {
        boot();
        profiles.setContributedProfiles([DEMO]);
        const log: string[] = [];
        profiles.setActivator((event) => {
            log.push(event);
            return Promise.resolve();
        });
        profiles.registerProvider(DEMO.id, (target) => {
            log.push(target);
            return Promise.resolve();
        });
        click(ARROW);
        click("Demo REPL");
        await vi.waitFor(() => {
            expect(log).toStrictEqual(["onTerminalProfile:demo.profile", "panel"]);
        });
    });

    it("Configure Terminal Settings opens settings.json", async () => {
        boot();
        click(ARROW);
        click("Configure Terminal Settings");
        await vi.waitFor(() => {
            expect(lines()[2]).toContain("settings.json");
        });
    });
});
