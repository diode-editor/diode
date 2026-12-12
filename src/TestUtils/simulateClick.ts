import type { MouseToken } from "@tuidom/core/input/rawTerminalToken";

import type { TestApp } from "./TestApp.ts";

/** A press and a release of `button` on the screen cell (x, y), 0-based, without modifiers. */
export function simulateClick(app: TestApp, x: number, y: number, button: MouseToken["button"] = "left"): void {
    for (const action of ["press", "release"] as const) {
        app.backend.simulateMouse({
            kind: "mouse",
            button,
            action,
            x: x + 1,
            y: y + 1,
            shiftKey: false,
            altKey: false,
            ctrlKey: false,
            raw: "",
        });
    }
}
