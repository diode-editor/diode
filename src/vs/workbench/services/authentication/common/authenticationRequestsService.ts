import { Emitter } from "../../../../base/common/event.ts";
import { Disposable, type IDisposable, toDisposable } from "../../../../base/common/lifecycle.ts";
import { token } from "../../../../platform/instantiation/common/diContainer.ts";

/** Upstream's `MenuId.AccountsContext` groups, in their order. */
export type AuthenticationRequestGroup = "2_signInRequests" | "3_accessRequests";

/** One entry of upstream's Accounts menu that counts towards the badge, its title ending in " (1)". */
export interface IAuthenticationRequest {
    readonly group: AuthenticationRequestGroup;
    readonly label: string;
    /** Settles once the sign-in or the question is over; never rejects. */
    run(): Promise<void>;
}

export const AuthenticationRequestsServiceDIToken = token<AuthenticationRequestsService>(
    "AuthenticationRequestsService",
);

/**
 * The pending sign-in and access requests of the extensions: upstream's `MenuId.AccountsContext` items of the request
 * groups and the badge count over them, with no Accounts activity to hang them on. Diode has no `AccountsContext`
 * menu yet; once it does, the requests become its items. `MainThreadAuthentication` adds them, the status bar
 * shows them.
 */
export class AuthenticationRequestsService extends Disposable {
    public static dependencies = [] as const;

    private readonly entries: IAuthenticationRequest[] = [];
    private readonly onDidChangeEmitter = this.register(new Emitter<void>());

    public readonly onDidChange = this.onDidChangeEmitter.event;

    /** Upstream's menu order: the group, then the title. */
    public get requests(): readonly IAuthenticationRequest[] {
        return [...this.entries].sort((a, b) => a.group.localeCompare(b.group) || a.label.localeCompare(b.label));
    }

    /** Disposing it takes the request away. */
    public add(request: IAuthenticationRequest): IDisposable {
        this.entries.push(request);
        this.onDidChangeEmitter.fire();
        return toDisposable(() => {
            const index = this.entries.indexOf(request);
            if (index === -1) return;
            this.entries.splice(index, 1);
            this.onDidChangeEmitter.fire();
        });
    }
}
