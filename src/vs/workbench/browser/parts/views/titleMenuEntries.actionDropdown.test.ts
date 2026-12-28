import type { MenuEntry } from "@tuidom/elements/menu/popupMenuElement";
import { describe, expect, it } from "vitest";

import { dropdownCommand, withActionDropdowns } from "./titleMenuEntries.ts";

const ENTRIES: Partial<Record<string, MenuEntry[]>> = { run: [{ label: "Slow" }] };

describe("titleMenuEntries — a view's dropdowns of its title buttons", () => {
    it("only a button with entries gets an attached arrow, which names the button's command", () => {
        const run = { id: "run", icon: "▷", enabled: false };
        const refresh = { id: "refresh", icon: "↻" };
        const actions = withActionDropdowns([run, refresh], (commandId) => ENTRIES[commandId] ?? []);
        expect(actions).toStrictEqual([run, { id: "actionDropdown:run", icon: "▾", attached: true }, refresh]);
        expect(actions.map(({ id }) => dropdownCommand(id))).toStrictEqual([undefined, "run", undefined]);
    });
});
