import type { MouseToken } from "@tuidom/core/input/rawTerminalToken";

import type { TestApp } from "./TestApp.ts";

/** One mouse event on the screen cell (x, y), 0-based: a move has no button, the rest are of the left one. */
export function simulateMouse(
    app: TestApp,
    action: MouseToken["action"],
    x: number,
    y: number,
    {
        button = action === "move" ? "none" : "left",
        ctrlKey = false,
    }: Partial<Pick<MouseToken, "button" | "ctrlKey">> = {},
): void {
    app.backend.simulateMouse({
        kind: "mouse",
        button,
        action,
        x: x + 1,
        y: y + 1,
        shiftKey: false,
        altKey: false,
        ctrlKey,
        raw: "",
    });
}

/** A press and a release of `button` on the screen cell (x, y), 0-based, without modifiers. */
export function simulateClick(app: TestApp, x: number, y: number, button: MouseToken["button"] = "left"): void {
    simulateMouse(app, "press", x, y, { button });
    simulateMouse(app, "release", x, y, { button });
}
