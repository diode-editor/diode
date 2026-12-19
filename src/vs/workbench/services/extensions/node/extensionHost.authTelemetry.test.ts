import { describe, expect, it } from "vitest";

import { createAuthenticationTestSink } from "../../../../../TestUtils/authentication.ts";
import { createExtensionTestHarness, extensionFixture } from "../../../../../TestUtils/ExtensionTestHarness.ts";
import { settle } from "../../../../../TestUtils/timing.ts";
import type { IOutputSink } from "../../../../workbench/api/common/iExtensionWindowSinks.ts";

/**
 * The `hashicorp.terraform` shape: `env.createTelemetryLogger` and the sign-in session
 * are requested before the language server starts; without them the whole extension was lost.
 */
describe("ExtensionHost — an extension with telemetry and an auth provider activates fully", () => {
    it("activate() reaches the command; no sessions, a declined sign-in is rejected with a reason, no telemetry is sent", async () => {
        const output: { channel: string; level: string; value: string }[] = [];
        const outputSink: IOutputSink = {
            append: (channel, _label, level, value) => {
                output.push({ channel, level, value });
            },
            show: () => undefined,
            clear: () => undefined,
            hide: () => undefined,
        };
        const auth = createAuthenticationTestSink();
        auth.ui.onPrompt = () => 1;
        const harness = await createExtensionTestHarness({
            extensions: [extensionFixture("test.authTelemetry", "authTelemetryExtension.cjs")],
            outputSink,
            authenticationSink: auth.sink,
        });
        try {
            await settle();
            expect(harness.host.hasExtension("test.authTelemetry")).toBe(true);
            expect(await harness.commandRegistry.execute("test.authTelemetry")).toEqual({
                session: "none",
                usageEnabled: false,
                sent: [],
                login: "User did not consent to login.",
            });
            expect(auth.ui.prompts.map((prompt) => prompt.message)).toEqual([
                "The extension 'test.authTelemetry' wants to sign in using Test Cloud.",
            ]);
            expect(output).toEqual([]);
        } finally {
            await harness.dispose();
        }
    });
});
