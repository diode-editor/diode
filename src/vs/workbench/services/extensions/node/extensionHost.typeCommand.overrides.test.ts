import { afterEach, describe, expect, it } from "vitest";

import {
    createExtensionTestHarness,
    extensionFixture,
    type IExtensionHarness,
} from "../../../../../TestUtils/ExtensionTestHarness.ts";
import { settle } from "../../../../../TestUtils/timing.ts";
import { registerTypeActions } from "../../../../../TestUtils/typeActions.ts";

const FIXTURE = extensionFixture("test.typeCommandTwoOverrides", "typeCommandTwoOverrides.cjs");

describe("ExtensionHost — two overrides of the type command (subprocess)", () => {
    let harness: IExtensionHarness;

    afterEach(async () => {
        await harness.dispose();
    });

    it("[api:commands.registerCommand] disposing the second override leaves the first one in place", async () => {
        harness = await createExtensionTestHarness({
            initialFile: { name: "doc.txt", content: "ab" },
            extensions: [FIXTURE],
        });
        registerTypeActions(harness);
        const commandRegistry = harness.commandRegistry;
        await settle();

        const execute = (id: string, ...args: unknown[]): Promise<unknown> =>
            Promise.resolve(commandRegistry.execute(`test.twoOverrides.${id}`, ...args));

        await execute("register", "first");
        await execute("register", "second");
        await execute("dispose", "second");
        await execute("exec", "x");

        // The first override still owns `type`: the text reaches it and not the document.
        expect(await execute("received")).toEqual(["first:x"]);
        expect(harness.group.getActiveEditor()?.getText()).toBe("ab");
    });
});
