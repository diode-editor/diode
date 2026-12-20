import { describe, expect, it, vi } from "vitest";

import { createExtensionTestHarness, extensionFixture } from "../../../../../TestUtils/ExtensionTestHarness.ts";

import { fallbackExtensionHostEnvironment } from "./customers/envCustomer.ts";

interface SessionState {
    readonly pid: number;
    readonly sessionId: string;
    readonly isNewAppInstall: boolean;
    readonly isAppPortable: boolean;
}

async function start() {
    const harness = await createExtensionTestHarness({
        extensions: [extensionFixture("test.envSession", "envSession.cjs")],
        environment: { ...fallbackExtensionHostEnvironment(), firstSessionDate: () => new Date().toUTCString() },
    });
    const state = async (): Promise<SessionState> =>
        (await harness.commandRegistry.execute("test.envSession.state")) as SessionState;
    return { harness, state };
}

describe("ExtensionHost — env.sessionId, env.isNewAppInstall, env.isAppPortable (subprocess)", () => {
    it("[api:env.sessionId] the id seen in activate() survives a host restart; [api:env.isNewAppInstall] [api:env.isAppPortable] are read there", async () => {
        const { harness, state } = await start();
        try {
            const before = await state();
            expect(before.sessionId).toMatch(/^[0-9a-f-]{36}\d{13}$/u);
            expect(before.isAppPortable).toBe(false);
            expect(before.isNewAppInstall).toBe(true);

            await harness.host.restartForWorkspaceChange();
            await vi.waitFor(async () => {
                expect((await state()).pid).not.toBe(before.pid);
            });
            expect((await state()).sessionId).toBe(before.sessionId);
        } finally {
            await harness.dispose();
        }
    }, 20_000);
});
