import { describe, expect, it } from "vitest";

import {
    fakeSource,
    type IFakeSource,
    type IFixture,
    item,
    mount,
} from "../../../../TestUtils/extensionTreeViewFixture.ts";
import { simulateClick } from "../../../../TestUtils/simulateClick.ts";
import type { IWireTreeItem } from "../common/treeViewWireTypes.ts";

// A collapsible row (GitLens: a commit with its files) opens like a leaf: the click or Enter runs its command.

interface IFolderFixture extends IFixture {
    readonly source: IFakeSource;
    /** A click on the label, away from the chevron. */
    clickRow(): Promise<void>;
}

async function setup(answer: Awaited<ReturnType<NonNullable<IFakeSource["resolve"]>>>): Promise<IFolderFixture> {
    const row: IWireTreeItem = item("p", "folder", { collapsibleState: 1 });
    const source = fakeSource({ "": [row], p: [item("p/c", "child")] });
    source.resolve = () => Promise.resolve(answer);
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
});
