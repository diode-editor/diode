import { Emitter } from "../../../../base/common/event.ts";
import { Disposable } from "../../../../base/common/lifecycle.ts";
import { token } from "../../../../platform/instantiation/common/diContainer.ts";
import {
    type IStateDescriptor,
    type IStateStore,
    StateServiceDIToken,
} from "../../../../platform/state/common/iStateService.ts";

import type { IAllowedExtension } from "./authentication.ts";

/**
 * Upstream keeps one `StorageScope.APPLICATION` entry per `${providerId}-${accountName}`; our descriptors are static,
 * so the same keys live inside one entry. Outside the profile, as upstream.
 */
export const AUTHENTICATION_ACCESS_STATE: IStateDescriptor<Readonly<Record<string, readonly IAllowedExtension[]>>> = {
    key: "authentication.extensionAccess",
    scope: "application",
    default: {},
};

/** Upstream `${extensionId}-${providerId}` → account label, written to both scopes, read from `workspace` first. */
export const AUTHENTICATION_ACCOUNT_PREFERENCE_WORKSPACE_STATE: IStateDescriptor<Readonly<Record<string, string>>> = {
    key: "authentication.accountPreferences",
    scope: "workspace",
    default: {},
};

export const AUTHENTICATION_ACCOUNT_PREFERENCE_APPLICATION_STATE: IStateDescriptor<Readonly<Record<string, string>>> = {
    key: "authentication.accountPreferences",
    scope: "application",
    default: {},
};

export interface IExtensionSessionAccessChange {
    readonly providerId: string;
    readonly accountName: string;
}

/** Upstream `onDidChangeAccountPreference`; the ids are lowercased. */
export interface IAccountPreferenceChange {
    readonly extensionIds: readonly string[];
    readonly providerId: string;
}

export const AuthenticationAccessServiceDIToken = token<AuthenticationAccessService>("AuthenticationAccessService");

function extensionKey(extensionId: string): string {
    return extensionId.toLowerCase();
}

/**
 * Upstream `AuthenticationAccessService` plus the account preference of `AuthenticationExtensionsService`. No
 * `trustedExtensionAuthAccess`: without a `product.json` every extension is asked.
 */
export class AuthenticationAccessService extends Disposable {
    public static dependencies = [StateServiceDIToken] as const;

    private readonly onDidChangeExtensionSessionAccessEmitter = this.register(
        new Emitter<IExtensionSessionAccessChange>(),
    );

    public readonly onDidChangeExtensionSessionAccess = this.onDidChangeExtensionSessionAccessEmitter.event;

    private readonly onDidChangeAccountPreferenceEmitter = this.register(new Emitter<IAccountPreferenceChange>());

    public readonly onDidChangeAccountPreference = this.onDidChangeAccountPreferenceEmitter.event;

    public constructor(private readonly state: IStateStore) {
        super();
    }

    /** `undefined`: the extension was never asked about the account. */
    public isAccessAllowed(providerId: string, accountName: string, extensionId: string): boolean | undefined {
        const key = extensionKey(extensionId);
        const entry = this.readAllowedExtensions(providerId, accountName).find((extension) => extension.id === key);
        if (entry === undefined) return undefined;
        // Upstream: an entry from before `allowed` existed means allowed.
        return entry.allowed ?? true;
    }

    public readAllowedExtensions(providerId: string, accountName: string): readonly IAllowedExtension[] {
        const list: unknown = this.state.get(AUTHENTICATION_ACCESS_STATE)[`${providerId}-${accountName}`];
        return Array.isArray(list) ? (list as readonly IAllowedExtension[]) : [];
    }

    public updateAllowedExtensions(
        providerId: string,
        accountName: string,
        extensions: readonly IAllowedExtension[],
    ): void {
        const list = [...this.readAllowedExtensions(providerId, accountName)];
        for (const extension of extensions) {
            const key = extensionKey(extension.id);
            const index = list.findIndex((entry) => entry.id === key);
            if (index === -1) {
                list.push({ ...extension, id: key });
            } else {
                list[index] = { ...list[index], allowed: extension.allowed, name: extension.name };
            }
        }
        const all = this.state.get(AUTHENTICATION_ACCESS_STATE);
        this.state.store(AUTHENTICATION_ACCESS_STATE, { ...all, [`${providerId}-${accountName}`]: list });
        this.onDidChangeExtensionSessionAccessEmitter.fire({ providerId, accountName });
    }

    /** Signing out: every extension is asked again. */
    public removeAllowedExtensions(providerId: string, accountName: string): void {
        // A plain key: Stryker's instrumentation of a computed expression here loses `rest`.
        const key = `${providerId}-${accountName}`;
        const { [key]: _removed, ...rest } = this.state.get(AUTHENTICATION_ACCESS_STATE);
        this.state.store(AUTHENTICATION_ACCESS_STATE, rest);
        this.onDidChangeExtensionSessionAccessEmitter.fire({ providerId, accountName });
    }

    public getAccountPreference(extensionId: string, providerId: string): string | undefined {
        const key = `${extensionKey(extensionId)}-${providerId}`;
        return (
            this.state.get(AUTHENTICATION_ACCOUNT_PREFERENCE_WORKSPACE_STATE)[key] ??
            this.state.get(AUTHENTICATION_ACCOUNT_PREFERENCE_APPLICATION_STATE)[key]
        );
    }

    public updateAccountPreference(extensionId: string, providerId: string, accountLabel: string): void {
        const key = `${extensionKey(extensionId)}-${providerId}`;
        for (const descriptor of [
            AUTHENTICATION_ACCOUNT_PREFERENCE_WORKSPACE_STATE,
            AUTHENTICATION_ACCOUNT_PREFERENCE_APPLICATION_STATE,
        ]) {
            this.state.store(descriptor, { ...this.state.get(descriptor), [key]: accountLabel });
        }
        this.onDidChangeAccountPreferenceEmitter.fire({ extensionIds: [extensionKey(extensionId)], providerId });
    }

    public removeAccountPreference(extensionId: string, providerId: string): void {
        const key = `${extensionKey(extensionId)}-${providerId}`;
        for (const descriptor of [
            AUTHENTICATION_ACCOUNT_PREFERENCE_WORKSPACE_STATE,
            AUTHENTICATION_ACCOUNT_PREFERENCE_APPLICATION_STATE,
        ]) {
            const { [key]: _removed, ...rest } = this.state.get(descriptor);
            this.state.store(descriptor, rest);
        }
    }
}
