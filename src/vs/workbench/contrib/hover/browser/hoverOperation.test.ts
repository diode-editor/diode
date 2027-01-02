import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ICancellationToken } from "../../../../base/common/cancellation.ts";
import type { TextEditorPane } from "../../../browser/parts/editor/textEditorPane.ts";

import { HoverOperation, type IHoverResult } from "./hoverOperation.ts";
import {
    canAdoptVisibleHover,
    findHoverAnchor,
    type IEditorHoverParticipant,
    type IHoverAnchor,
    type IHoverPart,
    sameAnchor,
} from "./hoverTypes.ts";

// The participants are fakes, which do not look at the editor.
const EDITOR = {} as TextEditorPane;
const POSITION = { line: 3, character: 5 };
const RANGE = { start: POSITION, end: POSITION };
const ANCHOR: IHoverAnchor = { target: { type: "text", position: POSITION }, priority: 0 };
const MOVE = { target: ANCHOR.target, screenX: 0, screenY: 0, ctrlKey: false };

const part = (text: string): IHoverPart => ({ range: RANGE, blocks: [text] });
const quick = (hoverOrdinal: number, text: string): IEditorHoverParticipant => ({
    hoverOrdinal,
    computeSync: () => [part(text)],
});

/** A participant of two sources the test answers for. */
function slow(hoverOrdinal: number) {
    const answers: ((text: string | null) => void)[] = [];
    const tokens: ICancellationToken[] = [];
    const participant: IEditorHoverParticipant = {
        hoverOrdinal,
        computeSync: () => [],
        computeAsync: (_editor, _anchor, token) => {
            tokens.push(token);
            return [0, 1].map(
                (source) =>
                    new Promise((resolve) => {
                        answers[source] = (text) => {
                            resolve(text === null ? [] : [part(text)]);
                        };
                    }),
            );
        },
    };
    return { participant, answers, tokens };
}

describe("HoverOperation (upstream HoverOperation with ContentHoverComputer)", () => {
    let results: IHoverResult[];
    beforeEach(() => {
        vi.useFakeTimers();
        results = [];
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    const operationOf = (participants: readonly IEditorHoverParticipant[], anchor = ANCHOR) =>
        new HoverOperation(participants, EDITOR, anchor, "mouse", (result) => results.push(result));
    const last = (): { texts: string[]; isComplete: boolean } => {
        const { parts, isComplete } = results[results.length - 1];
        return { texts: parts.flatMap(({ blocks }) => blocks), isComplete };
    };

    it("the content is in the order of the ordinals, whatever order the participants came in", () => {
        void operationOf([quick(3, "third"), quick(1, "first"), quick(2, "second")]).run();
        expect(last()).toEqual({ texts: ["first", "second", "third"], isComplete: true });
    });

    it("an anchor with an owner asks its owner alone", () => {
        const owner = quick(6, "mine");
        void operationOf([quick(1, "marker"), owner], { ...ANCHOR, owner }).run();
        expect(last().texts).toEqual(["mine"]);
    });

    it("the answers keep the order of the sources, not of their coming", async () => {
        const { participant, answers } = slow(1);
        const done = operationOf([participant, quick(2, "below")]).run();
        expect(last()).toEqual({ texts: ["below"], isComplete: false });

        answers[1]("second");
        await vi.advanceTimersByTimeAsync(0);
        expect(last()).toEqual({ texts: ["second", "below"], isComplete: false });
        answers[0]("first");
        await done;
        expect(last()).toEqual({ texts: ["first", "second", "below"], isComplete: true });
    });

    it("an answer before the delay is over waits for it", async () => {
        const { participant, answers } = slow(1);
        operationOf([participant]).schedule(300);
        await vi.advanceTimersByTimeAsync(150);
        answers[0]("early");
        answers[1](null);
        await vi.advanceTimersByTimeAsync(149);
        expect(results).toEqual([]);

        await vi.advanceTimersByTimeAsync(1);
        expect(results).toEqual([{ parts: [part("early")], isComplete: true }]);
        // Everything has come: no `Loading...`, and nothing is said twice.
        await vi.advanceTimersByTimeAsync(1000);
        expect(results).toHaveLength(1);
    });

    it("`Loading...` after three delays is a part of the asked position, and goes with the last answer", async () => {
        const { participant, answers } = slow(1);
        operationOf([participant]).schedule(300);
        await vi.advanceTimersByTimeAsync(900);
        expect(results[results.length - 1]).toEqual({ parts: [part("Loading...")], isComplete: false });

        answers[0]("one");
        await vi.advanceTimersByTimeAsync(0);
        expect(last().texts).toEqual(["one", "Loading..."]);
        answers[1](null);
        await vi.advanceTimersByTimeAsync(0);
        expect(last()).toEqual({ texts: ["one"], isComplete: true });
    });

    it("without a delay there is no `Loading...`, as upstream", async () => {
        operationOf([slow(1).participant]).schedule(0);
        await vi.advanceTimersByTimeAsync(1000);
        expect(results).toEqual([{ parts: [], isComplete: false }]);
    });

    it("disposing stops the timers, cancels the asked ones and drops their answers", async () => {
        const { participant, answers, tokens } = slow(1);
        const operation = operationOf([participant]);
        operation.schedule(300);
        await vi.advanceTimersByTimeAsync(300);
        expect(results).toHaveLength(1);

        operation.dispose();
        expect(tokens.map((token) => token.isCancellationRequested)).toEqual([true]);
        answers[0]("late");
        await vi.advanceTimersByTimeAsync(1000);
        expect(results).toHaveLength(1);
    });
});

describe("findHoverAnchor — what the participants suggest for the mouse", () => {
    const suggesting = (priority: number): IEditorHoverParticipant => {
        const participant: IEditorHoverParticipant = {
            hoverOrdinal: 6,
            computeSync: () => [],
            suggestHoverAnchor: () => ({ target: ANCHOR.target, priority, owner: participant }),
        };
        return participant;
    };

    it("without suggestions it is the text under the mouse, and off the text nothing", () => {
        const participants = [quick(1, "marker")];
        expect(findHoverAnchor(participants, EDITOR, MOVE)).toEqual(ANCHOR);
        expect(findHoverAnchor(participants, EDITOR, { ...MOVE, target: { type: "gutter" } })).toBeNull();
    });

    it("the highest priority wins, over the text too", () => {
        const best = suggesting(100);
        expect(findHoverAnchor([suggesting(50), best, suggesting(70)], EDITOR, MOVE)?.owner).toBe(best);
        expect(findHoverAnchor([suggesting(-1)], EDITOR, MOVE)).toEqual(ANCHOR);
    });
});

describe("sameAnchor and canAdoptVisibleHover — what the open hover is still about", () => {
    const at = (line: number, character: number, owner?: IEditorHoverParticipant): IHoverAnchor => ({
        target: { type: "text", position: { line, character } },
        priority: 0,
        ...(owner && { owner }),
    });
    const owner = quick(1, "owner");

    it("the same is the position with the owner; the line with the owner is enough to stay open", () => {
        const pairs: [IHoverAnchor, IHoverAnchor][] = [
            [at(1, 2), at(1, 2)],
            [at(1, 2), at(1, 5)],
            [at(1, 2), at(3, 2)],
            [at(1, 2, owner), at(1, 2)],
            [at(1, 2, owner), at(3, 2)],
        ];
        expect(pairs.map(([a, b]) => [sameAnchor(a, b), canAdoptVisibleHover(a, b)])).toEqual([
            [true, true],
            [false, true],
            [false, false],
            [false, false],
            [false, false],
        ]);
    });
});
