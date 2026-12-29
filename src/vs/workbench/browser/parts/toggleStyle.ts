/**
 * A toggle is a bare glyph, not a `[ Aa ]` button: dim until hovered, a checked one takes the upstream
 * `inputOption.active*` colors.
 */
export const TOGGLE_STYLE = {
    fg: "descriptionForeground",
    when: [
        { states: ["hover"], fg: "foreground" },
        { states: ["checked"], fg: "inputOption.activeForeground", bg: "inputOption.activeBackground" },
    ],
} as const;
