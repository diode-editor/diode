import { describe, expect, it } from "vitest";

import { isModifierKey } from "./modifierKeys.ts";

describe("isModifierKey", () => {
    it.each(["Control", "Shift", "Alt", "Meta", "Hyper", "Super", "AltGraph", "CapsLock"])(
        "%s alone is a modifier",
        (key) => {
            expect(isModifierKey(key)).toBe(true);
        },
    );

    it.each(["a", "Escape", "Enter", "F1", "shift"])("%s is a keystroke", (key) => {
        expect(isModifierKey(key)).toBe(false);
    });
});
