import { describe, expect, it } from "vitest";

import { wrapLinked } from "./linkedLines.ts";

describe("wrapLinked", () => {
    it("one run per owner: text and each link are whole segments, numbered from `firstLink`", () => {
        expect(wrapLinked(["ab ", { label: "cd" }, { label: "e" }, " f"], 20, 3)).toEqual([
            [
                { text: "ab ", link: -1 },
                { text: "cd", link: 3 },
                { text: "e", link: 4 },
                { text: " f", link: -1 },
            ],
        ]);
    });
});
