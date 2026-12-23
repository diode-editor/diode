// Debugging in a `.code-workspace` window: a configuration runs in the folder it comes from.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createDebugServiceFixture, type IDebugServiceFixture } from "../../../../../TestUtils/debugServiceFixture.ts";
import {
    NO_DELAY_TIMING,
    registerSyntheticDebugger,
    SYNTHETIC_LAUNCH_CONFIG,
    type SyntheticDebugAdapterFactory,
} from "../../../../../TestUtils/syntheticDebugAdapter.ts";
import { Uri } from "../../../../base/common/uri.ts";
import type { IWorkspaceFolder } from "../../../../platform/workspace/common/iWorkspaceContextService.ts";
import { type ICompound, type IConfig, type IDebugSession, State } from "../common/debug.ts";

const A: IWorkspaceFolder = { uri: Uri.file("/w/a"), name: "a", index: 0 };
const B: IWorkspaceFolder = { uri: Uri.file("/w/b"), name: "backend", index: 1 };

function run(extra: Record<string, unknown> = {}): IConfig {
    return { ...SYNTHETIC_LAUNCH_CONFIG, name: "Run", ...extra };
}

describe("DebugService — several folders", () => {
    let fx: IDebugServiceFixture;
    let factory: SyntheticDebugAdapterFactory;
    let resolvedIn: (string | undefined)[];

    beforeEach(() => {
        const compounds: ICompound[] = [
            { name: "Backend", configurations: [{ name: "Run", folder: "backend" }] },
            { name: "Both", configurations: ["Run", { name: "Run", folder: "backend" }] },
        ];
        fx = createDebugServiceFixture({
            folders: [A, B],
            folderLaunches: [{ configurations: [run()], compounds }, { configurations: [run()] }],
            workspaceLaunch: { compounds: [{ name: "Unclear", configurations: ["Run"] }] },
        });
        factory = registerSyntheticDebugger(fx.service.getAdapterManager(), NO_DELAY_TIMING).factory;
        resolvedIn = [];
        fx.variables = (folder, config) => {
            resolvedIn.push(folder?.name);
            return Promise.resolve(config);
        };
    });

    afterEach(async () => {
        await fx.service.stopSession(undefined);
        for (const adapter of factory.adapters) adapter.dispose();
        fx.service.dispose();
    });

    const launchOf = (folder: IWorkspaceFolder) => fx.service.getConfigurationManager().getLaunch(folder.uri);
    const sessions = (): IDebugSession[] => fx.service.getModel().getSessions();
    const labels = (): string[] => sessions().map((s) => s.getLabel());

    it("the same name starts in each folder; the label names the folder on disk", async () => {
        await fx.service.startDebugging(launchOf(B), "Run");
        await fx.service.startDebugging(launchOf(A), "Run");

        expect(sessions().map((s) => s.root)).toEqual([B, A]);
        expect(resolvedIn).toEqual(["backend", "a"]);
        expect(labels()).toEqual(["Run (b)", "Run (a)"]);
    });

    it("a compound finds a configuration by the name of its folder; an unqualified one in its own launch first", async () => {
        await fx.service.startDebugging(launchOf(A), "Backend");
        expect(labels()).toEqual(["Run (b)"]);

        await fx.service.startDebugging(launchOf(A), "Both");
        expect(labels().sort()).toEqual(["Run (a)", "Run (b)", "Run 2 (b)"]);

        const workspaceFile = fx.service.getConfigurationManager().getLaunches()[2];
        await expect(fx.service.startDebugging(workspaceFile, "Unclear")).rejects.toThrow(
            "There are multiple launch configurations 'Run' in the workspace. Use folder name to qualify the configuration.",
        );
    });

    it("a session goes on when its folder is removed; with one folder left its label is the name alone", async () => {
        await fx.service.startDebugging(launchOf(B), "Run");
        const [session] = sessions();
        await vi.waitFor(() => {
            expect(session.state).toBe(State.Stopped);
        });

        fx.changeFolders([A]);

        expect(launchOf(B)).toBeUndefined();
        expect(sessions()).toEqual([session]);
        expect(session.state).toBe(State.Stopped);
        expect(session.root).toBe(B);
        expect(session.getLabel()).toBe("Run");
    });
});
