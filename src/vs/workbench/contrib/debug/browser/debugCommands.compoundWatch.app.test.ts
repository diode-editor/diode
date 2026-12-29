// The whole workbench over real `.diode/launch.json` and `.diode/tasks.json`: a compound whose configurations share a
// watch task as their `preLaunchTask`. The watcher is not running yet, F5 runs it once for both.

import { Size } from "@tuidom/core/common/geometryPromitives";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../../../TestUtils/AppTestHarness.ts";
import type { FakeTerminalSurface } from "../../../../../TestUtils/FakeTerminalSurface.ts";
import {
    NO_DELAY_TIMING,
    registerSyntheticDebugger,
    SYNTHETIC_LAUNCH_CONFIG,
    type SyntheticDebugAdapterFactory,
} from "../../../../../TestUtils/syntheticDebugAdapter.ts";
import { tasksJsonOf } from "../../../../../TestUtils/taskServiceHarness.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../../../TestUtils/TempWorkspace.ts";
import { settle } from "../../../../../TestUtils/timing.ts";
import type { IDisposable } from "../../../../base/common/lifecycle.ts";
import { loadConfiguration } from "../../../../platform/configuration/node/configurationService.ts";
import { resolveUserDataPaths } from "../../../../platform/environment/node/userDataPaths.ts";
import { TerminalServiceDIToken } from "../../terminal/browser/terminalService.ts";

import { DebugServiceDIToken } from "./debugService.ts";

const background = { beginsPattern: "^begin$", endsPattern: "^end$" };

describe("a compound over a watch task that is not running yet", () => {
    let ws: ITempWorkspace;
    let userData: ITempWorkspace;
    let h: IAppHarness;
    let registration: IDisposable & { factory: SyntheticDebugAdapterFactory };

    afterEach(async () => {
        await h.container.get(DebugServiceDIToken).stopSession(undefined);
        registration.factory.adapters.forEach((a) => {
            a.dispose();
        });
        registration.dispose();
        h.dispose();
        ws.dispose();
        userData.dispose();
    });

    it.each([
        ["the first line begins the cycle", background, ["begin"]],
        ["the matcher is active on start", { ...background, activeOnStart: true }, []],
    ])("no session starts before the end of the first cycle: %s", async (_name, matcher, firstLines) => {
        const watch = {
            label: "watch",
            type: "shell",
            command: "watcher",
            isBackground: true,
            problemMatcher: {
                owner: "watch",
                pattern: { regexp: "^(\\S+):(\\d+) (.*)$", file: 1, line: 2, message: 3 },
                background: matcher,
            },
        };
        const configuration = { ...SYNTHETIC_LAUNCH_CONFIG, preLaunchTask: "watch" };
        ws = createTempWorkspace({
            prefix: "diode-compound-watch-",
            files: {
                ".diode/tasks.json": tasksJsonOf([watch]),
                ".diode/launch.json": JSON.stringify({
                    version: "0.2.0",
                    configurations: [
                        { ...configuration, name: "Client" },
                        { ...configuration, name: "Server" },
                    ],
                    compounds: [{ name: "Both", configurations: ["Client", "Server"] }],
                }),
            },
        });
        userData = createTempWorkspace({ prefix: "diode-compound-watch-user-" });
        const configurationService = await loadConfiguration(
            resolveUserDataPaths({ homedir: "/never", userDataDir: userData.dir }),
            undefined,
            undefined,
            undefined,
            { folders: [ws.dir] },
        );
        h = createAppTestHarness({ workspaceFolder: ws.dir, size: new Size(120, 30), configurationService });
        await h.workbench.activate();
        const debug = h.container.get(DebugServiceDIToken);
        registration = registerSyntheticDebugger(debug.getAdapterManager(), NO_DELAY_TIMING);
        const terminals = h.container.get(TerminalServiceDIToken);
        const started = (): string[] =>
            debug
                .getModel()
                .getSessions()
                .map((s) => s.configuration.name)
                .sort();
        await debug.getConfigurationManager().selectConfiguration(undefined, "Both");

        h.testApp.sendKey("F5");
        await vi.waitFor(() => {
            expect(terminals.getInstances()).toHaveLength(1);
        });
        await settle();
        const watcher = terminals.getInstances()[0].session as FakeTerminalSurface;
        if (firstLines.length > 0) watcher.emitLines(...firstLines);
        await settle();
        expect(started()).toEqual([]);

        watcher.emitLines("end");
        await vi.waitFor(() => {
            expect(started()).toEqual(["Client", "Server"]);
        });
        expect(terminals.getInstances()).toHaveLength(1);
    });
});
