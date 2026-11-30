import { describe, expect, it } from "vitest";

import { createExtensionTestHarness, type IExtensionHarness } from "../../../../../TestUtils/ExtensionTestHarness.ts";

import type { IExtensionRegistration } from "./iExtensionEntry.ts";

function inMemory(id: string, source: string, activationEvents: readonly string[]): IExtensionRegistration {
    return {
        id,
        manifest: { name: id, publisher: "test", version: "0.0.1" },
        source,
        filename: `/builtins/${id}/extension.cjs`,
        activationEvents: [...activationEvents],
    };
}

/** Counts its activations in a global shared by the extension process. */
const SLEEPING = inMemory(
    "test.sleeping",
    [
        "const vscode = require('vscode');",
        "exports.activate = function (context) {",
        "    globalThis.__sleepingActivations = (globalThis.__sleepingActivations || 0) + 1;",
        "    context.subscriptions.push(vscode.commands.registerCommand('test.sleeping.ping', () => 'pong'));",
        "    return { activations: globalThis.__sleepingActivations };",
        "};",
    ].join("\n"),
    ["onCommand:test.sleeping.ping"],
);

/** Drives the API from another extension, active from the start. */
const DRIVER = inMemory(
    "test.driver",
    [
        "const vscode = require('vscode');",
        "exports.activate = function (context) {",
        "    const reg = (id, fn) => context.subscriptions.push(vscode.commands.registerCommand(id, fn));",
        "    reg('test.driver.activateTwice', async (id) => {",
        "        const ext = vscode.extensions.getExtension(id);",
        "        await Promise.all([ext.activate(), ext.activate()]);",
        "        return globalThis.__sleepingActivations;",
        "    });",
        "    reg('test.driver.activate', async (id) => {",
        "        const ext = vscode.extensions.getExtension(id);",
        "        if (ext === undefined) return { found: false };",
        "        const value = await ext.activate();",
        "        return { found: true, value, isActive: ext.isActive };",
        "    });",
        "    reg('test.driver.count', () => globalThis.__sleepingActivations || 0);",
        "};",
    ].join("\n"),
    ["*"],
);

/** Like MDX: its own activate() wakes a neighbour through the API and waits for it. */
const WAKER = inMemory(
    "test.waker",
    [
        "const vscode = require('vscode');",
        "exports.activate = async function () {",
        "    const neighbour = await vscode.extensions.getExtension('test.sleeping').activate();",
        "    return { neighbour };",
        "};",
    ].join("\n"),
    ["onCommand:test.waker.never"],
);

async function withHarness(
    extensions: readonly IExtensionRegistration[],
    run: (harness: IExtensionHarness) => Promise<void>,
): Promise<void> {
    const harness = await createExtensionTestHarness({ extensions });
    try {
        await run(harness);
    } finally {
        await harness.dispose();
    }
}

describe("ExtensionHost — Extension.activate() from the API", () => {
    it("two concurrent activate() calls on a dormant extension run its activate() once", async () => {
        await withHarness([DRIVER, SLEEPING], async (harness) => {
            expect(await harness.commandRegistry.execute("test.driver.activateTwice", "test.sleeping")).toBe(1);
        });
    });

    it("an id in another case (getExtension is case-insensitive) still activates the extension", async () => {
        await withHarness([DRIVER, SLEEPING], async (harness) => {
            expect(await harness.commandRegistry.execute("test.driver.activate", "Test.Sleeping")).toEqual({
                found: true,
                value: { activations: 1 },
                isActive: true,
            });
        });
    });

    it("the activation event after an API activation does not activate the extension again", async () => {
        await withHarness([DRIVER, SLEEPING], async (harness) => {
            await harness.commandRegistry.execute("test.driver.activate", "test.sleeping");
            expect(await harness.commandRegistry.execute("test.sleeping.ping")).toBe("pong");
            expect(await harness.commandRegistry.execute("test.driver.count")).toBe(1);
        });
    });

    it("an extension whose activate() waits for a dormant neighbour's activate() gets its exports", async () => {
        await withHarness([DRIVER, SLEEPING, WAKER], async (harness) => {
            expect(await harness.commandRegistry.execute("test.driver.activate", "test.waker")).toEqual({
                found: true,
                value: { neighbour: { activations: 1 } },
                isActive: true,
            });
        });
    });
});
