import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CancellationTokenNone, CancellationTokenSource } from "../../../../base/common/cancellation.ts";
import { setUnexpectedErrorHandler } from "../../../../base/common/errors.ts";
import { CancellationError } from "../../../../base/common/errorSerialization.ts";
import { createRange } from "../../../common/core/iRange.ts";
import { type InlayHint, InlayHintKind, type InlayHintsProvider } from "../../../common/languages/iInlayHintsSource.ts";

import { InlayHintItem } from "./inlayHints.ts";

const HINT: InlayHint = {
    position: { line: 1, character: 2 },
    label: "T",
    kind: InlayHintKind.Type,
    paddingLeft: true,
    tooltip: "early",
};
const EDITS = [{ range: createRange(1, 2, 1, 2), text: ": T" }];

type Resolve = NonNullable<InlayHintsProvider["resolveInlayHint"]>;

function setup(resolve?: Resolve) {
    const resolveInlayHint = vi.fn(resolve);
    const provider: InlayHintsProvider = {
        provideInlayHints: () => null,
        ...(resolve === undefined ? {} : { resolveInlayHint }),
    };
    return { item: new InlayHintItem(HINT, provider), resolveInlayHint };
}

describe("InlayHintItem.resolve", () => {
    const unexpected = vi.fn();

    beforeEach(() => {
        unexpected.mockClear();
        setUnexpectedErrorHandler(unexpected);
    });
    afterEach(() => {
        setUnexpectedErrorHandler((e) => {
            console.error(e);
        });
    });

    it("merges label, tooltip and text edits; the rest of the hint stays as provided", async () => {
        const { item, resolveInlayHint } = setup(() => ({
            position: { line: 9, character: 9 },
            label: [{ label: "Type" }],
            tooltip: "late",
            textEdits: EDITS,
        }));
        const { token } = new CancellationTokenSource();
        await item.resolve(token);
        expect(resolveInlayHint).toHaveBeenCalledWith(HINT, token);
        expect(item.hint).toEqual({ ...HINT, label: [{ label: "Type" }], tooltip: "late", textEdits: EDITS });
    });

    it("what the resolve leaves out stays as it was", async () => {
        const { item } = setup((hint) => ({ position: hint.position, label: hint.label, textEdits: EDITS }));
        await item.resolve(CancellationTokenNone);
        expect(item.hint).toEqual({ ...HINT, textEdits: EDITS });
    });

    it.each([[null], [undefined]])("%s keeps the hint and is not asked again", async (answer) => {
        const { item, resolveInlayHint } = setup(() => answer);
        await item.resolve(CancellationTokenNone);
        await item.resolve(CancellationTokenNone);
        expect(item.hint).toEqual(HINT);
        expect(resolveInlayHint).toHaveBeenCalledOnce();
    });

    it("a provider that cannot resolve leaves the hint alone", async () => {
        const { item } = setup();
        await item.resolve(CancellationTokenNone);
        expect(item.hint).toEqual(HINT);
        expect(unexpected).not.toHaveBeenCalled();
    });

    it("a parallel call waits for the one under way and does not ask twice", async () => {
        const answer = Promise.withResolvers<InlayHint>();
        const { item, resolveInlayHint } = setup(() => answer.promise);
        const first = item.resolve(CancellationTokenNone);
        let secondDone = false;
        const second = item.resolve(CancellationTokenNone).then(() => {
            secondDone = true;
        });
        await Promise.resolve();
        expect(secondDone).toBe(false);
        answer.resolve({ ...HINT, tooltip: "late" });
        await Promise.all([first, second]);
        expect(item.hint.tooltip).toBe("late");
        expect(resolveInlayHint).toHaveBeenCalledOnce();
    });

    it("a failure is reported and the next call asks again", async () => {
        const failure = new Error("boom");
        const { item, resolveInlayHint } = setup(() => ({ ...HINT, tooltip: "late" }));
        resolveInlayHint.mockRejectedValueOnce(failure);
        await item.resolve(CancellationTokenNone);
        expect(unexpected.mock.calls).toEqual([[failure]]);
        expect(item.hint).toEqual(HINT);
        await item.resolve(CancellationTokenNone);
        expect(item.hint.tooltip).toBe("late");
    });

    it("a cancelled resolve is no error; whoever waited for it asks on its own, unless cancelled too", async () => {
        const started = Promise.withResolvers<InlayHint>();
        const { item, resolveInlayHint } = setup(() => ({ ...HINT, tooltip: "late" }));
        resolveInlayHint.mockReturnValueOnce(started.promise);
        const first = item.resolve(CancellationTokenNone);
        const cancelled = new CancellationTokenSource();
        const gaveUp = item.resolve(cancelled.token);
        cancelled.cancel();
        started.reject(new CancellationError());
        await Promise.all([first, gaveUp]);
        expect(unexpected).not.toHaveBeenCalled();
        expect(resolveInlayHint).toHaveBeenCalledOnce();

        resolveInlayHint.mockRejectedValueOnce(new CancellationError());
        await Promise.all([item.resolve(CancellationTokenNone), item.resolve(CancellationTokenNone)]);
        expect(resolveInlayHint).toHaveBeenCalledTimes(3);
        expect(item.hint.tooltip).toBe("late");
    });
});
