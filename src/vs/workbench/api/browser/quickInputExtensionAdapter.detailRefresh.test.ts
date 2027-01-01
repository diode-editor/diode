import { Point, Size } from "@tuidom/core/common/geometryPromitives";
import { BodyElement } from "@tuidom/elements/body/bodyElement";
import { describe, expect, it } from "vitest";

import { typeText } from "../../../../TestUtils/domQueries.ts";
import { simulateMouse } from "../../../../TestUtils/simulateClick.ts";
import { TestApp } from "../../../../TestUtils/TestApp.ts";
import { QuickInputComponent } from "../../browser/parts/quickinput/quickInputComponent.ts";
import { QuickInputService } from "../../browser/parts/quickinput/quickInputService.ts";

import { QuickInputExtensionAdapter } from "./quickInputExtensionAdapter.ts";

interface WireItem {
    handle: number;
    label: string;
    detail: string;
}

function createLivePicker() {
    const component = new QuickInputComponent();
    const body = new BodyElement();
    const app = TestApp.create(body, new Size(80, 24));
    component.attachHost(body);
    const adapter = new QuickInputExtensionAdapter(new QuickInputService(component));
    const setItems = (items: WireItem[]): void => {
        adapter.updateQuickPick(
            { handle: 1, visible: true, keepScrollPosition: true, matchOnDetail: true, items },
            () => undefined,
        );
    };
    const rows = (): string[] => {
        app.render();
        return app.backend.screenToString().split("\n");
    };
    return { app, setItems, rows };
}

/** Thirty two-line items whose details all start with `state`. */
function items(state: string): WireItem[] {
    return Array.from({ length: 30 }, (_, i) => ({
        handle: i,
        label: `item-${String(i)}`,
        detail: `${state} ${String(i)}`,
    }));
}

describe("QuickInputExtensionAdapter: details of a live picker", () => {
    it.each(["pending", "done"])(
        "[api:QuickPick.keepScrollPosition] the list scrolled by the wheel stays put when the items are set again (details: %s)",
        (state) => {
            const { app, setItems, rows } = createLivePicker();
            const labels = (): string[] => rows().flatMap((row) => /item-\d+/.exec(row) ?? []);
            setItems(items("pending"));
            rows();
            for (let i = 0; i < 12; i++) app.sendKey("ArrowDown");
            expect(labels()).toContain("item-12");

            // The active row leaves the view.
            for (let i = 0; i < 2; i++) simulateMouse(app, "scroll-up", 20, 9);
            const scrolled = labels();
            expect(scrolled).not.toContain("item-12");

            setItems(items(state));
            expect(labels()).toEqual(scrolled);
        },
    );

    it("[api:QuickPick.matchOnDetail] the highlight is on the matched letters after a letter that grows in lower case", () => {
        const { app, setItems, rows } = createLivePicker();
        // "İ".toLowerCase() is two code units long.
        const detail = "İstanbul feature work";
        setItems([
            { handle: 0, label: "feature", detail: "" },
            { handle: 1, label: "city", detail },
        ]);
        const colors = (): number[] => {
            const frame = rows();
            const y = frame.findIndex((row) => row.includes(detail));
            const x = frame[y].indexOf(detail);
            return Array.from(detail, (_, i) => app.backend.getFgAt(new Point(x + i, y)));
        };
        const before = colors();
        typeText(app, "feature");
        const after = colors();
        const highlighted = Array.from(detail).filter((_, i) => before[i] !== after[i]);
        expect(highlighted.join("")).toBe("feature");
    });
});
