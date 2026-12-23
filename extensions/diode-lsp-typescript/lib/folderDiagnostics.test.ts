import { describe, expect, it } from "vitest";

import { FolderDiagnostics } from "./folderDiagnostics.ts";

const file = (fsPath: string) => ({ fsPath, toString: () => `file://${fsPath}` });
const A = file("/ws/a/x.ts");
const B = file("/ws/b/x.ts");
const LOOSE = file("/other/x.ts");

describe("FolderDiagnostics", () => {
    it("a removed folder takes the diagnostics of its files away, a returned one gives the last published back", () => {
        const diagnostics = new FolderDiagnostics<typeof A, string>(["/ws/a", "/ws/b"], []);
        expect(diagnostics.publish(A, ["a"])).toEqual(["a"]);
        expect(diagnostics.publish(B, ["b"])).toEqual(["b"]);
        expect(diagnostics.publish(LOOSE, ["loose"])).toEqual(["loose"]);

        expect(diagnostics.setFolders(["/ws/a"])).toEqual([[B, []]]);
        expect(diagnostics.publish(B, ["b", "b2"])).toEqual([]);
        expect(diagnostics.publish(A, ["a2"])).toEqual(["a2"]);
        expect(diagnostics.publish(LOOSE, ["loose"])).toEqual(["loose"]);

        expect(diagnostics.setFolders(["/ws/a", "/ws/b"])).toEqual([[B, ["b", "b2"]]]);
        expect(diagnostics.setFolders(["/ws/a", "/ws/b"])).toEqual([]);
    });

    it("a file closed meanwhile has nothing to hide or to give back", () => {
        const diagnostics = new FolderDiagnostics<typeof A, string>(["/ws/a", "/ws/b"], []);
        diagnostics.publish(B, ["b"]);
        diagnostics.publish(B, []);
        expect(diagnostics.setFolders(["/ws/a"])).toEqual([]);
    });

    it("a removed nested folder: its files are still in the outer one", () => {
        const diagnostics = new FolderDiagnostics<typeof A, string>(["/ws", "/ws/b"], []);
        diagnostics.publish(B, ["b"]);
        expect(diagnostics.setFolders(["/ws"])).toEqual([]);
        expect(diagnostics.publish(B, ["b"])).toEqual(["b"]);
    });

    it("a folder removed before this process is removed as well, one added on the fly is known from then on", () => {
        const diagnostics = new FolderDiagnostics<typeof A, string>(["/ws/b"], ["/ws/a"]);
        expect(diagnostics.publish(A, ["a"])).toEqual([]);
        diagnostics.setFolders(["/ws/b", "/ws/c"]);
        expect(diagnostics.knownFolders).toEqual(["/ws/a", "/ws/b", "/ws/c"]);
    });
});
