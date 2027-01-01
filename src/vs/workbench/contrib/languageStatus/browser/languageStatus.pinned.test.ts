import * as path from "node:path";

import { Size } from "@tuidom/core/common/geometryPromitives";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../../../TestUtils/AppTestHarness.ts";
import { simulateClick, simulateMouse } from "../../../../../TestUtils/simulateClick.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../../../TestUtils/TempWorkspace.ts";
import { flushMicrotasks } from "../../../../../TestUtils/timing.ts";
import { IConfigurationServiceDIToken } from "../../../../platform/configuration/common/iConfigurationServiceDIToken.ts";
import { StateService } from "../../../../platform/state/node/stateService.ts";
import { NERD_FONT_SETTING, ProductIconServiceDIToken } from "../../../../platform/theme/common/productIconService.ts";
import { ExtensionLanguageStatusAdapter } from "../../../api/browser/extensionLanguageStatusAdapter.ts";
import { QuickInputServiceDIToken } from "../../../browser/parts/quickinput/quickInputService.ts";
import { EditorServiceDIToken } from "../../../services/editor/common/editorService.ts";
import { LanguageStatusServiceDIToken } from "../../../services/languageStatus/common/languageStatusService.ts";
import type { IStatusBarEntry } from "../../../services/statusbar/common/statusBarService.ts";
import { StatusBarService, StatusBarServiceDIToken } from "../../../services/statusbar/common/statusBarService.ts";

import { wireItem } from "./languageStatus.testUtils.ts";
import {
    LANGUAGE_STATUS_DEDICATED_STATE,
    LANGUAGE_STATUS_ID,
    LANGUAGE_STATUS_NAME,
    LanguageStatusContribution,
} from "./languageStatus.ts";

// `diode.icons.nerdFont: off`, so that the frame reads as plain text.
const GLYPH = { bracket: "{", bracketDot: "⁅", loading: "◌", pin: "○", pinned: "●" };

