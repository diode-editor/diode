import { describe, expect, it } from "vitest";

import { InMemoryClipboardMetadataManager } from "./clipboardMetadata.ts";

describe("InMemoryClipboardMetadataManager", () => {
    it("returns metadata only on an exact match with the last write", () => {
        const manager = new InMemoryClipboardMetadataManager();
        manager.set("line\n", { id: "1", isFromEmptySelection: true });

        expect(manager.get("line\n")).toEqual({ id: "1", isFromEmptySelection: true });
        // The clipboard changed externally: the metadata silently goes stale, otherwise foreign
        // text would be pasted "as a line" based on the previous copy.
        expect(manager.get("other")).toBeNull();
    });

    it("line breaks do not matter: a terminal gives the text back with its own", () => {
        const manager = new InMemoryClipboardMetadataManager();
        const metadata = { id: "1", isFromEmptySelection: false };
        manager.set("a\r\nb\nc", metadata);
        for (const text of ["a\nb\nc", "a\rb\rc", "a\r\nb\r\nc"]) expect(manager.get(text)).toBe(metadata);
        expect(manager.get("a\n\nb\nc")).toBeNull();
        expect(manager.get("abc")).toBeNull();
    });

    it("there is no metadata before the first write", () => {
        expect(new InMemoryClipboardMetadataManager().get("anything")).toBeNull();
        expect(new InMemoryClipboardMetadataManager().get("")).toBeNull();
    });

    it("a new write replaces the previous one", () => {
        const manager = new InMemoryClipboardMetadataManager();
        manager.set("a", { id: "1", isFromEmptySelection: true });
        manager.set("b", { id: "1", isFromEmptySelection: false });
        expect(manager.get("a")).toBeNull();
        expect(manager.get("b")).toEqual({ id: "1", isFromEmptySelection: false });
    });
});
