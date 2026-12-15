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

const FIXTURE = extensionFixture("test.untitledEdges", "savesUntitledEdges.cjs");

const execute = <T>(harness: IExtensionHarness, id: string, ...args: unknown[]): Promise<T> =>
    harness.commandRegistry.execute(`test.untitledEdges.${id}`, ...args) as Promise<T>;

/** Edges of saving untitled buffers from an extension (Save As through a scripted dialog). */
describe("ExtensionHost — untitled save edges (subprocess)", () => {
    let harness: IExtensionHarness;
    let dialog: IScriptedSaveDialog;
    const target = (name: string): string => path.join(harness.tmpDir, name);

    beforeEach(async () => {
        dialog = scriptedSaveDialog(() => harness.group.getActiveEditor()?.label);
        harness = await createExtensionTestHarness({ extensions: [FIXTURE], fileDialog: dialog });
    });

    afterEach(async () => {
        await harness.dispose();
    });

    function dirtyUntitled(text: string): void {
        harness.group.newUntitled();
        harness.group.getActiveEditor()!.typeText(text);
    }

    it("[api:workspace.saveAll] two untitled answered: both written, each in front before its dialog", async () => {
        dirtyUntitled("one");
        dirtyUntitled("two");
        dialog.answers.push(target("one.txt"), target("two.txt"));

        expect(await execute(harness, "saveAll", true)).toBe(true);

        expect(dialog.shown.map((entry) => entry.active)).toEqual(["Untitled-1", "Untitled-2"]);
        expect(fs.readFileSync(target("one.txt"), "utf8")).toBe("one");
        expect(fs.readFileSync(target("two.txt"), "utf8")).toBe("two");
        expect(harness.group.collectDirty()).toEqual([]);
    });

    it("[api:workspace.saveAll] an untitled tab that was never typed in asks nothing", async () => {
        harness.group.newUntitled();

        expect(await execute(harness, "saveAll", true)).toBe(true);
        expect(dialog.shown).toEqual([]);
    });

    it("[api:workspace.saveAll] includeUntitled false still asks nothing", async () => {
        dirtyUntitled("one");

        await execute(harness, "saveAll", false);
        expect(dialog.shown).toEqual([]);
        expect(harness.group.collectDirty().map((item) => item.name)).toEqual(["Untitled-1"]);
    });

    it("[api:workspace.saveAll] a write that fails gives false and the host keeps working", async () => {
        dirtyUntitled("one");
        dialog.answers.push(path.join(harness.tmpDir, "missing-dir", "nested", "one.txt"));
        fs.writeFileSync(path.join(harness.tmpDir, "missing-dir"), "a file, not a folder");

        expect(await execute(harness, "saveAll", true)).toBe(false);
        expect(harness.group.collectDirty().map((item) => item.name)).toEqual(["Untitled-1"]);

        dialog.answers.push(target("one.txt"));
        expect(await execute(harness, "saveAll", true)).toBe(true);
        expect(fs.readFileSync(target("one.txt"), "utf8")).toBe("one");
    });

    it("[api:workspace.saveAll] two calls, the first cancelled: the second asks again", async () => {
        dirtyUntitled("one");
        dialog.answers.push(undefined, target("one.txt"));

        const results = await Promise.all([execute(harness, "saveAll", true), execute(harness, "saveAll", true)]);

        expect(results).toEqual([false, true]);
        expect(dialog.shown).toHaveLength(2);
        expect(fs.readFileSync(target("one.txt"), "utf8")).toBe("one");
    });

    it("[api:workspace.saveAll] unicode text and file name round-trip", async () => {
        dirtyUntitled("Привет 🌍");
        dialog.answers.push(target("заметка 📝.txt"));

        expect(await execute(harness, "saveAll", true)).toBe(true);
        expect(fs.readFileSync(target("заметка 📝.txt"), "utf8")).toBe("Привет 🌍");
        expect(harness.group.getActiveEditor()!.label).toBe("заметка 📝.txt");
    });

    it("[api:TextDocument.save] an untitled tab: the tab becomes the file, the extension sees it", async () => {
        dirtyUntitled("one");
        dialog.answers.push(target("one.txt"));
        const file = Uri.file(target("one.txt")).toString();

        const outcome = await execute<{
            result: boolean;
            saved: string[];
            opened: string[];
            isClosed: boolean;
            active: string | null;
        }>(harness, "saveActive");

        expect(outcome.result).toBe(true);
        expect(outcome.isClosed).toBe(true);
        expect(outcome.opened).toContain(file);
        expect(fs.readFileSync(target("one.txt"), "utf8")).toBe("one");
        expect(harness.group.getActiveEditor()!.uri.toString()).toBe(file);
        expect(harness.group.getActiveEditor()!.isModified).toBe(false);
    });

    it("[api:workspace.save] an untitled tab: the active editor is the new file afterwards", async () => {
        dirtyUntitled("one");
        dialog.answers.push(target("one.txt"));
        const file = Uri.file(target("one.txt")).toString();

        const outcome = await execute<{ result: string | null; active: string | null }>(harness, "workspaceSaveActive");

        expect(outcome.result).toBe(file);
        await harness.flushRpc();
        expect(harness.group.getActiveEditor()!.uri.toString()).toBe(file);
        expect(harness.group.getEditors().map((editor) => editor.label)).toEqual(["one.txt"]);
    });

    it("[api:workspace.save] a background untitled tab is brought to the front before its dialog", async () => {
        dirtyUntitled("one");
        const first = harness.group.getActiveEditor()!.uri.toString();
        dirtyUntitled("two");
        dialog.answers.push(target("one.txt"));

        const outcome = await execute<{ result: string | null }>(harness, "workspaceSaveActive", first);

        expect(outcome.result).toBe(Uri.file(target("one.txt")).toString());
        expect(dialog.shown.map((entry) => entry.active)).toEqual(["Untitled-1"]);
        expect(harness.group.collectDirty().map((item) => item.name)).toEqual(["Untitled-2"]);
    });

    it("[api:workspace.saveAll] an untitled with an associated path is written without a dialog, the other asks", async () => {
        await execute(harness, "openAssociated", target("assoc.txt"), "assoc");
        dirtyUntitled("plain");
        dialog.answers.push(target("plain.txt"));

        expect(await execute(harness, "saveAll", true)).toBe(true);

        expect(fs.readFileSync(target("assoc.txt"), "utf8")).toBe("assoc");
        expect(fs.readFileSync(target("plain.txt"), "utf8")).toBe("plain");
        expect(dialog.shown).toHaveLength(1);
        expect(harness.group.collectDirty()).toEqual([]);
    });
});
