import * as path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createTempWorkspace, type ITempWorkspace } from "../../../../../TestUtils/TempWorkspace.ts";
import type { ServiceAccessor } from "../../../../platform/instantiation/common/diContainer.ts";
import type { ILogger } from "../../../../platform/log/common/iLogger.ts";
import { StateFileStore } from "../../../../platform/state/node/stateService.ts";
import {
    type IUserDataProfile,
    profileWorkspaceKeyOf,
} from "../../../../platform/userDataProfile/common/userDataProfile.ts";
import { UserDataProfilesService } from "../../../../platform/userDataProfile/node/userDataProfilesService.ts";
import type { IWorkspaceFileContents } from "../../../../platform/workspace/common/workspaceFile.ts";
import { LifecycleServiceDIToken } from "../../../services/lifecycle/browser/lifecycleService.ts";
import { HostProcessDIToken, type IRelaunchRequest } from "../../../services/lifecycle/common/hostProcess.ts";

import { type IWrappedWorkspaceOpener, UserDataProfileWorkspaceOpener } from "./userDataProfileWorkspaceOpener.ts";

describe("UserDataProfileWorkspaceOpener", () => {
    let ws: ITempWorkspace;
    let profiles: UserDataProfilesService;
    let restarts: (IRelaunchRequest | undefined)[];
    /** Opener calls under the wrapper: `["folder", path]` or `["file", path, contents]`. */
    let opened: unknown[][];
    let logger: ILogger;
    /** The answer about an untitled workspace the window would leave. */
    let mayLeave: boolean;
    let reasons: unknown[];
    /** Farewell: `true` means Cancel in "Save changes?", `"throw"` means the reload path fails. */
    let shutdown: boolean | "throw";
    const contents: IWorkspaceFileContents = { folders: [{ path: "/p", name: "p" }] };

    beforeEach(() => {
        ws = createTempWorkspace({ prefix: "diode-profile-opener-" });
        const userDir = path.join(ws.dir, "User");
        profiles = new UserDataProfilesService({
            profilesHome: path.join(userDir, "profiles"),
            defaultProfileHome: userDir,
            state: new StateFileStore(undefined),
        });
        restarts = [];
        opened = [];
        shutdown = false;
        mayLeave = true;
        reasons = [];
        logger = {
            trace: vi.fn(),
            debug: vi.fn(),
            info: vi.fn(),
            warn: vi.fn(),
            error: vi.fn(),
            isEnabled: () => true,
        };
    });

    afterEach(() => {
        ws.dispose();
    });

    function opener(current: IUserDataProfile): UserDataProfileWorkspaceOpener {
        const inner: IWrappedWorkspaceOpener = {
            setWorkspaceFolder: (dirPath) => {
                opened.push(["folder", dirPath]);
            },
            openWorkspaceFile: (filePath, c) => {
                opened.push(["file", filePath, c]);
            },
            closeWorkspace: () => {
                opened.push(["close"]);
            },
        };
        const services = new Map<unknown, unknown>([
            [
                LifecycleServiceDIToken,
                {
                    requestShutdown: async (onProceed: () => unknown, reason: string) => {
                        reasons.push(reason);
                        if (shutdown === "throw") throw new Error("boom");
                        if (!shutdown) await onProceed();
                    },
                    shutdown: async (_reason: string, then: () => void) => {
                        then();
                    },
                },
            ],
            [
                HostProcessDIToken,
                {
                    exit: () => undefined,
                    restart: (relaunch?: IRelaunchRequest) => {
                        restarts.push(relaunch);
                    },
                },
            ],
        ]);
        const accessor = {
            get(token: unknown) {
                if (services.has(token)) return services.get(token);
                throw new Error("unexpected token");
            },
        } as unknown as ServiceAccessor;
        return new UserDataProfileWorkspaceOpener(inner, profiles, { currentProfile: current }, accessor, logger, {
            leaveWorkspace: () => Promise.resolve(mayLeave),
        });
    }

    const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

    it("folder with another profile — reload into it with the new workspace in the arguments; the window folder does not change", async () => {
        const work = await profiles.createNamedProfile("work");
        const dir = path.join(ws.dir, "proj");
        await profiles.setProfileForWorkspace(profileWorkspaceKeyOf(dir), work);

        void opener(profiles.defaultProfile).setWorkspaceFolder(dir);
        await settle();

        expect(restarts).toEqual([{ profile: "work", workspace: profileWorkspaceKeyOf(dir) }]);
        expect(opened).toEqual([]);
        expect(logger.info).toHaveBeenCalledWith(expect.stringContaining("work"));
    });

    it("folder of the same profile — folder switch as is, without reload", async () => {
        const work = await profiles.createNamedProfile("work");
        const dir = path.join(ws.dir, "proj");
        await profiles.setProfileForWorkspace(profileWorkspaceKeyOf(dir), work);

        void opener(work).setWorkspaceFolder(dir);
        await settle();

        expect(restarts).toEqual([]);
        expect(opened).toEqual([["folder", dir]]);
        expect(logger.info).not.toHaveBeenCalled();
    });

    it("unassociated folder from a named profile — reload into Default", async () => {
        const work = await profiles.createNamedProfile("work");
        const dir = path.join(ws.dir, "proj");

        void opener(work).setWorkspaceFolder(dir);
        await settle();

        expect(restarts).toEqual([{ profile: "Default", workspace: profileWorkspaceKeyOf(dir) }]);
        expect(opened).toEqual([]);
    });

    it(".code-workspace file: the key is the file; other profile — reload, same profile — open as is", async () => {
        const work = await profiles.createNamedProfile("work");
        const file = path.join(ws.dir, "web.code-workspace");
        await profiles.setProfileForWorkspace(profileWorkspaceKeyOf(file), work);

        void opener(profiles.defaultProfile).openWorkspaceFile(file, contents);
        void opener(work).openWorkspaceFile(file, contents);
        await settle();

        expect(restarts).toEqual([{ profile: "work", workspace: profileWorkspaceKeyOf(file) }]);
        expect(opened).toEqual([["file", file, contents]]);
    });

    it("Cancel in 'Save changes?' — the window stays in the previous folder and profile", async () => {
        const work = await profiles.createNamedProfile("work");
        const dir = path.join(ws.dir, "proj");
        await profiles.setProfileForWorkspace(profileWorkspaceKeyOf(dir), work);
        shutdown = true;

        void opener(profiles.defaultProfile).setWorkspaceFolder(dir);
        await settle();

        expect(restarts).toEqual([]);
        expect(opened).toEqual([]);
    });

    it("reload path refusal goes to the log, not to an unhandled promise; the folder does not change", async () => {
        const work = await profiles.createNamedProfile("work");
        const dir = path.join(ws.dir, "proj");
        await profiles.setProfileForWorkspace(profileWorkspaceKeyOf(dir), work);
        shutdown = "throw";

        void opener(profiles.defaultProfile).setWorkspaceFolder(dir);
        await settle();

        expect(restarts).toEqual([]);
        expect(opened).toEqual([]);
        expect(logger.error).toHaveBeenCalledWith(expect.stringContaining("failed"), expect.any(Error));
    });

    it("Close Workspace in a named profile — the empty window keeps the profile, no reload", async () => {
        await opener(await profiles.createNamedProfile("work")).closeWorkspace();
        await settle();

        expect(opened).toEqual([["close"]]);
        expect(restarts).toEqual([]);
    });

    it("the user stays in the untitled workspace — nothing opens nor closes", async () => {
        mayLeave = false;
        const window = opener(profiles.defaultProfile);

        await window.setWorkspaceFolder(path.join(ws.dir, "proj"));
        await window.openWorkspaceFile(path.join(ws.dir, "web.code-workspace"), contents);
        await window.closeWorkspace();

        expect(opened).toEqual([]);
        expect(restarts).toEqual([]);
    });

    it("a reload into another workspace is a load: the shutdown asks about the untitled one, not the opener", async () => {
        const work = await profiles.createNamedProfile("work");
        mayLeave = false;

        await opener(work).setWorkspaceFolder(path.join(ws.dir, "proj"));
        await settle();

        expect(reasons).toEqual(["load"]);
        expect(restarts).toHaveLength(1);
    });
});
