import { Size } from "@tuidom/core/common/geometryPromitives";
import type { MouseToken } from "@tuidom/core/input/rawTerminalToken";
import { BodyElement } from "@tuidom/elements/body/bodyElement";
import { VFlexElement, vflexFill, vflexFixed } from "@tuidom/elements/layout/vFlexElement";
import { TextLabelElement } from "@tuidom/elements/text/textLabelElement";
import { describe, expect, it } from "vitest";

import { createManagedHover } from "../../../../../TestUtils/managedHover.ts";
import { TestApp } from "../../../../../TestUtils/TestApp.ts";
import { createTestConfigurationService } from "../../../../../TestUtils/testConfigurationService.ts";
import { NULL_LANGUAGE_SERVICE } from "../../../../editor/common/languages/iLanguageService.ts";

import { clickSegment, createStatusBarHarness, type StatusBarHarness } from "./statusBarComponent.testUtils.ts";

const SIZE = new Size(80, 10);

interface IHarness {
    readonly app: TestApp;
    readonly bar: StatusBarHarness;
    /** Rests the mouse on the segment showing `text` and returns the frame's rows. */
    hover(text: string): string[];
}

/** `workbench.hover.delay: 0`: the popup opens on the move itself, no timers. */
function setup(): IHarness {
    const body = new BodyElement();
    const app = TestApp.create(body, SIZE);
    const hover = createManagedHover(body, app.backend, createTestConfigurationService({ "workbench.hover.delay": 0 }));
    const bar = createStatusBarHarness(NULL_LANGUAGE_SERVICE, hover);
    const column = new VFlexElement();
    column.addChild(new VFlexElement(), { height: vflexFill(), width: "fill" });
    column.addChild(bar.component.view, { height: vflexFixed(1), width: "fill" });
    body.setContent(column);
    bar.source.openEditor();
    app.render();

    return {
        app,
        bar,
        hover: (text) => {
            const label = bar.component.view
                .getChildren()
                .find(
                    (child): child is TextLabelElement =>
                        child instanceof TextLabelElement && child.getText() === ` ${text} `,
                );
            if (!label) throw new Error(`status bar has no segment "${text}"`);
            const token: MouseToken = {
                kind: "mouse",
                button: "none",
                // Mouse tokens are 1-based.
                x: label.globalPosition.x + 2,
                y: SIZE.height,
                action: "move",
                shiftKey: false,
                altKey: false,
                ctrlKey: false,
                raw: "",
            };
            app.backend.simulateMouse(token);
            app.render();
            return app.backend.screenToString().split("\n");
        },
    };
}

describe("StatusBarComponent — tooltips of the editor segments (upstream editorStatus.ts)", () => {
    it("hovering Encoding, EOL and the cursor position pops up the action their click runs", () => {
        const h = setup();

        expect(h.hover("UTF-8").join("\n")).toContain("Select Encoding");
        expect(h.hover("LF").join("\n")).toContain("Select End of Line Sequence");
        expect(h.hover("Ln 1, Col 1").join("\n")).toContain("Go to Line/Column");
    });

    it("Indentation and Language have no command yet, so no tooltip promising one", () => {
        const h = setup();
        const tooltipOf = (id: string): unknown =>
            h.bar.statusBarService.entries().find((entry) => entry.id === id)?.tooltip;

        expect(tooltipOf("status.editor.indentation")).toBeUndefined();
        expect(tooltipOf("status.editor.mode")).toBeUndefined();
        expect(h.hover("Tab Size: 4").join("\n")).not.toContain("Select");
    });

    it("the tooltip survives the segment's text update: a cursor move keeps Go to Line/Column", () => {
        const h = setup();
        h.bar.source.getActiveEditor()?.viewState.type("x");
        h.app.render();

        expect(h.hover("Ln 1, Col 2").join("\n")).toContain("Go to Line/Column");
    });

    it("clicking the cursor position runs workbench.action.gotoLine", () => {
        const h = setup();
        const executed: string[] = [];
        h.bar.commands.register("workbench.action.gotoLine", () => executed.push("gotoLine"));

        clickSegment(h.bar.component.view, "Ln 1, Col 1");

        expect(executed).toEqual(["gotoLine"]);
    });
});
