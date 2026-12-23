import { compositeOver } from "@tuidom/core/common/colorUtils";
import { Point, Size } from "@tuidom/core/common/geometryPromitives";
import type { EditorTabStripElement } from "@tuidom/elements/editorgroup/editorTabStripElement";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../../../TestUtils/AppTestHarness.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../../../TestUtils/TempWorkspace.ts";
import { createTestConfigurationService } from "../../../../../TestUtils/testConfigurationService.ts";
import { Emitter } from "../../../../base/common/event.ts";
import { Uri } from "../../../../base/common/uri.ts";
import type { InMemoryConfigurationService } from "../../../../platform/configuration/common/inMemoryConfigurationService.ts";
import type { IWorkbenchColors } from "../../../../platform/theme/common/colors/colorContributions.ts";
import { WorkbenchTheme } from "../../../../platform/theme/common/workbenchTheme.ts";
import { openDiffPair } from "../../../contrib/diff/browser/openDiffPair.ts";
import { DecorationsServiceDIToken, type IDecorationData } from "../../../services/decorations/common/decorations.ts";
import { EditorServiceDIToken } from "../../../services/editor/common/editorService.ts";
import { darkPlusTheme } from "../../../services/themes/common/themes/darkPlus.ts";
import { lightPlusTheme } from "../../../services/themes/common/themes/lightPlus.ts";
import { ThemeServiceDIToken } from "../../../services/themes/common/themeTokens.ts";

const DARK = WorkbenchTheme.fromThemeFile(darkPlusTheme);
const LIGHT = WorkbenchTheme.fromThemeFile(lightPlusTheme);
const MODIFIED = "gitDecoration.modifiedResourceForeground";
const UNTRACKED = "gitDecoration.untrackedResourceForeground";
const LABEL_ROW = 1;

