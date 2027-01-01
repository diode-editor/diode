import * as fs from "node:fs";
import * as path from "node:path";

import { Size } from "@tuidom/core/common/geometryPromitives";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { simulateClick } from "../../../TestUtils/simulateClick.ts";
import { TestApp } from "../../../TestUtils/TestApp.ts";
import { flushMicrotasks } from "../../../TestUtils/timing.ts";
import { createTestContainer } from "../../diode/modules/testProfile.ts";
import { CommandRegistryDIToken } from "../../platform/commands/common/commandRegistry.ts";
import { IEnvironmentServiceDIToken } from "../../platform/environment/common/environment.ts";
import { ILogServiceDIToken } from "../../platform/log/common/iLogServiceDIToken.ts";
import { LogLevel } from "../../platform/log/common/logLevel.ts";
import { LogService } from "../../platform/log/common/logService.ts";
import { ProductIconServiceDIToken } from "../../platform/theme/common/productIconService.ts";
import type { QuickPickItem } from "../common/quickPickItem.ts";

import { QuickInputComponentDIToken } from "./parts/quickinput/quickInputComponent.ts";
import { WorkbenchComponentDIToken } from "./workbenchComponent.ts";

function createApp(logService = new LogService()) {
    const { container, bindApp } = createTestContainer();
    container.bind(ILogServiceDIToken, () => logService);
    const workbench = container.get(WorkbenchComponentDIToken);
    workbench.mount();
    const testApp = TestApp.create(workbench.view, new Size(100, 30));
    bindApp(testApp.app);
    const check = container.get(ProductIconServiceDIToken).codicon("check");
    const checkAll = container.get(ProductIconServiceDIToken).codicon("check-all");
    const { argvResource } = container.get(IEnvironmentServiceDIToken);
    return {
        checkAll,
        argvResource,
        testApp,
        commands: container.get(CommandRegistryDIToken),
        logService,
        check,
        quickInput: container.get(QuickInputComponentDIToken),
    };
}

/** The picker rows from Trace down to Off, as the screen shows them. */
function pickerRows(screen: string): string[] {
    const lines = screen.split("\n");
    const first = lines.findIndex((line) => /\bTrace\b/.test(line));
    // From the picker's left border: the sidebar underneath (its frame, the welcome view) is not the picker's.
    const left = lines[first].lastIndexOf("│", lines[first].search(/\bTrace\b/));
    return lines
        .slice(first, first + 6)
        .map((line) => line.slice(left).replace(/[│|]/g, "").replace(/\s+/g, " ").trim());
}

describe("Developer: Set Log Level...", () => {
    it("is in the command palette under upstream's id and title", () => {
        const { commands } = createApp();
        expect(commands.listCommands().find((c) => c.id === "workbench.action.setLogLevel")?.title).toBe(
            "Developer: Set Log Level...",
        );
    });

    it("shows the All section with Trace…Off; the current level is checked, Info is the default", () => {
        const { commands, testApp, check, checkAll } = createApp();
        void commands.execute("workbench.action.setLogLevel");
        testApp.render();
        const screen = testApp.backend.screenToString();
        expect(screen).toContain("Set Log Level");
        expect(pickerRows(screen)).toEqual([
            `Trace All ${checkAll}`,
            "Debug",
            `${check} Info Default`,
            "Warning",
            "Error",
            "Off",
        ]);
    });

    it("`--log debug` checks Debug", () => {
        const logService = new LogService();
        logService.setLevel("*", LogLevel.Debug);
        const { commands, testApp, check } = createApp(logService);
        void commands.execute("workbench.action.setLogLevel");
        testApp.render();
        const rows = pickerRows(testApp.backend.screenToString());
        expect(rows[1]).toBe(`${check} Debug`);
        expect(rows[2]).toBe("Info Default");
    });

    it("the pick sets every channel's level, as `--log <level>`, and the window level extensions see", async () => {
        const { commands, testApp, logService } = createApp();
        const changes: LogLevel[] = [];
        logService.onDidChangeWindowLevel((level) => changes.push(level));
        void commands.execute("workbench.action.setLogLevel");
        // Trace → Debug → Info → Warning.
        testApp.sendKey("ArrowDown");
        testApp.sendKey("ArrowDown");
        testApp.sendKey("ArrowDown");
        testApp.sendKey("Enter");
        await flushMicrotasks();
        expect(logService.getWindowLevel()).toBe(LogLevel.Warn);
        expect(logService.getLevel("extensions.host")).toBe(LogLevel.Warn);
        expect(changes).toEqual([LogLevel.Warn]);
        testApp.render();
        expect(testApp.backend.screenToString()).not.toContain("Set Log Level");
    });

    it("the first row picks Trace; Escape changes nothing", async () => {
        const { commands, testApp, logService } = createApp();
        const cancelled = commands.execute("workbench.action.setLogLevel");
        testApp.sendKey("Escape");
        // A cancelled pick finishes the command quietly, not with an error in the Commands log.
        await expect(cancelled).resolves.toBeUndefined();
        expect(logService.getWindowLevel()).toBe(LogLevel.Info);
        expect(logService.getLevel("any")).toBe(LogLevel.Trace);

        void commands.execute("workbench.action.setLogLevel");
        testApp.sendKey("Enter");
        await flushMicrotasks();
        expect(logService.getWindowLevel()).toBe(LogLevel.Trace);
    });
});

