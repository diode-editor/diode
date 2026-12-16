import type { IExtension } from "../../../../platform/extensions/common/iExtension.ts";
import { token } from "../../../../platform/instantiation/common/diContainer.ts";

/** Upstream `ActivationKind`: `Immediate` doesn't wait for the startup activations (the barrier). */
export const enum ActivationKind {
    Normal = 0,
    Immediate = 1,
}

/** Counterpart of vscode `IExtensionService`. The set is static for the window's lifetime, no change events. */
export interface IExtensionService {
    /** User extensions first, then builtin ones. */
    readonly extensions: readonly IExtension[];
    getExtension(id: string): IExtension | undefined;
    whenInstalledExtensionsRegistered(): Promise<void>;
    /**
     * Before the barrier the event is remembered and replayed after registration; the promise resolves at the
     * barrier. `Immediate` (upstream: a provider asked from inside another extension's `activate()`, which the
     * barrier waits for) activates at once once the extensions are registered.
     */
    activateByEvent(event: string, kind?: ActivationKind): Promise<void>;
    /**
     * Restarts the process (like upstream window reload), then runs `workspaceContains:` on the new folders.
     * Before the barrier there is no process yet, and startup itself scans the folders.
     */
    restartForWorkspaceChange(): Promise<void>;
    /** Once, in the `restored` phase. */
    start(): Promise<void>;
}

export const ExtensionServiceDIToken = token<IExtensionService>("ExtensionService");
