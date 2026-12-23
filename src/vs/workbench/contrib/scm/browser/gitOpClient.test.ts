import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CommandRegistryDIToken } from "../../../../platform/commands/common/commandRegistry.ts";
import type { ServiceAccessor } from "../../../../platform/instantiation/common/diContainer.ts";
import { ProgressService, ProgressServiceDIToken } from "../../../../platform/progress/common/progressService.ts";
import { StatusBarServiceDIToken } from "../../../services/statusbar/common/statusBarService.ts";

import { boundToRepository, runGitOp } from "./gitOpClient.ts";
import { ScmRepoStateServiceDIToken } from "./repoStateService.ts";

function makeAccessor(opts: {
    has?: boolean;
    execute?: (id: string, request: unknown) => unknown;
    repository?: { root: string | null };
}): {
    accessor: ServiceAccessor;
    notices: string[];
} {
    const notices: string[] = [];
    const services = new Map<unknown, unknown>([
        [ProgressServiceDIToken, new ProgressService()],
        [ScmRepoStateServiceDIToken, { state: opts.repository }],
        [CommandRegistryDIToken, { has: () => opts.has !== false, execute: opts.execute ?? (() => ({ ok: true })) }],
        [
            StatusBarServiceDIToken,
            {
                addEntry: (entry: { text: string }) => {
                    notices.push(entry.text);
                    return { dispose: () => undefined };
                },
            },
        ],
    ]);
    return {
        accessor: {
            get(token: unknown) {
                if (services.has(token)) return services.get(token);
                throw new Error("unexpected token");
            },
        } as unknown as ServiceAccessor,
        notices,
    };
}

beforeEach(() => {
    vi.useFakeTimers();
});
afterEach(() => {
    vi.useRealTimers();
});

describe("runGitOp", () => {
    it("extension is not active: null without a notice", async () => {
        const { accessor, notices } = makeAccessor({ has: false });
        expect(await runGitOp(accessor, "commit")).toBeNull();
        expect(notices).toEqual([]);
    });

    it("channel rejection and a garbage response give null", async () => {
        const rejected = makeAccessor({ execute: () => Promise.reject(new Error("closed")) });
        expect(await runGitOp(rejected.accessor, "commit")).toBeNull();

        const garbage = makeAccessor({ execute: () => "garbage" });
        expect(await runGitOp(garbage.accessor, "commit")).toBeNull();
    });

    it("operation error gives a notice; silent suppresses it", async () => {
        const failure = { ok: false, kind: "git-error", message: "boom" };
        const loud = makeAccessor({ execute: () => failure });
        expect(await runGitOp(loud.accessor, "commit")).toEqual(failure);
        expect(loud.notices).toEqual(["Git: boom"]);
        vi.runAllTimers(); // disposing the notice does not throw

        const silent = makeAccessor({ execute: () => failure });
        expect(await runGitOp(silent.accessor, "commit", undefined, { silent: true })).toEqual(failure);
        expect(silent.notices).toEqual([]);
    });
});

describe("boundToRepository", () => {
    /** Runs `op` as a command does: started in `from`, answered by the extension when the window is at `to`. */
    async function run(
        from: string | null,
        to: string | null,
        answer: unknown,
    ): Promise<{ result: unknown; request: unknown; notices: string[] }> {
        const repository = { root: from };
        let request: unknown;
        const { accessor, notices } = makeAccessor({
            repository,
            execute: (_id, payload) => {
                request = payload;
                repository.root = to;
                return answer;
            },
        });
        const action = boundToRepository({
            id: "git.test",
            title: "Test",
            run: (services, name) => runGitOp(services, "checkout", { ref: name }, { silent: true }),
        });
        return { result: await action.run(accessor, "main"), request, notices };
    }

    it("sends the repository the command was started in", async () => {
        const { result, request } = await run("/a", "/a", { ok: true });
        expect(request).toEqual({ op: "checkout", params: { ref: "main" }, root: "/a" });
        expect(result).toEqual({ ok: true });
    });

    it("the repository is taken at the start, not when the operation is sent", async () => {
        const repository = { root: "/a" };
        const requests: unknown[] = [];
        const { accessor } = makeAccessor({
            repository,
            execute: (_id, payload) => {
                requests.push(payload);
                return { ok: false, kind: "unavailable", message: "changed" };
            },
        });
        const action = boundToRepository({
            id: "git.test",
            title: "Test",
            async run(services) {
                await Promise.resolve();
                repository.root = "/b";
                await runGitOp(services, "stashClear");
            },
        });
        await action.run(accessor);
        expect(requests).toEqual([expect.objectContaining({ op: "stashClear", root: "/a" })]);
    });

    it.each(["/b", null])("an answer for the repository left for %s goes nowhere", async (to) => {
        expect((await run("/a", to, { ok: true, data: { message: "from a" } })).result).toBeNull();
    });

    it("a failure in the repository left is still told, without the caller's follow-up", async () => {
        const { result, notices } = await run("/a", "/b", { ok: false, kind: "no-upstream", message: "boom" });
        expect(result).toBeNull();
        expect(notices).toEqual(["Git: boom"]);
    });

    it("started before a repository was known, runs in the one that comes", async () => {
        const { result, request } = await run(null, "/a", { ok: true });
        expect(request).toEqual({ op: "checkout", params: { ref: "main" } });
        expect(result).toEqual({ ok: true });
    });
});
