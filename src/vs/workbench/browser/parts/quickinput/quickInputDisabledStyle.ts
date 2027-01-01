/** On the picker while its owner has it disabled. */
// Stryker disable next-line StringLiteral: equivalent — setter and selectors share the constant, any name works
export const DISABLED_STATE = "quickInputDisabled";

/** For the parts of the picker. Last in a `when` list: it dims the active row too, which keeps its background. */
export const DIMMED_WHEN_DISABLED = { states: [`in:${DISABLED_STATE}`], fg: "disabledForeground" } as const;
