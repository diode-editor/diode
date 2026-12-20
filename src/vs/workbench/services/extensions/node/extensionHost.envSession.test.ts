import { describe, expect, it, vi } from "vitest";

import { createExtensionTestHarness, extensionFixture } from "../../../../../TestUtils/ExtensionTestHarness.ts";

import { fallbackExtensionHostEnvironment } from "./customers/envCustomer.ts";

interface SessionState {
    readonly pid: number;
    readonly sessionId: string;
    readonly isNewAppInstall: boolean;
    readonly isAppPortable: boolean;
}

async function start(firstSessionDate: string) {
    const harness = await createExtensionTestHarness({
        extensions: [extensionFixture("test.envSession", "envSession.cjs")],
        environment: { ...fallbackExtensionHostEnvironment(), firstSessionDate: () => firstSessionDate },
    });
    const state = async (): Promise<SessionState> =>
        (await harness.commandRegistry.execute("test.envSession.state")) as SessionState;
    return { harness, state };
}

describe("ExtensionHost — env.sessionId, env.isNewAppInstall, env.isAppPortable (subprocess)", () => {
    it("[api:env.sessionId] the id seen in activate() survives a host restart; [api:env.isAppPortable] is false", async () => {
        const { harness, state } = await start(new Date().toUTCString());
        try {
            const before = await state();
            expect(before.sessionId).toMatch(/^[0-9a-f-]{36}\d{13}$/u);
            expect(before.isAppPortable).toBe(false);

            await harness.host.restartForWorkspaceChange();
            await vi.waitFor(async () => {
                expect((await state()).pid).not.toBe(before.pid);
            });
            expect((await state()).sessionId).toBe(before.sessionId);
        } finally {
            await harness.dispose();
        }
    }, 20_000);

    it("[api:env.isNewAppInstall] true in activate() on the first day after the first launch", async () => {
        const { harness, state } = await start(new Date(Date.now() - 60 * 60 * 1000).toUTCString());
        try {
            expect((await state()).isNewAppInstall).toBe(true);
        } finally {
            await harness.dispose();
        }
    }, 20_000);

    it("[api:env.isNewAppInstall] false in activate() when the first launch was more than a day ago", async () => {
        const { harness, state } = await start(new Date(Date.now() - 25 * 60 * 60 * 1000).toUTCString());
        try {
            expect((await state()).isNewAppInstall).toBe(false);
        } finally {
            await harness.dispose();
        }
    }, 20_000);
});
