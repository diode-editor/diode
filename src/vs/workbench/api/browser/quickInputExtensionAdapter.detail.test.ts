import { Point, Size } from "@tuidom/core/common/geometryPromitives";
import { BodyElement } from "@tuidom/elements/body/bodyElement";
import { describe, expect, it } from "vitest";

import { typeText } from "../../../../TestUtils/domQueries.ts";
import { TestApp } from "../../../../TestUtils/TestApp.ts";
import { QuickInputComponent } from "../../browser/parts/quickinput/quickInputComponent.ts";
import { QuickInputService } from "../../browser/parts/quickinput/quickInputService.ts";

import { QuickInputExtensionAdapter } from "./quickInputExtensionAdapter.ts";

function createAdapter() {
    const component = new QuickInputComponent();
    const body = new BodyElement();
    const testApp = TestApp.create(body, new Size(80, 24));
    component.attachHost(body);
    return { adapter: new QuickInputExtensionAdapter(new QuickInputService(component)), testApp };
}

const ITEMS = [
    { handle: 0, label: "other", alwaysShow: true },
    { handle: 1, label: "work", description: "local", detail: "feature work" },
];

type Flavor = (adapter: QuickInputExtensionAdapter, handle: number, matchOnDetail: boolean) => void;

const FLAVORS: readonly [string, Flavor][] = [
    [
        "showQuickPick",
        (adapter, handle, matchOnDetail) => {
            void adapter.showQuickPick({
                handle,
                matchOnDescription: false,
                matchOnDetail,
                canPickMany: false,
                items: ITEMS,
                picked: [],
            });
        },
    ],
    [
        "createQuickPick",
        (adapter, handle, matchOnDetail) => {
            adapter.updateQuickPick({ handle, visible: true, matchOnDetail, items: ITEMS }, () => undefined);
        },
    ],
];

/** Colors of the characters of `feature work` on screen. */
function detailColors(testApp: TestApp): number[] {
    testApp.render();
    const rows = testApp.backend.screenToString().split("\n");
    const y = rows.findIndex((row) => row.includes("feature work"));
    const x = rows[y].indexOf("feature work");
    return Array.from("feature work", (_, i) => testApp.backend.getFgAt(new Point(x + i, y)));
}

describe.each(FLAVORS)("QuickInputExtensionAdapter: detail in %s", (_name, show) => {
    it("[api:QuickPickItem.detail] [api:QuickPickOptions.matchOnDetail] [api:QuickPick.matchOnDetail] the match is highlighted on the second line, and the next picker starts without it", () => {
        const { adapter, testApp } = createAdapter();
        show(adapter, 1, true);
        const [dimmed] = detailColors(testApp);
        expect(new Set(detailColors(testApp))).toEqual(new Set([dimmed]));

        typeText(testApp, "work");
        const colors = detailColors(testApp);
        expect(colors.slice(0, 8)).toEqual(Array.from({ length: 8 }, () => dimmed));
        expect(new Set(colors.slice(8)).size).toBe(1);
        expect(colors[8]).not.toBe(dimmed);

        testApp.sendKey("Escape");
        show(adapter, 2, true);
        expect(new Set(detailColors(testApp))).toEqual(new Set([dimmed]));
    });

    it("without matchOnDetail the detail is not highlighted", () => {
        const { adapter, testApp } = createAdapter();
        show(adapter, 1, false);
        typeText(testApp, "work");
        expect(new Set(detailColors(testApp)).size).toBe(1);
    });
});
