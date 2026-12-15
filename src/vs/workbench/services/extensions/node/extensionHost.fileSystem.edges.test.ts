import { describe, expect, it } from "vitest";

import { createExtensionTestHarness, extensionFixture } from "../../../../../TestUtils/ExtensionTestHarness.ts";

interface Seen {
    readonly isFileSystemError: boolean;
    readonly code: string;
    readonly message: string;
}

describe("ExtensionHost — workspace.fs errors on an extension's provider scheme (#1406)", () => {
    it("the extension catches a vscode.FileSystemError with the mapped code and message", async () => {
        const harness = await createExtensionTestHarness({
            extensions: [extensionFixture("diode.failfs", "providesFailingFs.cjs")],
        });
        try {
            await harness.flushRpc(6);
            const seen = (await harness.commandRegistry.execute("failfs.probe")) as Record<string, Seen>;
            const brief = (s: Seen | undefined, text: string) => [
                s?.isFileSystemError,
                s?.code,
                s?.message.includes(text),
            ];
            expect(brief(seen.stat, "plain stat")).toEqual([true, "Unknown", true]);
            expect(brief(seen.readDirectory, "named readDirectory")).toEqual([true, "FileNotFound", true]);
            expect(brief(seen.deleteToTrash, "via trash because provider does not support it.")).toEqual([
                true,
                "Unknown",
                true,
            ]);
            expect(brief(seen.readFile, "own readFile")).toEqual([true, "NoPermissions", true]);
        } finally {
            await harness.dispose();
        }
    });
});
