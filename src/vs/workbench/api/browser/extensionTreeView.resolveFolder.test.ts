import { describe, expect, it } from "vitest";

import {
    fakeSource,
    type IFakeSource,
    type IFixture,
    item,
    mount,
} from "../../../../TestUtils/extensionTreeViewFixture.ts";
import { simulateClick } from "../../../../TestUtils/simulateClick.ts";
import type { IWireResolvedTreeItem, IWireTreeItem } from "../common/treeViewWireTypes.ts";

// A collapsible row (GitLens: a commit with its files) opens like a leaf: the click or Enter runs its command.

interface IFolderFixture extends IFixture {
    readonly source: IFakeSource;
    /** A click on the label, away from the chevron. */
    clickRow(): Promise<void>;
}

/** No `answer` — a provider without `resolveTreeItem`. */
async function setup(
    answer: IWireResolvedTreeItem | undefined,
    extra: Partial<IWireTreeItem> = {},
): Promise<IFolderFixture> {
    const row: IWireTreeItem = item("p", "folder", { collapsibleState: 1, ...extra });
    const source = fakeSource({ "": [row], p: [item("p/c", "child")] });
    if (answer !== undefined) source.resolve = () => Promise.resolve(answer);
    const f = mount(source);
    f.tree.setVisible(true);
    await f.settle();
    f.lines();
    f.tree.focus();
    return {
        ...f,
        source,
        clickRow: async () => {
            simulateClick(f.app, 5, 0);
            await f.settle();
        },
    };
}

const COMMAND = { command: { id: "x.run", title: "" } };

describe("ExtensionTreeView — a collapsible row resolved by resolveTreeItem", () => {
    it("[api:TreeDataProvider.resolveTreeItem] a click on a row not resolved yet expands it and runs the resolved command", async () => {
        const f = await setup(COMMAND);
        await f.clickRow();
        expect(f.lines()).toHaveLength(2);
        expect(f.source.executed).toEqual(["p"]);
    });

    it("[api:TreeDataProvider.resolveTreeItem] a click on a row resolved before (by Enter or the mouse resting on it) runs its command", async () => {
        const f = await setup(COMMAND);
        f.app.sendKey("Enter");
        await f.settle();
        expect(f.source.executed).toEqual(["p"]);

        await f.clickRow();
        expect(f.source.executed).toEqual(["p", "p"]);
    });

    it("[api:TreeDataProvider.resolveTreeItem] without a command in the answer a click and Enter only toggle the row", async () => {
        const f = await setup({ tooltip: "tip" });
        await f.clickRow();
        expect(f.lines()).toHaveLength(2);
        f.app.sendKey("Enter");
        await f.settle();
        expect(f.lines()).toHaveLength(1);
        expect(f.source.executed).toEqual([]);
    });

    it.each([
        ["a row with a checkbox", { checked: false }],
        ["a row with its own command", COMMAND],
    ])("%s, which a click does not expand, expands on a double click, as upstream", async (_name, extra) => {
        const f = await setup({}, extra);
        simulateClick(f.app, 9, 0);
        simulateClick(f.app, 9, 0);
        await f.settle();
        expect(f.lines()).toHaveLength(2);
    });

    it("a click on a collapsible row with its own command runs it in a view without resolveTreeItem too", async () => {
        const f = await setup(undefined, COMMAND);
        await f.clickRow();
        expect(f.source.executed).toEqual(["p"]);
        expect(f.lines()).toHaveLength(1);
    });
});
