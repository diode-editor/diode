import { describe, expect, it } from "vitest";

import { CommandRegistryDIToken } from "../../../../platform/commands/common/commandRegistry.ts";
import type { ServiceAccessor } from "../../../../platform/instantiation/common/diContainer.ts";
import { ProgressService, ProgressServiceDIToken } from "../../../../platform/progress/common/progressService.ts";

import { ScmRepoStateServiceDIToken } from "./repoStateService.ts";
import { SCM_ACTIONS } from "./scmActions.ts";

/** Commands that mutate via git — they get the busy enablement. */
const MUTATING = [
    "git.stage",
    "git.unstage",
    "git.clean",
    "git.stageAll",
    "git.unstageAll",
    "git.cleanAll",
    "git.commit",
    "git.commitAmend",
    "git.undoCommit",
    "git.pull",
    "git.push",
    "git.sync",
    "git.fetch",
    "git.publish",
    "git.checkout",
    "git.branch",
    "git.merge",
    "git.stash",
    "git.stashPop",
    "scm.graph.refresh",
    "git.refresh",
];

/** Reads need no disabling: a file can be opened even during a commit. */
const READ_ONLY = [
    "scm.action.openFile",
    "scm.action.openChanges",
    "scm.action.viewAsTree",
    "scm.action.viewAsList",
    "workbench.view.scm",
    "git.showOutput",
];

function actionById(id: string): { enablement?: string } | undefined {
    return SCM_ACTIONS.find((action) => action.id === id);
}

describe("SCM commands and busy enablement", () => {
    it("mutating commands are disabled while an operation is running", () => {
        for (const id of MUTATING) {
            const action = actionById(id);
            expect(action, `no command ${id}`).toBeDefined();
            expect(action!.enablement, `${id} has no busy enablement`).toContain("!gitOperationInProgress");
        }
    });

    it("read-only SCM commands stay available", () => {
        for (const id of READ_ONLY) {
            const action = actionById(id);
            expect(action, `no command ${id}`).toBeDefined();
            expect(action!.enablement ?? "").not.toContain("gitOperationInProgress");
        }
    });

    it("a git command is bound to the repository it was started in", async () => {
        const requests: unknown[] = [];
        const services = new Map<unknown, unknown>([
            [ProgressServiceDIToken, new ProgressService()],
            [ScmRepoStateServiceDIToken, { state: { root: "/a" } }],
            [
                CommandRegistryDIToken,
                {
                    has: () => true,
                    execute: (_id: string, request: unknown) => {
                        requests.push(request);
                        return { ok: true };
                    },
                },
            ],
        ]);
        const accessor = { get: (token: unknown) => services.get(token) } as unknown as ServiceAccessor;
        await SCM_ACTIONS.find((action) => action.id === "git.mergeAbort")!.run(accessor);
        expect(requests).toEqual([{ op: "mergeAbort", root: "/a" }]);
    });
});
