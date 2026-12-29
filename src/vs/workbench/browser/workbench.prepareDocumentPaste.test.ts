import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../TestUtils/TempWorkspace.ts";
import { settle } from "../../../TestUtils/timing.ts";
import type { ICancellationToken } from "../../base/common/cancellation.ts";
import { Uri } from "../../base/common/uri.ts";
import { LanguageFeaturesServiceDIToken } from "../../editor/common/services/languageFeatures.ts";
import { ClipboardDIToken } from "../../platform/clipboard/common/iClipboard.ts";

/** Any next copy cancels the one before it (#1532), wherever in Diode's editors it is made. */
describe("Workbench: the next copy cancels prepareDocumentPaste of the previous one", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;
    let tokens: ICancellationToken[];

    beforeEach(async () => {
        tokens = [];
        ws = createTempWorkspace({
            prefix: "diode-prepare-paste-",
            files: { "a.ts": "alpha\n", "b.txt": "beta\n", "c.txt": "gamma\n" },
        });
        h = createAppTestHarness({ workspaceFolder: ws.dir, openFile: ws.path("a.ts") });
        h.container.get(LanguageFeaturesServiceDIToken).documentPasteEditProvider.register(
            { pattern: "**/a.ts" },
            {
                copyMimeTypes: ["application/x-demo"],
                pasteMimeTypes: ["application/x-demo"],
                providedPasteEditKinds: [],
                prepareDocumentPaste: (_request, token) => {
                    tokens.push(token);
                    return new Promise(() => undefined);
                },
                provideDocumentPasteEdits: () => Promise.resolve(null),
            },
        );
        h.workbench.focusEditor();
        h.testApp.sendKey("Ctrl+C");
        await settle();
        expect(tokens.map((token) => token.isCancellationRequested)).toEqual([false]);
    });

    afterEach(() => {
        h.dispose();
        ws.dispose();
    });

    it("a copy in a file no provider prepares", async () => {
        await h.commands.execute("workbench.openFile", ws.path("b.txt"));
        h.workbench.focusEditor();
        await settle();
        h.testApp.sendKey("Ctrl+C");
        await settle();
        expect(await h.container.get(ClipboardDIToken).readText()).toBe("beta\n");
        expect(tokens.map((token) => token.isCancellationRequested)).toEqual([true]);
    });

    it("a copy in a diff editor", async () => {
        await h.commands.execute("vscode.diff", Uri.file(ws.path("b.txt")), Uri.file(ws.path("c.txt")), "DIFF");
        h.workbench.focusEditor();
        await settle();
        h.testApp.sendKey("Ctrl+C");
        await settle();
        expect(await h.container.get(ClipboardDIToken).readText()).toBe("gamma\n");
        expect(tokens.map((token) => token.isCancellationRequested)).toEqual([true]);
    });
});