describe("Developer: Set Log Level... — channels", () => {
    const DEMO = "extensions.test.demo.demo.log";

    /** Extension channels registered out of order; the window's own channels are the workbench's. */
    function createAppWithChannels() {
        const logService = new LogService();
        for (const [id, label, extensionId] of [
            ["extensions.test.zeta.log", "Zeta", "test.zeta"],
            [DEMO, "Demo", "test.demo"],
        ]) {
            logService.createLogger(id, { label, extensionId });
        }
        const app = createApp(logService);
        const items = (): readonly QuickPickItem[] => app.quickInput.view.items;
        const open = (): void => {
            void app.commands.execute("workbench.action.setLogLevel");
        };
        const pick = async (label: string): Promise<void> => {
            app.quickInput.view.setActiveIndex(items().findIndex((item) => item.label === label));
            app.testApp.sendKey("Enter");
            await flushMicrotasks();
            app.testApp.render();
        };
        return { ...app, items, open, pick };
    }

    it("lists the extensions' channels, then diode's own, each by label under its separator", () => {
        const { items, open, logService } = createAppWithChannels();
        logService.createLogger("aaa", { label: "Aaa" });
        logService.createLogger("nameless");
        open();
        expect(
            items()
                .slice(0, 8)
                .map((i) => [i.label, i.separatorLabel]),
        ).toMatchObject([
            ["Trace", "All"],
            ["Debug", undefined],
            [expect.stringContaining("Info"), undefined],
            ["Warning", undefined],
            ["Error", undefined],
            ["Off", undefined],
            ["Demo", "Extension Logs"],
            ["Zeta", undefined],
        ]);
        const logs = items().slice(8);
        expect(logs[0]).toMatchObject({ label: "Aaa", separatorLabel: "Logs" });
        expect(logs.slice(1).every((i) => i.separatorLabel === undefined)).toBe(true);
        const labels = logs.map((i) => i.label);
        expect(labels.length).toBeGreaterThan(2);
        expect(labels).toEqual([...labels].sort((a, b) => a.localeCompare(b)));
        expect(labels).not.toContain("nameless");
        expect(labels).not.toContain("Demo");
    });

    it("without extension channels there is no Extension Logs section", () => {
        const { commands, quickInput } = createApp();
        void commands.execute("workbench.action.setLogLevel");
        const separators = quickInput.view.items.flatMap((i) => i.separatorLabel ?? []);
        expect(separators).toEqual(["All", "Logs"]);
    });

    it("a channel opens a second list on its level; the pick changes only that channel, and the first list says so", async () => {
        const { testApp, check, quickInput, items, open, pick, logService } = createAppWithChannels();
        open();
        await pick("Demo");
        expect(quickInput.view.placeholder).toBe(" Demo: Select log level");
        expect(testApp.backend.screenToString()).toContain("Demo: Select log level");
        expect(items().map((i) => [i.label, i.description])).toEqual([
            ["Trace", undefined],
            ["Debug", undefined],
            [`${check} Info`, "Default"],
            ["Warning", undefined],
            ["Error", undefined],
            ["Off", undefined],
        ]);
        expect(quickInput.view.selectedIndex).toBe(2);

        await pick("Trace");
        expect(logService.getLevel(DEMO)).toBe(LogLevel.Trace);
        expect(logService.getLevel("extensions.test.zeta.log")).toBe(LogLevel.Info);
        expect(logService.getWindowLevel()).toBe(LogLevel.Info);

        open();
        testApp.render();
        expect(items().find((i) => i.label === "Demo")?.description).toBe("Trace");
        expect(items().find((i) => i.label === "Zeta")?.description).toBeUndefined();
        expect(testApp.backend.screenToString()).toMatch(/Demo\s+Trace/);
    });

    it("Escape in the second list changes nothing; All afterwards leaves the channel's level", async () => {
        const { testApp, commands, open, pick, logService } = createAppWithChannels();
        const cancelled = commands.execute("workbench.action.setLogLevel");
        await pick("Demo");
        testApp.sendKey("Escape");
        await expect(cancelled).resolves.toBeUndefined();
        expect(logService.getChannelLevels()).toEqual([]);

        open();
        await pick("Demo");
        await pick("Off");
        open();
        await pick("Debug");
        expect(logService.getLevel(DEMO)).toBe(LogLevel.Off);
        expect(logService.getLevel("extensions.test.zeta.log")).toBe(LogLevel.Debug);
    });
});

