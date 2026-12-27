/** Upstream `CompositeBarActionViewItem.updateActivity`: above 999 — thousands, `+` when rounded down. */
export function formatBadge(count: number): string | null {
    if (count <= 0) return null;
    if (count <= 999) return String(count);
    const thousands = count / 1000;
    const whole = Math.floor(thousands);
    return thousands > whole ? `${String(whole)}K+` : `${String(whole)}K`;
}
