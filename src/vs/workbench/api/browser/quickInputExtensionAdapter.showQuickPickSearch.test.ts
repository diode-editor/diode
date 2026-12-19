import { Size } from "@tuidom/core/common/geometryPromitives";
import { BodyElement } from "@tuidom/elements/body/bodyElement";
import { describe, expect, it } from "vitest";

import { TestApp } from "../../../../TestUtils/TestApp.ts";
import { QuickInputComponent } from "../../browser/parts/quickinput/quickInputComponent.ts";
import { QuickInputService } from "../../browser/parts/quickinput/quickInputService.ts";
import type { IWireQuickPickItem, IWireQuickPickRequest } from "../common/wireTypes.ts";

import { QuickInputExtensionAdapter } from "./quickInputExtensionAdapter.ts";

function createAdapter() {
    const component = new QuickInputComponent();
    const service = new QuickInputService(component);
    const body = new BodyElement();
    const testApp = TestApp.create(body, new Size(80, 24));
    component.attachHost(body);
    return { adapter: new QuickInputExtensionAdapter(service), testApp };
}

/** `dev` hides its detail behind the description: it is searched, not drawn. */
const BRANCHES: readonly IWireQuickPickItem[] = [
    { label: "main", description: "origin/main" },
    { label: "dev", description: "local", detail: "feature work" },
    { label: "pinned", alwaysShow: true },
];

function request(patch: Partial<IWireQuickPickRequest> = {}): IWireQuickPickRequest {
    return {
        handle: 1,
        matchOnDescription: false,
        matchOnDetail: false,
        canPickMany: false,
        items: BRANCHES,
        picked: [],
        ...patch,
    };
}

function frame(testApp: TestApp): string {
    testApp.render();
    return testApp.backend.screenToString();
}

/** The labels of the rows on screen, in order. */
function rows(testApp: TestApp): string[] {
    const shown = frame(testApp);
    return ["main", "dev", "pinned"].filter((label) => new RegExp(`│ (\\[.\\] )?${label}\\b`).test(shown));
}

function type(testApp: TestApp, text: string): void {
    for (const char of text) testApp.sendKey(char);
}

function clear(testApp: TestApp, length: number): void {
    for (let i = 0; i < length; i++) testApp.sendKey("Backspace");
}

describe("QuickInputExtensionAdapter.showQuickPick: search options", () => {
    it("[api:window.showQuickPick] [api:QuickPickOptions.matchOnDescription] [api:QuickPickOptions.matchOnDetail] [api:QuickPickItem.alwaysShow] a query finds rows by description and by a detail hidden on screen; alwaysShow rows stay", async () => {
        const { adapter, testApp } = createAdapter();
        const pending = adapter.showQuickPick(request({ matchOnDescription: true, matchOnDetail: true }));
        expect(rows(testApp)).toEqual(["main", "dev", "pinned"]);
        expect(frame(testApp)).not.toContain("feature work");

        type(testApp, "origin");
        expect(rows(testApp)).toEqual(["main", "pinned"]);

        clear(testApp, "origin".length);
        type(testApp, "feature");
        expect(rows(testApp)).toEqual(["dev", "pinned"]);

        clear(testApp, "feature".length);
        type(testApp, "zzz");
        expect(rows(testApp)).toEqual(["pinned"]);

        testApp.sendKey("Enter");
        await expect(pending).resolves.toEqual([2]);
    });

    it("by default only the label is searched, as upstream's showQuickPick", async () => {
        const { adapter, testApp } = createAdapter();
        const pending = adapter.showQuickPick(request());
        type(testApp, "origin");
        expect(rows(testApp)).toEqual(["pinned"]);
        clear(testApp, "origin".length);
        type(testApp, "feature");
        expect(rows(testApp)).toEqual(["pinned"]);
        clear(testApp, "feature".length);
        type(testApp, "ma");
        expect(rows(testApp)).toEqual(["main", "pinned"]);
        testApp.sendKey("Escape");
        await pending;
    });

    it("matchOnDescription alone does not search the detail, matchOnDetail alone not the description", async () => {
        const description = createAdapter();
        const first = description.adapter.showQuickPick(request({ matchOnDescription: true }));
        type(description.testApp, "feature");
        expect(rows(description.testApp)).toEqual(["pinned"]);
        description.testApp.sendKey("Escape");
        await first;

        const detail = createAdapter();
        const second = detail.adapter.showQuickPick(request({ matchOnDetail: true }));
        type(detail.testApp, "origin");
        expect(rows(detail.testApp)).toEqual(["pinned"]);
        detail.testApp.sendKey("Escape");
        await second;
    });

    it("[api:QuickPickOptions.prompt] the prompt is drawn under the input box, above the list", async () => {
        const { adapter, testApp } = createAdapter();
        const pending = adapter.showQuickPick(request({ prompt: "Pick a branch" }));
        const lines = frame(testApp).split("\n");
        const promptLine = lines.findIndex((line) => line.includes("Pick a branch"));
        const firstRow = lines.findIndex((line) => /│\s*main\b/.test(line));
        expect(promptLine).toBeGreaterThan(0);
        expect(promptLine).toBeLessThan(firstRow);
        testApp.sendKey("Escape");
        await pending;
    });

    it("canPickMany searches the same way, and a hidden checked row stays in the answer", async () => {
        const { adapter, testApp } = createAdapter();
        const pending = adapter.showQuickPick(
            request({ canPickMany: true, matchOnDescription: true, prompt: "Pick branches", picked: [0] }),
        );
        expect(frame(testApp)).toContain("Pick branches");
        type(testApp, "local");
        expect(rows(testApp)).toEqual(["dev", "pinned"]);
        testApp.sendKey("Enter");
        await expect(pending).resolves.toEqual([0]);
    });

    it("late items carry detail and alwaysShow too", async () => {
        const { adapter, testApp } = createAdapter();
        const pending = adapter.showQuickPick(request({ items: [], itemsPending: true, matchOnDetail: true }));
        adapter.setQuickPickItems({ handle: 1, items: BRANCHES, picked: [] });
        await Promise.resolve();
        type(testApp, "feature");
        expect(rows(testApp)).toEqual(["dev", "pinned"]);
        testApp.sendKey("Enter");
        await expect(pending).resolves.toEqual([1]);
    });
});
