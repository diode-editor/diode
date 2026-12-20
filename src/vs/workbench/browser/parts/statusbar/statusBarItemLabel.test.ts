import { describe, expect, it } from "vitest";

import { renderElement } from "../../../../../TestUtils/renderElement.ts";

import { StatusBarItemLabel } from "./statusBarItemLabel.ts";

function line(text: string, width: number): string {
    const label = new StatusBarItemLabel();
    label.setEntryText(text);
    return renderElement(label, width, 1).screenToString().split("\n")[0];
}

describe("StatusBarItemLabel", () => {
    it("shows the text between two edge spaces", () => {
        const label = new StatusBarItemLabel();
        label.setEntryText("Ln 1, Col 1");

        expect(label.getText()).toBe(" Ln 1, Col 1 ");
        expect(line("Ln 1, Col 1", 13)).toBe(" Ln 1, Col 1 ");
    });

    it("narrower than its text, ends in an ellipsis inside the edge spaces", () => {
        expect(line("Ln 1, Col 1", 8)).toBe(" Ln 1,… ");
    });

    it("counts columns, not characters: a wide character is not cut in half", () => {
        // Each ideograph is two columns: 5 columns for the text leave room for two and the ellipsis.
        expect(line("漢字漢字漢字", 7).replaceAll("\u0000", "")).toBe(" 漢字… ");
    });
});
