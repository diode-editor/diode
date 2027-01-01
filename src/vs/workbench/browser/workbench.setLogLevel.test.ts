import { Size } from "@tuidom/core/common/geometryPromitives";
import { describe, expect, it } from "vitest";

import { TestApp } from "../../../TestUtils/TestApp.ts";
import { flushMicrotasks } from "../../../TestUtils/timing.ts";
import { createTestContainer } from "../../diode/modules/testProfile.ts";
import { CommandRegistryDIToken } from "../../platform/commands/common/commandRegistry.ts";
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
    return {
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
        const { commands, testApp, check } = createApp();
        void commands.execute("workbench.action.setLogLevel");
        testApp.render();
        const screen = testApp.backend.screenToString();
        expect(screen).toContain("Set Log Level");
        expect(pickerRows(screen)).toEqual(["Trace All", "Debug", `${check} Info Default`, "Warning", "Error", "Off"]);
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
        for (const [id, label] of [
            ["extensions.test.zeta.log", "Zeta"],
            [DEMO, "Demo"],
        ]) {
            logService.createLogger(id, { label, isExtension: true });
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