describe("EditorGroupComponent — file decorations on the tabs", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;
    let config: InMemoryConfigurationService;
    let answers: Map<string, IDecorationData>;
    let asked: string[];
    let changed: Emitter<readonly Uri[] | undefined>;

    beforeEach(() => {
        ws = createTempWorkspace({
            prefix: "diode-tab-decorations-",
            files: { "a.ts": "const a = 1;\n", "b.ts": "const b = 1;\n" },
        });
        config = createTestConfigurationService();
        h = createAppTestHarness({ workspaceFolder: ws.dir, configurationService: config, size: new Size(100, 16) });
        answers = new Map();
        asked = [];
        changed = new Emitter();
        h.container.get(DecorationsServiceDIToken).registerDecorationsProvider({
            label: "test",
            onDidChange: changed.event,
            provideDecorations: (uri) => {
                asked.push(uri.toString());
                return Promise.resolve(answers.get(uri.toString()));
            },
        });
    });

    afterEach(() => {
        h.dispose();
        ws.dispose();
    });

    function strip(): EditorTabStripElement {
        return h.testApp.querySelector("EditorTabStripElement") as EditorTabStripElement;
    }

    /** The label row of the tab strip and where it stands on the screen. */
    function tabRow(): { text: string; x: number; y: number } {
        h.testApp.render();
        const { x, y } = strip().globalPosition;
        const row = h.testApp.backend.screenToString().split("\n")[y + LABEL_ROW];
        return { text: row.slice(x), x, y: y + LABEL_ROW };
    }

    /** The tab from its name to its side line: `a.ts M ×`. */
    function tab(name: string): string {
        const { text } = tabRow();
        const start = text.indexOf(name);
        expect(start, `"${name}" in ${text}`).toBeGreaterThanOrEqual(0);
        return text.slice(start).split("│")[0].trim();
    }

    function fg(name: string, offset = 0): number | undefined {
        const { text, x, y } = tabRow();
        return h.testApp.backend.getFgAt(new Point(x + text.indexOf(name) + offset, y));
    }

    function color(token: keyof IWorkbenchColors, theme = DARK): number {
        // `tab.inactiveForeground` is translucent.
        return compositeOver(theme.getRequiredColor(token), theme.getRequiredColor("tab.activeBackground"));
    }

    function decorate(file: string, data: IDecorationData): Uri {
        const uri = Uri.file(ws.path(file));
        answers.set(uri.toString(), data);
        return uri;
    }

    function openBoth(): void {
        h.workbench.openFile(ws.path("a.ts"));
        h.workbench.openFile(ws.path("b.ts"));
    }

    it("[api:window.registerFileDecorationProvider] [api:FileDecoration.badge] [api:FileDecoration.color] the decorated tab shows its color and badge, active or not", async () => {
        decorate("a.ts", { color: MODIFIED, letter: "M" });
        openBoth();

        await vi.waitFor(() => {
            expect(tab("a.ts")).toBe("a.ts M ×");
        });
        expect(fg("a.ts")).toBe(color(MODIFIED));
        expect(fg("a.ts", "a.ts ".length)).toBe(color(MODIFIED));
        expect(tab("b.ts")).toBe("b.ts ×");
        expect(fg("b.ts")).toBe(color("tab.activeForeground"));

        h.container.get(EditorServiceDIToken).editorGroups.activeGroup.activateTab(0);
        expect(fg("a.ts")).toBe(color(MODIFIED));
        expect(fg("b.ts")).toBe(color("tab.inactiveForeground"));
    });

    it("a changed decoration redraws the tab, a removed one leaves it plain", async () => {
        const uri = decorate("a.ts", { color: MODIFIED, letter: "M" });
        openBoth();
        await vi.waitFor(() => {
            expect(tab("a.ts")).toBe("a.ts M ×");
        });

        decorate("a.ts", { color: UNTRACKED, letter: "U" });
        changed.fire([uri]);
        await vi.waitFor(() => {
            expect(tab("a.ts")).toBe("a.ts U ×");
        });
        expect(fg("a.ts")).toBe(color(UNTRACKED));

        answers.clear();
        changed.fire(undefined);
        await vi.waitFor(() => {
            expect(tab("a.ts")).toBe("a.ts ×");
        });
        expect(fg("a.ts")).toBe(color("tab.inactiveForeground"));
    });

    it("workbench.editor.decorations.badges and colors turn either part off live, explorer.decorations does not", async () => {
        decorate("a.ts", { color: MODIFIED, letter: "M" });
        openBoth();
        await vi.waitFor(() => {
            expect(tab("a.ts")).toBe("a.ts M ×");
        });
        const askedBefore = asked.length;

        await config.updateValue("explorer.decorations.badges", false);
        await config.updateValue("explorer.decorations.colors", false);
        expect(tab("a.ts")).toBe("a.ts M ×");
        expect(fg("a.ts")).toBe(color(MODIFIED));

        await config.updateValue("workbench.editor.decorations.badges", false);
        expect(tab("a.ts")).toBe("a.ts ×");
        expect(fg("a.ts")).toBe(color(MODIFIED));

        await config.updateValue("workbench.editor.decorations.badges", true);
        await config.updateValue("workbench.editor.decorations.colors", false);
        expect(tab("a.ts")).toBe("a.ts M ×");
        expect(fg("a.ts")).toBe(color("tab.inactiveForeground"));
        // The redraws take the service's cache.
        expect(asked).toHaveLength(askedBefore);
    });

    it("a theme change repaints the tab without asking the provider", async () => {
        decorate("a.ts", { color: MODIFIED, letter: "M" });
        openBoth();
        await vi.waitFor(() => {
            expect(fg("a.ts")).toBe(color(MODIFIED));
        });
        const askedBefore = asked.length;

        h.container.get(ThemeServiceDIToken).setTheme(LIGHT);

        expect(color(MODIFIED, LIGHT)).not.toBe(color(MODIFIED));
        expect(fg("a.ts")).toBe(color(MODIFIED, LIGHT));
        expect(asked).toHaveLength(askedBefore);
    });

    it("a color the theme lacks leaves the tab's own, the badge stays", async () => {
        decorate("a.ts", { color: "no.suchColor", letter: "X" });
        openBoth();

        await vi.waitFor(() => {
            expect(tab("a.ts")).toBe("a.ts X ×");
        });
        expect(fg("a.ts")).toBe(color("tab.inactiveForeground"));
    });

    it("an untitled editor is asked about by its own uri", async () => {
        h.container.get(EditorServiceDIToken).newUntitled();
        const [pane] = h.container.get(EditorServiceDIToken).editorGroups.activeGroup.getPanes();
        answers.set(pane.uri.toString(), { letter: "N" });
        changed.fire([pane.uri]);

        await vi.waitFor(() => {
            expect(tab(pane.label)).toBe(`${pane.label} N ×`);
        });
    });

    it("a diff tab is decorated by its modified side; without one nothing is asked", async () => {
        const uri = decorate("b.ts", { color: MODIFIED, letter: "M" });
        await openDiffPair(h.container, {
            title: "pair",
            original: { text: "old", label: "old", identity: "old" },
            modified: { uri, label: "b.ts", identity: uri.toString() },
        });
        await vi.waitFor(() => {
            expect(tab("pair")).toBe("pair M ×");
        });
        expect(fg("pair")).toBe(color(MODIFIED));

        asked = [];
        await openDiffPair(h.container, {
            title: "texts",
            original: { text: "old", label: "old", identity: "old" },
            modified: { text: "new", label: "new", identity: "new" },
        });
        expect(tab("texts")).toBe("texts ×");
        expect(asked).toEqual([]);
    });
});
