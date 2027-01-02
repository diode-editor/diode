import { describe, expect, it } from "vitest";

import { Event } from "../../../../base/common/event.ts";
import type { IStateDescriptor, IStateService } from "../../../../platform/state/common/iStateService.ts";
import { STATUS_BAR_HIDDEN_STATE } from "../../../common/stateKeys.ts";

import { StatusBarService } from "./statusBarService.ts";

/** An in-memory store that survives service re-creation, which is what persistence means here. */
function memoryState(): IStateService {
    const store = new Map<string, unknown>();
    return {
        get: <T>(descriptor: IStateDescriptor<T>): T => (store.get(descriptor.key) as T) ?? descriptor.default,
        store: <T>(descriptor: IStateDescriptor<T>, value: T): void => void store.set(descriptor.key, value),
        remove: () => undefined,
        enterWorkspace: () => undefined,
        discardWorkspace: () => undefined,
        openWorkspace: () => undefined,
        flushSync: () => undefined,
        dispose: () => undefined,
        onDidOpenWorkspace: Event.None,
    };
}

function ids(entries: readonly { id: string }[]): string[] {
    return entries.map((entry) => entry.id);
}

describe("StatusBarService: entry visibility", () => {
    it("a hidden entry leaves entries but stays in allEntries", () => {
        const service = new StatusBarService(memoryState());
        service.addEntry({ id: "a", name: "A", text: "A", alignment: "left", priority: 10 });
        service.addEntry({ id: "b", name: "B", text: "B", alignment: "left", priority: 5 });

        service.setHidden("a", true);

        expect(ids(service.entries())).toEqual(["b"]);
        expect(ids(service.allEntries())).toEqual(["a", "b"]);
        expect(service.isHidden("a")).toBe(true);
    });

    it("hiding and showing again notify subscribers", () => {
        const service = new StatusBarService(memoryState());
        service.addEntry({ id: "a", name: "A", text: "A", alignment: "left", priority: 10 });
        let fired = 0;
        service.onDidChangeEntries(() => fired++);

        service.setHidden("a", true);
        service.setHidden("a", false);

        expect(fired).toBe(2);
        expect(ids(service.entries())).toEqual(["a"]);
    });

    it("the visibility event tells which entry was hidden or shown, once the list is up to date", () => {
        const service = new StatusBarService(memoryState());
        service.addEntry({ id: "a", name: "A", text: "A", alignment: "left", priority: 10 });
        const seen: unknown[] = [];
        service.onDidChangeEntryVisibility((event) => seen.push([event, ids(service.entries())]));

        service.setHidden("a", true);
        service.setHidden("a", true);
        service.setHidden("a", false);

        expect(seen).toEqual([
            [{ id: "a", visible: false }, []],
            [{ id: "a", visible: true }, ["a"]],
        ]);
    });

    it("hiding an already hidden entry is a no-op", () => {
        const service = new StatusBarService(memoryState());
        service.addEntry({ id: "a", name: "A", text: "A", alignment: "left", priority: 10 });
        service.setHidden("a", true);
        let fired = 0;
        service.onDidChangeEntries(() => fired++);

        service.setHidden("a", true);

        expect(fired).toBe(0);
    });

    it("an entry without name cannot be hidden: there is nothing to bring it back from the menu", () => {
        const service = new StatusBarService(memoryState());
        service.addEntry({ id: "hint", text: "hint", alignment: "left", priority: 10 });

        service.setHidden("hint", true);

        expect(service.isHidden("hint")).toBe(false);
        expect(ids(service.entries())).toEqual(["hint"]);
    });

    it("hiding survives a service re-creation, the entry is added already hidden", () => {
        const state = memoryState();
        const first = new StatusBarService(state);
        first.addEntry({ id: "a", name: "A", text: "A", alignment: "left", priority: 10 });
        first.setHidden("a", true);
        expect(state.get(STATUS_BAR_HIDDEN_STATE)).toEqual(["a"]);

        const second = new StatusBarService(state);
        second.addEntry({ id: "a", name: "A", text: "A", alignment: "left", priority: 10 });

        expect(ids(second.entries())).toEqual([]);
        expect(ids(second.allEntries())).toEqual(["a"]);
    });

    it("showing an entry again clears the store", () => {
        const state = memoryState();
        const service = new StatusBarService(state);
        service.addEntry({ id: "a", name: "A", text: "A", alignment: "left", priority: 10 });

        service.setHidden("a", true);
        service.setHidden("a", false);

        expect(state.get(STATUS_BAR_HIDDEN_STATE)).toEqual([]);
    });
});
