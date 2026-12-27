/** Upstream `CompositeBarActionViewItem.updateActivity`: above 999 — thousands, `+` when rounded down. */
export function formatBadge(count: number): string | null {
    if (count <= 0) return null;
    if (count <= 999) return String(count);
    return `${String(Math.floor(count / 1000))}K${count % 1000 > 0 ? "+" : ""}`;
}
