import { describe, expect, it, vi } from "vitest";
import type * as vscode from "vscode";

import {
    DataTransfer,
    DataTransferItem,
    DocumentDropOrPasteEditKind,
    DocumentPasteEdit,
    DocumentPasteTriggerKind,
} from "./vscodeTypes.ts";

/** Upstream `extHostTypes.test.ts`, "DataTransfer". */
describe("DataTransfer", () => {
    const item = (value: unknown) => new DataTransferItem(value);

    it("[api:DataTransfer.get] [api:DataTransfer.set] the type is matched in any case, set replaces the item", () => {
        const first = item("first");
        const second = item("second");
        const transfer = new DataTransfer([["Text/PLAIN", first]]);
        expect(transfer.get("text/plain")).toBe(first);
        expect(transfer.get("TEXT/plain")).toBe(first);
        expect(transfer.get("text/html")).toBeUndefined();

        transfer.set("TEXT/PLAIN", second);
        expect([...transfer]).toEqual([["text/plain", second]]);
    });

    it("[api:DataTransfer.forEach] several items of a type: get gives the first, both walks give all, set drops them", () => {
        const [a, b, c] = [item("a"), item("b"), item("c")];
        const transfer = new DataTransfer([
            ["x", a],
            ["y", c],
            ["X", b],
        ]);
        expect(transfer.get("x")).toBe(a);
        expect([...transfer]).toEqual([
            ["x", a],
            ["x", b],
            ["y", c],
        ]);

        const self = {};
        const callback = vi.fn(function (this: unknown) {
            expect(this).toBe(self);
        });
        transfer.forEach(callback, self);
        expect(callback.mock.calls).toEqual([
            [a, "x", transfer],
            [b, "x", transfer],
            [c, "y", transfer],
        ]);

        transfer.set("x", c);
        expect([...transfer]).toEqual([
            ["x", c],
            ["y", c],
        ]);
    });

    it("is empty without items", () => {
        expect([...new DataTransfer()]).toEqual([]);
    });

    it("[api:DataTransferItem.asString] [api:DataTransferItem.value] a string as it is, an object as JSON", async () => {
        await expect(item("text").asString()).resolves.toBe("text");
        const value = { a: [1] };
        expect(item(value).value).toBe(value);
        await expect(item(value).asString()).resolves.toBe('{"a":[1]}');
    });

    it("[api:DataTransferItem.asFile] an extension's own item is never a file", () => {
        const pasted: vscode.DataTransferItem = item("text");
        expect(pasted.asFile()).toBeUndefined();
    });
});

describe("DocumentPasteEdit", () => {
    it("[api:DocumentPasteEdit.title] [api:DocumentPasteEdit.kind] [api:DocumentPasteEdit.insertText] the constructor's order", () => {
        const kind = DocumentDropOrPasteEditKind.Empty.append("upper") as vscode.DocumentDropOrPasteEditKind;
        expect(new DocumentPasteEdit("ABC", "Upper", kind)).toMatchObject({
            insertText: "ABC",
            title: "Upper",
            kind,
        });
    });

    it("[api:DocumentPasteTriggerKind.Automatic] [api:DocumentPasteTriggerKind.PasteAs] the numbers of the API", () => {
        expect([DocumentPasteTriggerKind.Automatic, DocumentPasteTriggerKind.PasteAs]).toEqual([0, 1]);
    });
});
