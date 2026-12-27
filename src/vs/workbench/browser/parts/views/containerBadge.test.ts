import { describe, expect, it } from "vitest";

import { formatBadge } from "./containerBadge.ts";

describe("formatBadge", () => {
    it("a positive count is shown, zero and below are no badge", () => {
        expect([-1, 0, 1, 42, 999].map(formatBadge)).toEqual([null, null, "1", "42", "999"]);
    });

    it("thousands are shortened, with a plus when rounded down, as upstream", () => {
        expect([1000, 1001, 1999, 2000, 12_345].map(formatBadge)).toEqual(["1K", "1K+", "1K+", "2K", "12K+"]);
    });
});
