import type { ICancellationToken } from "../vs/base/common/cancellation.ts";
import type { ILogger } from "../vs/platform/log/common/iLogger.ts";
import { NULL_LOGGER } from "../vs/platform/log/common/nullLogService.ts";
import type { IStateDescriptor, IStateStore } from "../vs/platform/state/common/iStateService.ts";
import {
    type IAuthenticationPick,
    type IAuthenticationPrompt,
    type IAuthenticationUi,
    MainThreadAuthentication,
} from "../vs/workbench/api/browser/mainThreadAuthentication.ts";
import { AuthenticationAccessService } from "../vs/workbench/services/authentication/common/authenticationAccessService.ts";
import { AuthenticationRequestsService } from "../vs/workbench/services/authentication/common/authenticationRequestsService.ts";
import { AuthenticationService } from "../vs/workbench/services/authentication/common/authenticationService.ts";
import { AuthenticationUsageService } from "../vs/workbench/services/authentication/common/authenticationUsageService.ts";

/** Scope-aware, like the real service: `workspace` and `application` entries with one key don't collide. */
export interface IScopedStateStore extends IStateStore {
    readonly values: Map<string, unknown>;
    /** A fresh `workspace` scope, as opening another folder. */
    clearWorkspace(): void;
}

export function scopedStateStore(): IScopedStateStore {
    const values = new Map<string, unknown>();
    const id = (descriptor: IStateDescriptor<unknown>): string => `${descriptor.scope}:${descriptor.key}`;
    return {
        values,
        get: <T>(descriptor: IStateDescriptor<T>): T =>
            values.has(id(descriptor)) ? (structuredClone(values.get(id(descriptor))) as T) : descriptor.default,
        store: <T>(descriptor: IStateDescriptor<T>, value: T): void => {
            values.set(id(descriptor), structuredClone(value));
        },
        remove: <T>(descriptor: IStateDescriptor<T>): void => {
            values.delete(id(descriptor));
        },
        clearWorkspace: (): void => {
            for (const key of [...values.keys()]) if (key.startsWith("workspace:")) values.delete(key);
        },
    };
}

type Answer<T> = (request: T, token: ICancellationToken) => number | undefined | Promise<number | undefined>;

/**
 * Records every prompt and pick; answers come from `onPrompt`/`onPick` (by default: the first button, Escape on a
 * pick). An answer that never settles stays open until the token is cancelled, as the real dialog does.
 */
export class FakeAuthenticationUi implements IAuthenticationUi {
    public readonly prompts: IAuthenticationPrompt[] = [];
    public readonly picks: IAuthenticationPick[] = [];
    public readonly opened: string[] = [];
    public onPrompt: Answer<IAuthenticationPrompt> = () => 0;
    public onPick: Answer<IAuthenticationPick> = () => undefined;

    public prompt(prompt: IAuthenticationPrompt, token: ICancellationToken): Promise<number | undefined> {
        this.prompts.push(prompt);
        return this.answer(this.onPrompt(prompt, token), token);
    }

    public pick(pick: IAuthenticationPick, token: ICancellationToken): Promise<number | undefined> {
        this.picks.push(pick);
        return this.answer(this.onPick(pick, token), token);
    }

    public openExternal(url: string): void {
        this.opened.push(url);
    }

    private answer(
        answer: number | undefined | Promise<number | undefined>,
        token: ICancellationToken,
    ): Promise<number | undefined> {
        return new Promise((resolve) => {
            const subscription = token.onCancellationRequested(() => {
                resolve(undefined);
            });
            void Promise.resolve(answer).then((value) => {
                subscription.dispose();
                resolve(value);
            });
        });
    }
}

/** Never settles: the dialog stays open. */
export function openForever(): Promise<number | undefined> {
    return new Promise(() => undefined);
}

export interface IAuthenticationTestSink {
    readonly service: AuthenticationService;
    readonly access: AuthenticationAccessService;
    readonly usage: AuthenticationUsageService;
    readonly requests: AuthenticationRequestsService;
    readonly sink: MainThreadAuthentication;
    readonly ui: FakeAuthenticationUi;
    readonly state: IScopedStateStore;
}

/** The production sink over a fake UI and an in-memory state; `state` carries the stored access across "restarts". */
export function createAuthenticationTestSink(
    options: {
        readonly state?: IScopedStateStore;
        readonly displayNames?: Readonly<Record<string, string>>;
        readonly logger?: ILogger;
        readonly service?: AuthenticationService;
    } = {},
): IAuthenticationTestSink {
    const state = options.state ?? scopedStateStore();
    const service = options.service ?? new AuthenticationService();
    const access = new AuthenticationAccessService(state);
    const usage = new AuthenticationUsageService(state);
    const ui = new FakeAuthenticationUi();
    const requests = new AuthenticationRequestsService();
    const sink = new MainThreadAuthentication({
        service,
        access,
        usage,
        requests,
        ui,
        extensionDisplayName: (id) =>
            Object.entries(options.displayNames ?? {}).find(([key]) => key.toLowerCase() === id.toLowerCase())?.[1],
        logger: options.logger ?? NULL_LOGGER,
    });
    return { service, access, usage, requests, sink, ui, state };
}
