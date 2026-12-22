import type { IExtension } from "../../../../platform/extensions/common/iExtension.ts";
import { token } from "../../../../platform/instantiation/common/diContainer.ts";
import type { IWorkspace } from "../../../../platform/workspace/common/iWorkspaceContextService.ts";

/** Upstream `ActivationKind`: `Immediate` doesn't wait for the startup activations (the barrier). */
export const enum ActivationKind {
    Normal = 0,
    Immediate = 1,
}

/** What entering a workspace needs of the extension service; bound apart, because a window may have no extension host. */
export interface IExtensionHostStopper {
    /**
     * Before the window changes its workspace identity: whatever the extensions store on shutdown still belongs to the
     * old one. {@link IExtensionService.acceptWorkspace} starts them again.
     */
    stopExtensionHosts(): Promise<void>;
}

export const ExtensionHostStopperDIToken = token<IExtensionHostStopper>("ExtensionHostStopper");

export const NO_EXTENSION_HOSTS: IExtensionHostStopper = { stopExtensionHosts: () => Promise.resolve() };

/** Counterpart of vscode `IExtensionService`. The set is static for the window's lifetime, no change events. */
export interface IExtensionService extends IExtensionHostStopper {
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
     * The window has another workspace or other folders. Folders changed in place with the first one kept are passed to
     * the running extensions; anything else restarts the process (like upstream window reload). Both then run
     * `workspaceContains:` on the new folders.
     */
    acceptWorkspace(workspace: IWorkspace): Promise<void>;
    /** Once, in the `restored` phase. */
    start(): Promise<void>;
}

export const ExtensionServiceDIToken = token<IExtensionService>("ExtensionService");

/**
 * Upstream `WorkspaceChangeExtHostRelauncher`: the deprecated `rootPath` is read once, so only another first folder
 * costs a restart. In a folder window every change is another workspace.
 */
export function keepsExtensionHost(previous: IWorkspace | null, current: IWorkspace): boolean {
    return (
        current.configuration !== undefined &&
        previous?.id === current.id &&
        previous.folders.at(0)?.uri.toString() === current.folders.at(0)?.uri.toString()
    );
}
