import { assertReturnsDefined } from "../../../base/common/assert.ts";

/** The session of an answer and the index of the item in what the provider returned. */
type SessionItemId = readonly [number, number];

/**
 * Upstream `Cache`: the original items of a provider's answers, until the core releases the answer. The extension's own
 * objects stay here, the wire carries their addresses.
 */
export class ProviderSessions<T> {
    private readonly sessions = new Map<number, (T | null | undefined)[]>();
    private nextId = 1;

    /** A copy: {@link replace} must not write into the provider's own array. */
    public add(originals: readonly (T | null | undefined)[]): number {
        // Stryker disable next-line UpdateOperator: any ids that differ will do
        const id = this.nextId++;
        this.sessions.set(id, originals.slice());
        return id;
    }

    /** `null` — released, or there never was such an item. */
    public find(id: SessionItemId | undefined): T | null {
        if (id === undefined) return null;
        return this.sessions.get(id[0])?.[id[1]] ?? null;
    }

    public has(session: number): boolean {
        return this.sessions.has(session);
    }

    /** What a resolve answered takes the place of the original. The session is there: {@link has}. */
    public replace([session, index]: SessionItemId, item: T | null | undefined): void {
        assertReturnsDefined(this.sessions.get(session))[index] = item;
    }

    public release(session: number): void {
        this.sessions.delete(session);
    }
}
