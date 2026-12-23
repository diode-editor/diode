import type {
    ExtensionMementoValue,
    IExtensionStateStore,
} from "../vs/workbench/services/extensions/node/extensionStateStore.ts";

/** The state file of a real session, in memory: it outlives a restart of the extension host. */
export function memoryExtensionState(): IExtensionStateStore {
    const state = new Map<string, ExtensionMementoValue>();
    return {
        get: (extensionId, shared) => state.get(`${extensionId}/${String(shared)}`) ?? {},
        set: (extensionId, shared, value) => state.set(`${extensionId}/${String(shared)}`, value),
    };
}
