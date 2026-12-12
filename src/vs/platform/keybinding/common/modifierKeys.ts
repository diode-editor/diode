/** A standalone modifier keydown (Kitty protocol) is not a keystroke: it must not break or advance a chord. */
const modifierKeyNames = new Set(["Control", "Shift", "Alt", "Meta", "Hyper", "Super", "AltGraph", "CapsLock"]);

export function isModifierKey(key: string): boolean {
    return modifierKeyNames.has(key);
}
