import { Point, Size } from "@tuidom/core/common/geometryPromitives";
import { BodyElement } from "@tuidom/elements/body/bodyElement";
import { describe, expect, it } from "vitest";

import { typeText } from "../../../../TestUtils/domQueries.ts";
import { liveThemeVars, TestApp } from "../../../../TestUtils/TestApp.ts";
import { getFileIcon } from "../../../base/common/fileIcons.ts";
import { StaticProductIconService } from "../../../platform/theme/common/productIconService.ts";
import { QuickInputComponent } from "../../browser/parts/quickinput/quickInputComponent.ts";
import { QuickInputService } from "../../browser/parts/quickinput/quickInputService.ts";
import { NULL_THEME_COLOR_RESOLVER } from "../common/iThemeColorResolver.ts";
import type { IWireQuickPickItem } from "../common/wireTypes.ts";

import { QuickInputExtensionAdapter } from "./quickInputExtensionAdapter.ts";

const RED = "terminal.ansiRed";

function setup(nerdFont = false) {
    const component = new QuickInputComponent();
    const service = new QuickInputService(component);
    const body = new BodyElement();
    const testApp = TestApp.create(body, new Size(60, 16));
    component.attachHost(body);
    const themeColors = {
        ...NULL_THEME_COLOR_RESOLVER,
        resolve: (id: string) => liveThemeVars()[id] as number | undefined,
    };
    const adapter = new QuickInputExtensionAdapter(service, new StaticProductIconService(nerdFont), themeColors);
    const screen = (): string[] => {
        testApp.render();
        return testApp.backend.screenToString().split("\n");
    };
    /** The list rows between the borders, without the padding on the right. */
    const rows = (): string[] => {
        const lines = screen().map((line) => line.trim());
        const top = lines.findIndex((line) => line.startsWith("├"));
        const bottom = lines.findIndex((line) => line.startsWith("╰"));
        return lines.slice(top + 1, bottom).map((line) => line.slice(2, -1).trimEnd());
    };
    const colorOf = (text: string): number => {
        const lines = screen();
        const y = lines.findIndex((line) => line.includes(text));
        return testApp.backend.getFgAt(new Point(lines[y].indexOf(text), y));
    };
    const pick = (items: readonly IWireQuickPickItem[], canPickMany = false): void => {
        void adapter.showQuickPick({
            handle: 1,
            matchOnDescription: false,
            matchOnDetail: false,
            canPickMany,
            items,
            picked: [],
        });
    };
    return { adapter, testApp, rows, colorOf, pick };
}

const BRANCHES: readonly IWireQuickPickItem[] = [
    { label: "main", icon: { id: "git-branch" } },
    { label: "v1", icon: { id: "tag" } },
    { label: "plain" },
];

describe("QuickInputExtensionAdapter: item icons", () => {
    it("[api:QuickPickItem.iconPath] showQuickPick draws the codicon left of the label, an item without one stays aligned", () => {
        const { pick, rows } = setup();
        pick(BRANCHES);
        expect(rows()).toEqual(["⎇ main", "⌑ v1", "  plain"]);
    });

    it("[api:QuickPickItem.iconPath] createQuickPick draws it too, and new items replace it", () => {
        const { adapter, rows } = setup();
        const update = (items: readonly IWireQuickPickItem[]): void => {
            const wire = items.map((item, handle) => ({ handle, ...item }));
            adapter.updateQuickPick({ handle: 5, visible: true, items: wire }, () => undefined);
        };
        update(BRANCHES);
        expect(rows()).toEqual(["⎇ main", "⌑ v1", "  plain"]);
        update([{ label: "main", icon: { id: "tag" } }]);
        expect(rows()).toEqual(["⌑ main"]);
    });

    it("the Nerd Font glyph is drawn when the font is on", () => {
        const { pick, rows } = setup(true);
        pick([{ label: "v1", icon: { id: "tag" } }]);
        expect(rows()).toEqual(["\uea66 v1"]);
    });

    it("in a multi-select the icon goes after the checkbox", () => {
        const { pick, rows } = setup();
        pick(BRANCHES, true);
        expect(rows()).toEqual(["[ ] ⎇ main", "[ ] ⌑ v1", "[ ]   plain"]);
    });

    it("an unknown name is a blank among icons, and takes no column on its own", () => {
        const { pick, rows } = setup();
        pick([
            { label: "a", icon: { id: "no-such-icon" } },
            { label: "b", icon: { id: "tag" } },
        ]);
        expect(rows()).toEqual(["  a", "⌑ b"]);
        pick([{ label: "a", icon: { id: "no-such-icon" } }]);
        expect(rows()).toEqual(["a"]);
    });

    it("a query searches the label, not the icon's name, and the icons stay", () => {
        const { pick, rows, testApp } = setup();
        pick(BRANCHES);
        typeText(testApp, "ai");
        expect(rows()).toEqual(["⎇ main", "  plain"]);
        testApp.sendKey("Backspace");
        testApp.sendKey("Backspace");
        typeText(testApp, "tag");
        expect(rows()).not.toContain("⌑ v1");
    });

    it("the icon has its theme color, on the selected row too; the label does not", () => {
        const { pick, colorOf } = setup();
        pick([
            { label: "one", icon: { id: "tag", color: RED } },
            { label: "two", icon: { id: "gear", color: RED } },
        ]);
        const red = liveThemeVars()[RED];
        expect(colorOf("⌑")).toBe(red);
        expect(colorOf("⚙")).toBe(red);
        expect(colorOf("one")).not.toBe(red);
    });

    it("a color the theme lacks leaves the icon in the color of the label", () => {
        const { pick, colorOf } = setup();
        // `toString` is no token either, though a theme table answers it.
        for (const color of ["no.such.color", "toString"]) {
            pick([{ label: "one", icon: { id: "tag", color } }]);
            expect(colorOf("⌑")).toBe(colorOf("one"));
        }
    });

    it("[api:QuickPickItem.resourceUri] ThemeIcon.File with a resource is the file icon, a folder has none, as in Explorer", () => {
        const { pick, rows, colorOf } = setup(true);
        pick([
            { label: "file", icon: { id: "file" }, resourceUri: "file:///w/a.ts" },
            { label: "folder", icon: { id: "folder" }, resourceUri: "file:///w/src" },
            { label: "slash", icon: { id: "file" }, resourceUri: "file:///w/src/" },
        ]);
        const { icon, color } = getFileIcon("a.ts");
        expect(rows()).toEqual([`${icon} file`, "  folder", "  slash"]);
        expect(colorOf(icon)).toBe(color);
    });

    it("the resource does not replace any other icon, and gives none to an item without one", () => {
        const { pick, rows } = setup(true);
        pick([
            { label: "tag", icon: { id: "tag" }, resourceUri: "file:///w/a.ts" },
            { label: "no resource", icon: { id: "file" } },
            { label: "no icon", resourceUri: "file:///w/a.ts" },
        ]);
        expect(rows()).toEqual(["\uea66 tag", "\uea7b no resource", "  no icon"]);
    });
});
