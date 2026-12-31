import { Size } from "@tuidom/core/common/geometryPromitives";
import { BodyElement } from "@tuidom/elements/body/bodyElement";
import { describe, expect, it } from "vitest";

import { simulateClick } from "../../../../TestUtils/simulateClick.ts";
import { TestApp } from "../../../../TestUtils/TestApp.ts";
import { flushMicrotasks } from "../../../../TestUtils/timing.ts";
import { QuickInputComponent } from "../../browser/parts/quickinput/quickInputComponent.ts";
import { QuickInputService } from "../../browser/parts/quickinput/quickInputService.ts";
import type { IWireQuickPickEvent } from "../common/wireTypes.ts";

import { QuickInputExtensionAdapter } from "./quickInputExtensionAdapter.ts";

function setup() {
    const component = new QuickInputComponent();
    const body = new BodyElement();
    const testApp = TestApp.create(body, new Size(80, 24));
    component.attachHost(body);
    const events: IWireQuickPickEvent[] = [];
    return {
        adapter: new QuickInputExtensionAdapter(new QuickInputService(component)),
        events,
        emit: (event: IWireQuickPickEvent): void => {
            events.push(event);
        },
        /** Whether the frame still has the picker after a click in the corner of the screen. */
        survivesClick: async (): Promise<boolean> => {
            testApp.render();
            simulateClick(testApp, 79, 23);
            await flushMicrotasks();
            testApp.render();
            return testApp.backend.screenToString().includes("Pick me");
        },
    };
}

const PICK = { matchOnDescription: false, matchOnDetail: false, items: [{ label: "one" }], picked: [] };

describe("QuickInputExtensionAdapter: ignoreFocusOut", () => {
    it.each([true, false, undefined])("[api:InputBoxOptions.ignoreFocusOut] showInputBox: %s", async (value) => {
        const { adapter, survivesClick } = setup();
        void adapter.showInputBox({
            handle: 1,
            prompt: "Pick me",
            password: false,
            validates: false,
            ignoreFocusOut: value,
        });
        expect(await survivesClick()).toBe(value === true);
    });

    it.each([
        [true, false],
        [false, false],
        [undefined, false],
        [true, true],
        [undefined, true],
    ])("[api:QuickPickOptions.ignoreFocusOut] showQuickPick: %s, canPickMany: %s", async (value, canPickMany) => {
        const { adapter, survivesClick } = setup();
        void adapter.showQuickPick({ ...PICK, handle: 1, title: "Pick me", canPickMany, ignoreFocusOut: value });
        expect(await survivesClick()).toBe(value === true);
    });

    it.each([true, false])(
        "[api:QuickInput.ignoreFocusOut] changes on an open picker (input box: %s)",
        async (inputBox) => {
            const { adapter, events, emit, survivesClick } = setup();
            adapter.updateQuickPick(
                { handle: 1, inputBox, title: "Pick me", ignoreFocusOut: true, visible: true },
                emit,
            );
            expect(await survivesClick()).toBe(true);
            expect(events.map(({ kind }) => kind)).not.toContain("hide");

            adapter.updateQuickPick({ handle: 1, ignoreFocusOut: false }, emit);
            expect(await survivesClick()).toBe(false);
            expect(events.map(({ kind }) => kind)).toContain("hide");
        },
    );

    it("[api:QuickInput.ignoreFocusOut] untouched: a click outside closes, as upstream", async () => {
        const { adapter, emit, survivesClick } = setup();
        adapter.updateQuickPick({ handle: 1, title: "Pick me", visible: true }, emit);
        expect(await survivesClick()).toBe(false);
    });

    it("does not leak into the next show", async () => {
        const { adapter, emit, survivesClick } = setup();
        adapter.updateQuickPick({ handle: 1, title: "Pick me", ignoreFocusOut: true, visible: true }, emit);
        adapter.updateQuickPick({ handle: 2, title: "Pick me", visible: true }, emit);
        expect(await survivesClick()).toBe(false);
    });
});