describe("Developer: Set Log Level... — Set as Default Log Level", () => {
    const DEMO = "extensions.test.demo.Demo.log";

    function setup() {
        const logService = new LogService();
        logService.createLogger(DEMO, { label: "Demo", extensionId: "Test.Demo" });
        const app = createApp(logService);
        onTestFinished(() => {
            fs.rmSync(path.dirname(app.argvResource), { recursive: true, force: true });
        });
        const items = (): readonly QuickPickItem[] => app.quickInput.view.items;
        const activate = (label: string): void => {
            app.quickInput.view.setActiveIndex(items().findIndex((item) => item.label.endsWith(label)));
            app.testApp.render();
        };
        const open = (): Promise<unknown> => {
            const done = Promise.resolve(app.commands.execute("workbench.action.setLogLevel"));
            app.testApp.render();
            return done;
        };
        const openChannel = async (label: string): Promise<void> => {
            void open();
            activate(label);
            app.testApp.sendKey("Enter");
            await flushMicrotasks();
            app.testApp.render();
        };
        /** Clicks the button at the right of the level's row, where the screen shows it. */
        const clickDefault = (label: string): void => {
            activate(label);
            const lines = app.testApp.backend.screenToString().split("\n");
            const y = lines.findIndex((line) => line.includes(app.checkAll));
            expect(lines[y]).toContain(label);
            simulateClick(app.testApp, lines[y].indexOf(app.checkAll), y);
        };
        const saved = (): unknown => JSON.parse(fs.readFileSync(app.argvResource, "utf-8"));
        const withButton = (): string[] => items().flatMap((i) => (i.buttons === undefined ? [] : [i.label]));
        return { ...app, items, activate, open, openChannel, clickDefault, saved, withButton };
    }

    it("the button is on every level but the default one; the click saves the level, applies it and closes the list", async () => {
        const { open, clickDefault, withButton, items, saved, logService, quickInput, testApp, check, checkAll } =
            setup();
        const done = open();
        expect(withButton()).toEqual(["Trace", "Debug", "Warning", "Error", "Off"]);
        expect(items()[1].buttons).toEqual([{ id: 0, label: checkAll, tooltip: "Set as Default Log Level" }]);
        clickDefault("Debug");
        await done;
        expect(quickInput.isOpen()).toBe(false);
        expect(saved()).toEqual({ "log-level": ["debug"] });
        expect(logService.getWindowLevel()).toBe(LogLevel.Debug);

        void open();
        expect(pickerRows(testApp.backend.screenToString()).slice(1, 3)).toEqual([`${check} Debug Default`, "Info"]);
        expect(withButton()).toEqual(["Trace", "Info", "Warning", "Error", "Off"]);
    });

    it("in an extension's channel it is the extension's default; the other levels stay", async () => {
        const { openChannel, clickDefault, saved, logService, testApp, check } = setup();
        await openChannel("Demo");
        clickDefault("Trace");
        await vi.waitFor(() => {
            expect(logService.getLevel(DEMO)).toBe(LogLevel.Trace);
        });
        expect(saved()).toEqual({ "log-level": ["test.demo=trace"] });
        expect(logService.getWindowLevel()).toBe(LogLevel.Info);

        await openChannel("Demo");
        const rows = pickerRows(testApp.backend.screenToString());
        expect([rows[0], rows[2]]).toEqual([`${check} Trace Default`, "Info"]);
    });

    it("diode's own channels have no button", async () => {
        const { openChannel, withButton, items, logService } = setup();
        logService.createLogger("aaa", { label: "Aaa" });
        await openChannel("Aaa");
        expect(items()).toHaveLength(6);
        expect(withButton()).toEqual([]);
    });
});
