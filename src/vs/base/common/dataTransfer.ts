/** Upstream `matchesMimeType`: `pattern` is an exact type or a wildcard (`image/*`), any case. */
export function matchesMimeType(pattern: string, mimeTypes: readonly string[]): boolean {
    const wanted = pattern.toLowerCase();
    const present = mimeTypes.map((mimeType) => mimeType.toLowerCase());
    if (wanted === "*/*") return present.length > 0;
    if (present.includes(wanted)) return true;
    const wildcard = /^([a-z]+\/)\*$/.exec(wanted);
    return wildcard !== null && present.some((mimeType) => mimeType.startsWith(wildcard[1]));
}
