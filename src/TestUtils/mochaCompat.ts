import { describe, it } from "vitest";

/**
 * Mocha globals for vendored copies of upstream tests (the import is inserted by
 * `scripts/import-vscode-editor.mjs`). `timeout` is a no-op: vitest sets the timeout at
 * registration; if fuzzing doesn't fit, find the cause instead of raising the timeout.
 */
export interface IMochaContext {
    timeout(ms: number): void;
}

const context: IMochaContext = {
    timeout: () => undefined,
};

export function suite(name: string, body: () => void): void {
    describe(name, body);
}

type MochaTestBody = (this: IMochaContext) => void | Promise<void>;

export function test(name: string, body: MochaTestBody): void {
    it(name, () => body.call(context));
}

/** `test.skip` — a case upstream keeps disabled (a known ranking bug in `filters.test.ts`). */
test.skip = (name: string, body: MochaTestBody): void => {
    // Bound, not wrapped: a skipped body never runs, and a wrapper would be a function coverage never reaches.
    it.skip(name, body.bind(context));
};
