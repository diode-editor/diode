import type * as nodePath from "node:path";

import { describe, expect, it, vi } from "vitest";

import { ExtensionPaths } from "./extensionPaths.ts";

vi.mock("node:path", async (importOriginal) => (await importOriginal<typeof nodePath>()).win32);

describe("ExtensionPaths on Windows", () => {
    // The catalog says `C:\`, and `Uri.fsPath` of an importing module says `c:\`.
    it.each([
        ["C:\\ext\\foo", "c:\\ext\\foo\\main.js"],
        ["c:\\ext\\foo", "C:\\ext\\foo\\main.js"],
    ])("the case of the drive letter does not matter: %s, %s", (root, file) => {
        const paths = new ExtensionPaths();
        paths.add(root, "pub.foo");
        expect(paths.findByPath(file)).toBe("pub.foo");
    });

    it("the real path is compared the same way, and another drive is another place", () => {
        const paths = new ExtensionPaths({ realpath: () => "D:\\real\\foo" });
        paths.add("C:\\ext\\foo", "pub.foo");
        expect(paths.findByPath("d:\\real\\foo\\main.js")).toBe("pub.foo");
        expect(paths.findByPath("e:\\real\\foo\\main.js")).toBeUndefined();
    });
});
