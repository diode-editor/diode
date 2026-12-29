import { describe, expect, it } from "vitest";

import { matchesMimeType } from "./dataTransfer.ts";

/** Cases of upstream's `matchesMimeType`. */
describe("matchesMimeType", () => {
    it.each([
        ["text/plain", ["text/plain"], true],
        ["TEXT/Plain", ["text/PLAIN"], true],
        ["text/html", ["text/plain", "text/html"], true],
        ["text/html", ["text/plain"], false],
        ["text/*", ["image/png", "text/plain"], true],
        ["image/*", ["text/plain"], false],
        ["ext/*", ["text/plain"], false],
        ["*/*", ["text/plain"], true],
        ["*/*", [], false],
        ["text", ["text/plain"], false],
        ["/text/*", ["/text/plain"], false],
        ["x/text/*", ["text/plain"], false],
        ["text/*x", ["text/plain"], false],
    ])("%s in %j — %s", (pattern, mimeTypes, expected) => {
        expect(matchesMimeType(pattern, mimeTypes)).toBe(expected);
    });
});
