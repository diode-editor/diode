import { describe, expect, it } from "vitest";

import { formatLogLine } from "./logLineFormat.ts";

describe("formatLogLine", () => {
    it("is local `HH:MM:SS.mmm [level] text`, every field zero-padded", () => {
        const timestamp = new Date(2026, 0, 1, 3, 4, 5, 7).getTime();

        expect(formatLogLine(timestamp, "warn", "slow")).toBe("03:04:05.007 [warn] slow");
    });

    it("keeps two-digit fields and milliseconds as they are", () => {
        const timestamp = new Date(2026, 0, 1, 23, 59, 58, 123).getTime();

        expect(formatLogLine(timestamp, "info", "")).toBe("23:59:58.123 [info] ");
    });
});
