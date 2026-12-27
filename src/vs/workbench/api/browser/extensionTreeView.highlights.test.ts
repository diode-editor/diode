import { compositeOver } from "@tuidom/core/common/colorUtils";
import { Point } from "@tuidom/core/common/geometryPromitives";
import { describe, expect, it } from "vitest";

import {
    fakeSource,
    type IFakeSource,
    type IFixture,
    item,
    mount,
    vars,
} from "../../../../TestUtils/extensionTreeViewFixture.ts";
import type { IWireTreeItem, WireLabelHighlight } from "../common/treeViewWireTypes.ts";

const MATCH = vars["list.filterMatchBackground"];
const MATCH_ON_ROW = compositeOver(MATCH, vars["sideBar.background"]);
const MATCH_ON_CURSOR = compositeOver(MATCH, vars["list.activeSelectionBackground"]);

async function show(source: IFakeSource, width = 40): Promise<IFixture> {
    const f = mount(source, { width });
    f.tree.setVisible(true);
    await f.settle();
    return f;
}

/** The cursor stands on a row of its own above `rows`: they start at y = 1. */
function showRows(rows: IWireTreeItem[], width?: number): Promise<IFixture> {
    return show(fakeSource({ "": [item("top", "top"), ...rows] }), width);
}

/** The text of row `y`'s cells with the background `bg`. */
function matched(f: IFixture, y: number, bg = MATCH_ON_ROW): string {
    f.app.render();
    const { backend } = f.app;
    const columns = Array.from({ length: backend.getSize().width }, (_, x) => new Point(x, y));
    return columns
        .filter((at) => backend.getBgAt(at) === bg)
        .map((at) => backend.getTextAt(at, 1))
        .join("");
}

describe("ExtensionTreeView — label highlights", () => {
    it("[api:TreeItemLabel.highlights] [api:TreeItemLabel.label] draws the ranges on list.filterMatchBackground", async () => {
        const f = await showRows([
            item("r", "foo matched bar", { labelHighlights: [[4, 11]], description: "matched" }),
            item("r2", "foo matched bar two"),
        ]);
        expect(matched(f, 1)).toBe("matched");
        expect(matched(f, 2)).toBe("");
    });

    it("[api:TreeItemLabel.highlights] normalizes the ranges as upstream", async () => {
        const cases: [WireLabelHighlight, string][] = [
            [[-3, -1], "ba"],
            [[-3, 15], "bar"],
            [[11, 4], "matched"],
            [[3, 0], "foo"],
            [[-100, 3], "foo"],
            [[0, 15], "foo matched bar"],
            [[4, 16], ""],
            [[15, 4], ""],
            [[15, 15], ""],
            [[4, 4], ""],
        ];
        for (const [range, text] of cases) {
            const f = await showRows([item("r", "foo matched bar", { labelHighlights: [range] })]);
            expect(matched(f, 1), JSON.stringify(range)).toBe(text);
        }
    });

    it("[api:TreeItemLabel.highlights] is cut with the label at a narrow width", async () => {
        const f = await showRows(
            [item("r", "foo matched bar", { labelHighlights: [[4, 11]], description: "desc" })],
            10,
        );
        expect(matched(f, 1)).toBe("mat");
    });

    it("[api:TreeItemLabel.highlights] a match that ends a label with a tab keeps all its cells", async () => {
        const f = await showRows([item("r", "a\tb match", { labelHighlights: [[4, 9]], description: "desc" })]);
        expect(f.lines()[1]).toContain("match desc");
        expect(matched(f, 1)).toBe("match");
    });

    it("[api:TreeItemLabel.highlights] stays visible on the cursor row", async () => {
        const f = await showRows([item("r", "foo matched bar", { labelHighlights: [[4, 11]] })]);
        f.tree.focus();
        f.app.sendKey("ArrowDown");
        expect(MATCH_ON_CURSOR).not.toBe(vars["list.activeSelectionBackground"]);
        expect(matched(f, 1, MATCH_ON_CURSOR)).toBe("matched");
    });

    it("[api:TreeItemLabel.highlights] a refreshed row is redrawn with its new ranges", async () => {
        const top = item("top", "top");
        const source = fakeSource({ "": [top, item("r", "foo matched bar", { labelHighlights: [[4, 11]] })] });
        const f = await show(source);
        expect(matched(f, 1)).toBe("matched");
        const changed = item("r", "foo matched bar", { labelHighlights: [[0, 3]] });
        source.children[""] = [top, changed];
        await f.tree.refresh([changed]);
        await f.settle();
        expect(matched(f, 1)).toBe("foo");
    });
});
