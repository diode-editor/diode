import { Uri } from "./uri.ts";

/** Upstream `MarshalledId.Uri`: `Uri.toJSON()` tags its components with it. */
const MARSHALLED_URI = 1;

/**
 * A `Uri` in a command's arguments as upstream's JSON transport sends it: the components of its `toJSON()`
 * (`{ $mid: 1, scheme, path, … }`), in arrays and plain objects at any depth; the rest is kept, objects are copied.
 * Ours is a structured clone, which drops a `Uri`'s class without the tag: {@link reviveMarshalledUris} would not know it.
 */
export function marshalUris(value: unknown): unknown {
    return mapPlain(value, new Map(), (uri) => (uri instanceof Uri ? uri.toJSON() : undefined));
}

/**
 * Upstream `marshalling.revive` for the one marshalled kind the host sends: the components {@link marshalUris} made
 * become a `Uri` again, in arrays and plain objects at any depth. A `Uri` passed in-process is kept.
 */
export function reviveMarshalledUris(value: unknown): unknown {
    return mapPlain(value, new Map(), (record) =>
        (record as { $mid?: unknown }).$mid === MARSHALLED_URI
            ? Uri.revive(record as Parameters<typeof Uri.revive>[0])
            : undefined,
    );
}

/**
 * `replace` answers for each object; `undefined` descends into an array or a plain object, copying it. An object met
 * again — shared or a cycle, which a structured clone carries — is its one copy.
 */
function mapPlain(value: unknown, copies: Map<object, unknown>, replace: (object: object) => unknown): unknown {
    if (typeof value !== "object" || value === null) return value;
    const known = copies.get(value);
    if (known !== undefined) return known;
    const replaced = replace(value);
    if (replaced !== undefined) return replaced;
    if (Array.isArray(value)) {
        const copy: unknown[] = [];
        copies.set(value, copy);
        for (const item of value) copy.push(mapPlain(item, copies, replace));
        return copy;
    }
    if (Object.getPrototypeOf(value) !== Object.prototype) return value;
    const copy: Record<string, unknown> = {};
    copies.set(value, copy);
    for (const [key, child] of Object.entries(value)) copy[key] = mapPlain(child, copies, replace);
    return copy;
}
