import { Size } from "@tuidom/core/common/geometryPromitives";
import { BodyElement } from "@tuidom/elements/body/bodyElement";

import { QuickInputComponent } from "../vs/workbench/browser/parts/quickinput/quickInputComponent.ts";
import { QuickInputService } from "../vs/workbench/browser/parts/quickinput/quickInputService.ts";

import { TestApp } from "./TestApp.ts";
import { flushMicrotasks } from "./timing.ts";

/** The app's picker on a screen of its own, for a command that asks with `quickPick`. */
export function createQuickPickApp() {
    const component = new QuickInputComponent();
    const body = new BodyElement();
    const app = TestApp.create(body, new Size(80, 16));
    component.attachHost(body);
    return {
        quickInput: new QuickInputService(component),
        /** The rows of the frame between the borders, blanks collapsed. */
        rows: (): string[] => {
            app.render();
            return app.backend
                .screenToString()
                .split("\n")
                .map((line) =>
                    line
                        .replace(/[│─┌┐└┘├┤╭╮╰╯]/g, " ")
                        .replace(/\s+/g, " ")
                        .trim(),
                )
                .filter((line) => line !== "");
        },
        press: async (key: string): Promise<void> => {
            app.sendKey(key);
            await flushMicrotasks();
        },
    };
}
