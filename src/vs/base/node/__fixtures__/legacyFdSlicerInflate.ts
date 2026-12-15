import { createRequire } from "node:module";

/** Typed access to `legacyFdSlicerInflate.cjs` for the unit tests (the fixtures require the `.cjs` directly). */
export const { runLegacyInflate } = createRequire(import.meta.url)(
    "./legacyFdSlicerInflate.cjs",
) as {
    runLegacyInflate: (timeoutMs: number) => Promise<string>;
};
