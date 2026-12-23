import { Emitter } from "../../../../base/common/event.ts";
import { Disposable, type IDisposable } from "../../../../base/common/lifecycle.ts";
import type { CommandRegistry } from "../../../../platform/commands/common/commandRegistry.ts";
import { CommandRegistryDIToken } from "../../../../platform/commands/common/commandRegistry.ts";
import type { ContextKeyService } from "../../../../platform/contextkey/common/contextKeyService.ts";
import { ContextKeyServiceDIToken } from "../../../../platform/contextkey/common/contextKeyService.ts";
import { token } from "../../../../platform/instantiation/common/diContainer.ts";

export const PUBLISH_REPO_STATE_COMMAND = "diode.scm.publishRepoState";

export type ScmRepoOpState = "idle" | "merging" | "rebasing" | "cherry-picking";

export interface IScmRepoState {
    /** `null` without a repository. */
    readonly root: string | null;
    readonly branch: string | null;
    readonly detached: boolean;
    readonly upstream: string | null;
    readonly ahead: number;
    readonly behind: number;
    readonly remotes: readonly string[];
    readonly state: ScmRepoOpState;
}

/** No repository, or the extension has not published yet. */
const NO_REPO: IScmRepoState = {
    root: null,
    branch: null,
    detached: false,
    upstream: null,
    ahead: 0,
    behind: 0,
    remotes: [],
    state: "idle",
};

const OP_STATES: readonly ScmRepoOpState[] = ["idle", "merging", "rebasing", "cherry-picking"];

export const ScmRepoStateServiceDIToken = token<ScmRepoStateService>("ScmRepoStateService");

/** Same pattern as {@link ScmChangesService}; sync/branch/stash commands depend on the derived when-keys. */
export class ScmRepoStateService extends Disposable {
    public static dependencies = [CommandRegistryDIToken, ContextKeyServiceDIToken] as const;

    private repoState: IScmRepoState = NO_REPO;
    private signature = JSON.stringify(null);
    private readonly onDidChangeStateEmitter = this.register(new Emitter<void>());

    public constructor(
        commands: CommandRegistry,
        private readonly contextKeys: ContextKeyService,
    ) {
        super();
        this.applyContextKeys();
        this.register(
            commands.register(PUBLISH_REPO_STATE_COMMAND, (payload) => {
                this.publish(payload);
            }),
        );
    }

    public get state(): IScmRepoState {
        return this.repoState;
    }

    /** The extension is active and a repository exists. */
    public get hasRepository(): boolean {
        return this.repoState.root !== null;
    }

    public readonly onDidChangeState = this.onDidChangeStateEmitter.event;

    /** `null`: the window has no repository any more. */
    private publish(payload: unknown): void {
        const parsed = parseRepoState(payload);
        if (parsed === null && payload !== null) return;
        const signature = JSON.stringify(parsed);
        if (signature === this.signature) return;
        this.signature = signature;
        this.repoState = parsed ?? NO_REPO;
        this.applyContextKeys();
        this.onDidChangeStateEmitter.fire();
    }

    private applyContextKeys(): void {
        this.contextKeys.set("gitHasRepo", this.hasRepository);
        this.contextKeys.set("gitHasRemotes", this.repoState.remotes.length > 0);
        this.contextKeys.set("gitHasUpstream", this.repoState.upstream !== null);
        this.contextKeys.set("gitMerging", this.repoState.state === "merging");
        this.contextKeys.set("gitRebasing", this.repoState.state === "rebasing");
        this.contextKeys.set("gitDetached", this.repoState.detached);
    }
}

/** Unrecognized payload yields null: the snapshot is left untouched. */
function parseRepoState(payload: unknown): IScmRepoState | null {
    if (typeof payload !== "object" || payload === null) return null;
    const raw = payload as Record<string, unknown>;
    if (typeof raw.root !== "string") return null;
    if (raw.branch !== null && typeof raw.branch !== "string") return null;
    if (raw.upstream !== null && typeof raw.upstream !== "string") return null;
    if (typeof raw.detached !== "boolean") return null;
    if (typeof raw.ahead !== "number" || typeof raw.behind !== "number") return null;
    if (!Array.isArray(raw.remotes) || !raw.remotes.every((r): r is string => typeof r === "string")) return null;
    if (!OP_STATES.includes(raw.state as ScmRepoOpState)) return null;
    return {
        root: raw.root,
        branch: raw.branch,
        detached: raw.detached,
        upstream: raw.upstream,
        ahead: raw.ahead,
        behind: raw.behind,
        remotes: raw.remotes,
        state: raw.state as ScmRepoOpState,
    };
}
