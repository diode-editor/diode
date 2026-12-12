import { describe, expect, it } from "vitest";

import { marshalUris, reviveMarshalledUris } from "./marshalling.ts";
import { Uri } from "./uri.ts";

const FILE = Uri.file("/w/notes.txt");

describe("marshalUris / reviveMarshalledUris", () => {
    it("a Uri in an argument crosses a structured clone and comes back a Uri, at any depth", () => {
        const arg = { lineNumber: 3, uri: FILE, nested: [{ target: Uri.parse("untitled:Untitled-1") }], label: "x" };

        const sent = structuredClone(marshalUris(arg));
        expect((sent as { uri: unknown }).uri).toEqual({ $mid: 1, scheme: "file", path: "/w/notes.txt" });
        const revived = reviveMarshalledUris(sent) as typeof arg;

        expect(revived.uri).toBeInstanceOf(Uri);
        expect(revived.uri.fsPath).toBe("/w/notes.txt");
        expect(revived.uri.toString()).toBe(FILE.toString());
        expect(revived.nested[0].target).toBeInstanceOf(Uri);
        expect(revived.nested[0].target.toString()).toBe("untitled:Untitled-1");
        expect(revived.lineNumber).toBe(3);
        expect(revived.label).toBe("x");
    });

    it("a Uri on its own and in an array", () => {
        expect(reviveMarshalledUris(structuredClone(marshalUris(FILE)))).toBeInstanceOf(Uri);
        const [uri] = reviveMarshalledUris(structuredClone(marshalUris([FILE]))) as Uri[];
        expect(uri.toString()).toBe(FILE.toString());
    });

    it("the rest is kept: primitives, class instances, objects without the tag; plain objects are copied", () => {
        const date = new Date(0);
        const plain = { a: 1, b: { $mid: 2 } };
        for (const value of [undefined, null, 4, "file:///x", date]) {
            expect(marshalUris(value)).toBe(value);
            expect(reviveMarshalledUris(value)).toBe(value);
        }
        const revived = reviveMarshalledUris(plain);
        expect(revived).toEqual(plain);
        expect(revived).not.toBe(plain);
        expect(marshalUris({ inner: date })).toEqual({ inner: date });
        // A Uri passed in-process is not touched.
        expect(reviveMarshalledUris(FILE)).toBe(FILE);
    });

    it("a shared object and a cycle are copied once, the cycle kept", () => {
        const shared = { uri: FILE };
        const cyclic: { self?: unknown; a: typeof shared; b: typeof shared } = { a: shared, b: shared };
        cyclic.self = cyclic;

        const sent = structuredClone(marshalUris(cyclic)) as typeof cyclic;
        expect(sent.self).toBe(sent);
        expect(sent.a).toBe(sent.b);
        const revived = reviveMarshalledUris(sent) as typeof cyclic;

        expect(revived.self).toBe(revived);
        expect(revived.a).toBe(revived.b);
        expect(revived.a.uri).toBeInstanceOf(Uri);
    });
    it("an array holding itself is one copy holding itself", () => {
        const cyclic: unknown[] = [FILE];
        cyclic.push(cyclic);

        const revived = reviveMarshalledUris(structuredClone(marshalUris(cyclic))) as unknown[];

        expect(revived[1]).toBe(revived);
        expect(revived[0]).toBeInstanceOf(Uri);
    });
});
