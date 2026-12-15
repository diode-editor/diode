import * as fs from "node:fs";
import * as path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
    createExtensionTestHarness,
    extensionFixture,
    type IExtensionHarness,
} from "../../../../../TestUtils/ExtensionTestHarness.ts";
import { type IScriptedSaveDialog, scriptedSaveDialog } from "../../../../../TestUtils/scriptedSaveDialog.ts";
import { Uri } from "../../../../base/common/uri.ts";

const FIXTURE = extensionFixture("test.untitledUri", "opensUntitledUri.cjs");

const execute = <T>(harness: IExtensionHarness, id: string, ...args: unknown[]): Promise<T> =>
    harness.commandRegistry.execute(`test.untitledUri.${id}`, ...args) as Promise<T>;

/** Upstream: saving an untitled buffer from an extension asks Save As (`textFileService.save` → `pickFileToSave`). */
describe("ExtensionHost — untitled save asks Save As (subprocess)", () => {
    let harness: IExtensionHarness;
    let dialog: IScriptedSaveDialog;
    const answers = (...names: string[]): void => {
        dialog.answers.push(...names.map((name) => path.join(harness.tmpDir, name)));
    };

    beforeEach(async () => {
        dialog = scriptedSaveDialog(() => harness.group.getActiveEditor()?.label);
        harness = await createExtensionTestHarness({ extensions: [FIXTURE], fileDialog: dialog });
    });

    afterEach(async () => {
        await harness.dispose();
    });

    function dirtyFile(name: string): string {
        const file = harness.writeFile(name, "file");
        harness.group.openFile(file);
        harness.group.getActiveEditor()!.typeText("X");
        return file;
    }

    function dirtyUntitled(text: string): void {
        harness.group.newUntitled();
        harness.group.getActiveEditor()!.typeText(text);
    }

    it("[api:workspace.saveAll] includeUntitled: files first, then each untitled made active and saved as", async () => {
        dirtyUntitled("one");
        const file = dirtyFile("a.txt");
        answers("one.txt");

        expect(await execute(harness, "saveAll", true)).toBe(true);

        expect(fs.readFileSync(file, "utf8")).toBe("Xfile");
        expect(fs.readFileSync(path.join(harness.tmpDir, "one.txt"), "utf8")).toBe("one");
        expect(dialog.shown).toEqual([
            {
                options: { title: "Save As", defaultUri: Uri.file(path.join(harness.tmpDir, "Untitled-1")) },
                active: "Untitled-1",
            },
        ]);
        const editor = harness.group.getActiveEditor()!;
        expect(editor.uri.toString()).toBe(Uri.file(path.join(harness.tmpDir, "one.txt")).toString());
        expect(editor.isModified).toBe(false);
    });

    it("[api:workspace.saveAll] Escape: false, the next untitled is not asked, the file stays saved", async () => {
        dirtyUntitled("one");
        dirtyUntitled("two");
        const file = dirtyFile("a.txt");

        expect(await execute(harness, "saveAll", true)).toBe(false);

        expect(dialog.shown.map((entry) => entry.active)).toEqual(["Untitled-1"]);
        expect(fs.readFileSync(file, "utf8")).toBe("Xfile");
        expect(harness.group.collectDirty().map((item) => item.name)).toEqual(["Untitled-1", "Untitled-2"]);
    });

    it("[api:workspace.saveAll] an untitled document without a tab is left alone", async () => {
        await execute(harness, "openEmpty", { content: "held" });

        expect(await execute(harness, "saveAll", true)).toBe(true);
        expect(dialog.shown).toEqual([]);
        expect(harness.group.getUntitledModelsWithoutEditor()).toHaveLength(1);
    });

    it("[api:workspace.saveAll] two calls while the dialog is open: one dialog at a time", async () => {
        dirtyUntitled("one");
        answers("one.txt");

        const [first, second] = await Promise.all([
            execute(harness, "saveAll", true),
            execute(harness, "saveAll", true),
        ]);

        expect([first, second]).toEqual([true, true]);
        expect(dialog.shown).toHaveLength(1);
    });

    it("[api:workspace.save] an untitled tab: Save As, the new file's uri; Escape: undefined", async () => {
        dirtyUntitled("one");
        const uri = harness.group.getActiveEditor()!.uri.toString();

        expect(await execute(harness, "workspaceSave", uri)).toBeNull();
        answers("one.txt");
        expect(await execute(harness, "workspaceSave", uri)).toBe(
            Uri.file(path.join(harness.tmpDir, "one.txt")).toString(),
        );
        expect(fs.readFileSync(path.join(harness.tmpDir, "one.txt"), "utf8")).toBe("one");
    });

    it("[api:TextDocument.save] without a tab and a path: Save As, the untitled closes; Escape: false", async () => {
        expect(await execute(harness, "saveShown", "untitled:Untitled-4", false)).toMatchObject({
            saved: false,
            isClosed: false,
        });
        answers("four.txt");
        expect(await execute(harness, "saveShown", "untitled:Untitled-4", false)).toEqual({
            saved: true,
            closedSameDocument: true,
            isDirty: false,
            isClosed: true,
        });
        expect(fs.existsSync(path.join(harness.tmpDir, "four.txt"))).toBe(true);
        expect(harness.group.getUntitledModelsWithoutEditor()).toEqual([]);
        expect(dialog.shown.map((entry) => entry.options?.defaultUri?.fsPath)).toEqual([
            path.join(harness.tmpDir, "Untitled-4"),
            path.join(harness.tmpDir, "Untitled-4"),
        ]);
    });
});