describe("LanguageStatusContribution — pinned items", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;
    let state: StateService;
    let sink: ExtensionLanguageStatusAdapter;
    let runs: unknown[][];

    async function start(): Promise<void> {
        state = new StateService({
            globalStateFile: path.join(ws.dir, "user", "globalState.json"),
            workspaceStorageDir: path.join(ws.dir, "user", "workspaceStorage"),
        });
        h = createAppTestHarness({
            workspaceFolder: ws.dir,
            openFile: `${ws.dir}/notes.txt`,
            focusEditor: true,
            size: new Size(120, 24),
            stateService: state,
        });
        await h.workbench.activate();
        await h.container.get(IConfigurationServiceDIToken).updateValue(NERD_FONT_SETTING, "off");
        sink = new ExtensionLanguageStatusAdapter(h.container.get(LanguageStatusServiceDIToken));
        runs = [];
        h.commands.register("test.ext.run", (...args: unknown[]) => {
            runs.push(args);
        });
    }

    function stop(): void {
        state.flushSync();
        h.dispose();
        state.dispose();
    }

    beforeEach(async () => {
        ws = createTempWorkspace({ prefix: "diode-langstatus-pin-", files: { "notes.txt": "hello\n" } });
        await start();
    });

    afterEach(() => {
        stop();
        ws.dispose();
    });

    function lines(): string[] {
        h.testApp.render();
        return h.testApp.backend.screenToString().split("\n");
    }

    const statusRow = (): string => lines().at(-1) ?? "";
    const bar = (): StatusBarService => h.container.get(StatusBarServiceDIToken);
    const entry = (handle: number): IStatusBarEntry | undefined =>
        bar()
            .entries()
            .find(({ id }) => id === `test.ext/item-${String(handle)}`);

    function click(x: number, y: number): void {
        simulateClick(h.testApp, x, y);
        h.testApp.render();
    }

    /** Clicks `text` on the only row of the frame that also has `row`. */
    function clickText(text: string, row = text): void {
        const all = lines();
        const y = all.findIndex((line) => line.includes(row) && line.includes(text));
        if (y < 0) throw new Error(`no "${text}" on a row with "${row}":\n${all.join("\n")}`);
        click(all[y].lastIndexOf(text), y);
    }

    /** Only the active row draws its button, so it is the first row unless the arrows moved it. */
    function toggle(label: string, glyph: string): void {
        clickText(glyph, `${label} `);
    }

    function openList(glyph = GLYPH.bracket): void {
        const row = statusRow();
        click(row.indexOf(glyph), lines().length - 1);
    }

    /** Pins the first row of the list and closes it. */
    function pin(label: string): void {
        openList();
        toggle(label, GLYPH.pin);
        h.testApp.sendKey("Escape");
    }

    it("[api:languages.createLanguageStatusItem] the pin of a list row adds the item right of the language, the list stays; the same place takes it away", () => {
        sink.update(wireItem(1, { text: "$(check) Ruff" }));
        sink.update(wireItem(2, { text: "Pyright" }));
        openList();
        expect(statusRow()).not.toContain("Ruff");

        toggle("Ruff", GLYPH.pin);
        expect(lines().join("\n")).toContain(LANGUAGE_STATUS_NAME);
        expect(statusRow()).toMatch(/\{ +plaintext +✓ Ruff/u);
        expect(statusRow()).not.toContain("Pyright");
        const row = lines().find((line) => line.includes("Ruff ") && line.includes(GLYPH.pinned));
        expect(row).not.toContain(GLYPH.pin);

        toggle("Ruff", GLYPH.pinned);
        expect(statusRow()).not.toContain("Ruff");
        expect(lines().join("\n")).toContain(LANGUAGE_STATUS_NAME);
        toggle("Ruff", GLYPH.pin);
        expect(statusRow()).toContain("✓ Ruff");
        expect(runs).toEqual([]);
    });

    it("the tooltip of the button says what its click does", async () => {
        await h.container.get(IConfigurationServiceDIToken).updateValue("workbench.hover.delay", 0);
        sink.update(wireItem(1));
        openList();
        const hover = (glyph: string): string => {
            const y = lines().findIndex((line) => line.includes("Item 1 ") && line.includes(glyph));
            const x = lines()[y].lastIndexOf(glyph);
            // A click closes the popup until the mouse comes back.
            simulateMouse(h.testApp, "move", x - 10, y);
            simulateMouse(h.testApp, "move", x, y);
            return lines().join("\n");
        };
        expect(hover(GLYPH.pin)).toContain("Add to Status Bar");
        toggle("Item 1", GLYPH.pin);
        expect(hover(GLYPH.pinned)).toContain("Remove from Status Bar");
    });

    it("a pinned segment that gets shorter leaves nothing of the old row, also after a progress has come and gone", () => {
        sink.update(wireItem(1, { text: "Loading the status", busy: true }));
        openList(GLYPH.loading);
        toggle("Loading the status", GLYPH.pin);
        h.testApp.sendKey("Escape");
        // As wide as the gap: with its edge spaces the entry does not fit, and the cursor position gives way.
        const gap = /\S( +)Ln 1/u.exec(statusRow())?.[1].length ?? 0;
        const progress = bar().addEntry({ id: "p", text: "p".repeat(gap), alignment: "left", priority: -1 });
        expect(statusRow()).not.toContain("Ln 1");
        progress.dispose();
        // Only the row is repainted here, and it brings the label back (tuidom/tuidom#167).
        expect(statusRow()).toContain("Ln 1");
        sink.update(wireItem(1, { text: "Ready" }));
        expect(statusRow().match(/Ln 1/gu)).toHaveLength(1);
    });

    it("pinned items stay in the common list, each has its own segment", () => {
        sink.update(wireItem(1, { text: "Ruff" }));
        sink.update(wireItem(2, { text: "Pyright" }));
        openList();
        toggle("Ruff", GLYPH.pin);
        h.testApp.sendKey("ArrowDown");
        toggle("Pyright", GLYPH.pin);
        h.testApp.sendKey("Escape");
        expect(statusRow()).toMatch(/\{ +plaintext +Ruff +Pyright/u);
        sink.update(wireItem(1, { text: "Ruff 2" }));
        expect(statusRow()).toMatch(/\{ +plaintext +Ruff 2 +Pyright/u);

        openList();
        expect(lines().slice(0, -1).join("\n")).toMatch(/Ruff[^]*Pyright/u);
    });

    it("segments stand in the order of pinning, an update does not move them", () => {
        sink.update(wireItem(1));
        sink.update(wireItem(2));
        openList();
        h.testApp.sendKey("ArrowDown");
        toggle("Item 2", GLYPH.pin);
        h.testApp.sendKey("ArrowUp");
        toggle("Item 1", GLYPH.pin);
        h.testApp.sendKey("Escape");
        expect(statusRow()).toMatch(/Item 2 +Item 1/u);
        sink.update(wireItem(2, { text: "Item 2b" }));
        expect(statusRow()).toMatch(/Item 2b +Item 1/u);
    });

    it("[api:LanguageStatusItem.command] a click on the segment runs the item's command; without one it is not clickable", () => {
        sink.update(wireItem(1, { command: { command: "test.ext.run", title: "Run", arguments: [7, "x"] } }));
        pin("Item 1");
        clickText("Item 1");
        expect(runs).toStrictEqual([[7, "x"]]);

        sink.update(wireItem(1, { command: { command: "test.ext.run", title: "Run", arguments: [8] } }));
        clickText("Item 1");
        expect(runs).toStrictEqual([[7, "x"], [8]]);

        sink.update(wireItem(1));
        expect(entry(1)?.onClick).toBeUndefined();
    });

    it("[api:LanguageStatusItem.severity] the segment takes the kind of the severity and follows it", () => {
        sink.update(wireItem(1, { name: "Ruff" }));
        pin("Item 1");
        expect(entry(1)).toMatchObject({ name: "Ruff (Language Status)", kind: undefined });
        sink.update(wireItem(1, { severity: 1 }));
        expect(entry(1)).toMatchObject({ name: "test.ext (Language Status)", kind: "warning" });
        // The common segment still shows the highest severity of all the items.
        expect(statusRow()).toContain(GLYPH.bracketDot);
        sink.update(wireItem(1, { severity: 2 }));
        expect(entry(1)?.kind).toBe("error");
    });

    it("the tooltip is the command's, else the detail as trusted markdown with icons", () => {
        const command = { command: "test.ext.run", title: "Run" };
        sink.update(wireItem(1, { detail: "**Native** $(check)", command: { ...command, tooltip: "Restart Ruff" } }));
        pin("Item 1");
        expect(entry(1)?.tooltip).toBe("Restart Ruff");
        const detail = { value: "**Native** $(check)", isTrusted: true, supportThemeIcons: true };
        sink.update(wireItem(1, { detail: detail.value, command: { ...command, tooltip: "" } }));
        expect(entry(1)?.tooltip).toEqual(detail);
        sink.update(wireItem(1, { detail: detail.value }));
        expect(entry(1)?.tooltip).toEqual(detail);
    });

    it("[api:LanguageStatusItem.busy] a busy pinned item spins its own segment, not the common one", () => {
        sink.update(wireItem(1, { text: "Ruff" }));
        sink.update(wireItem(2));
        pin("Ruff");
        sink.update(wireItem(1, { text: "Ruff", busy: true }));
        expect(statusRow()).toMatch(new RegExp(`\\{ +plaintext +Ruff  ${GLYPH.loading}`, "u"));
        sink.update(wireItem(1, { text: "", busy: true }));
        expect(entry(1)?.text).toBe(GLYPH.loading);
        sink.update(wireItem(2, { busy: true }));
        expect(statusRow()).toMatch(new RegExp(`${GLYPH.loading} +plaintext`, "u"));
    });

    it("an item that does not match the editor has no segment, the pin is remembered", () => {
        sink.update(wireItem(1));
        pin("Item 1");
        h.activeEditor().setLanguage("markdown");
        expect(statusRow()).not.toContain("Item 1");
        h.activeEditor().setLanguage("plaintext");
        expect(statusRow()).toContain("Item 1");

        sink.remove(1);
        expect(statusRow()).not.toContain("Item 1");
        sink.update(wireItem(1));
        expect(statusRow()).toContain("Item 1");
    });

    it("pins survive a restart; removing the last one removes the key", async () => {
        sink.update(wireItem(1));
        pin("Item 1");
        expect(state.get(LANGUAGE_STATUS_DEDICATED_STATE)).toEqual(["test.ext/item-1"]);
        stop();
        await start();
        expect(statusRow()).not.toContain("Item 1");
        sink.update(wireItem(1));
        expect(statusRow()).toContain("Item 1");

        openList();
        toggle("Item 1", GLYPH.pinned);
        expect(state.get({ ...LANGUAGE_STATUS_DEDICATED_STATE, default: ["no key"] })).toEqual(["no key"]);
    });

    it("after dispose the pinned segments are gone", () => {
        sink.update(wireItem(1));
        state.store(LANGUAGE_STATUS_DEDICATED_STATE, ["test.ext/item-1"]);
        const ownBar = new StatusBarService(state);
        const contribution = new LanguageStatusContribution(
            h.container.get(EditorServiceDIToken),
            ownBar,
            h.container.get(LanguageStatusServiceDIToken),
            h.container.get(QuickInputServiceDIToken),
            h.commands,
            h.container.get(ProductIconServiceDIToken),
            state,
        );
        expect(ownBar.entries().map(({ id }) => id)).toEqual([LANGUAGE_STATUS_ID, "test.ext/item-1"]);
        contribution.dispose();
        expect(ownBar.entries()).toEqual([]);
    });

    it("a pin replaces a damaged stored value", async () => {
        state.store(LANGUAGE_STATUS_DEDICATED_STATE, { broken: true });
        stop();
        await start();
        sink.update(wireItem(1));
        pin("Item 1");
        expect(state.get(LANGUAGE_STATUS_DEDICATED_STATE)).toEqual(["test.ext/item-1"]);
    });

    it("hiding the segment from the bar unpins it; pinning again shows it", async () => {
        sink.update(wireItem(1));
        sink.update(wireItem(2));
        pin("Item 1");
        bar().setHidden("test.ext/item-1", true);
        expect(
            bar()
                .allEntries()
                .map(({ id }) => id),
        ).not.toContain("test.ext/item-1");
        expect(state.get(LANGUAGE_STATUS_DEDICATED_STATE)).toEqual([]);

        pin("Item 1");
        expect(statusRow()).toContain("Item 1");
        // Someone else's entry being hidden does not touch the pins.
        bar().setHidden(LANGUAGE_STATUS_ID, true);
        await flushMicrotasks();
        expect(statusRow()).toContain("Item 1");
        expect(state.get(LANGUAGE_STATUS_DEDICATED_STATE)).toEqual(["test.ext/item-1"]);
    });
});
