import { describe, expect, it } from "vitest";

import { flushMicrotasks } from "../../../../TestUtils/timing.ts";
import { createNodeExtHostDisk } from "../node/extHostDisk.ts";

import { makeStubRpc } from "./testStubRpc.ts";
import { buildVscodeNamespace } from "./vscodeNamespace.ts";

function setup() {
    const stub = makeStubRpc();
    const { namespace: vscode } = buildVscodeNamespace(stub.rpc, createNodeExtHostDisk());
    const controller = vscode.tests.createTestController("go", "Go");
    const events: string[] = [];
    const create = (label: string, isDefault?: boolean, from = controller) => {
        const profile = from.createRunProfile(label, vscode.TestRunProfileKind.Run, () => undefined, isDefault);
        profile.onDidChangeDefault((value) => events.push(`${label}: ${value}`));
        return profile;
    };
    const sent = (method: string) => stub.notifies.filter((n) => n.method === method).map((n) => n.params);
    const published = () =>
        sent("testing.publishProfile") as { profileId: number; label: string; isDefault: boolean }[];
    /** The host's defaults, by label. */
    const setDefaults = (labels: readonly string[], controllerId = "go") => {
        const profileIds = published()
            .filter((profile) => labels.includes(profile.label))
            .map((profile) => profile.profileId);
        stub.fire("testing.setDefaultRunProfiles", { controllerId, profileIds });
    };
    return { vscode, controller, create, events, sent, published, setDefaults };
}

describe("vscode.tests — the default profiles", () => {
    it("[api:TestRunProfile.onDidChangeDefault] fires for each profile whose value changed, every one already synced", async () => {
        const { create, events, setDefaults } = setup();
        const run = create("Run", true);
        const slow = create("Slow");
        create("Other");
        await flushMicrotasks();
        const seen: boolean[][] = [];
        run.onDidChangeDefault(() => seen.push([run.isDefault, slow.isDefault]));
        setDefaults(["Run"]);
        expect(events).toEqual([]);
        setDefaults(["Slow"]);
        expect(events).toEqual(["Run: false", "Slow: true"]);
        expect(seen).toEqual([[false, true]]);
        setDefaults(["Slow"]);
        expect(events).toHaveLength(2);
        setDefaults([]);
        expect(events.slice(2)).toEqual(["Slow: false"]);
        expect(slow.isDefault).toBe(false);
    });

    it("[api:TestRunProfile.isDefault] the extension's own change is seen at once, told to the host and fires nothing", async () => {
        const { create, events, sent, published, setDefaults } = setup();
        const run = create("Run", true);
        const slow = create("Slow");
        await flushMicrotasks();
        slow.isDefault = true;
        expect(slow.isDefault).toBe(true);
        setDefaults(["Run", "Slow"]);
        expect(events).toEqual([]);
        const slowId = published()[1].profileId;
        expect(sent("testing.updateProfile")).toEqual([
            { controllerId: "go", profileId: slowId, update: { isDefault: true } },
        ]);
        // What the user took away is a change for the extension to set again.
        setDefaults(["Slow"]);
        run.isDefault = true;
        expect(sent("testing.updateProfile")).toHaveLength(2);
    });

    it("[api:TestRunProfile.isDefault] what is set right after the creation is published with the profile, not as an update", async () => {
        const { create, sent, published } = setup();
        const run = create("Run");
        run.isDefault = true;
        run.label = "All";
        expect(published()).toEqual([]);
        await flushMicrotasks();
        expect(published()).toMatchObject([{ label: "All", isDefault: true, supportsContinuousRun: false }]);
        expect(sent("testing.updateProfile")).toEqual([]);
        run.label = "Later";
        expect(sent("testing.updateProfile")).toMatchObject([{ update: { label: "Later" } }]);
    });

    it("a profile disposed before it was published never reaches the host", async () => {
        const { create, sent, published } = setup();
        create("Run").dispose();
        await flushMicrotasks();
        expect(published()).toEqual([]);
        expect(sent("testing.removeProfile")).toEqual([]);
    });

    it("a profile of a controller disposed meanwhile is not published to its successor", async () => {
        const { vscode, controller, create, published } = setup();
        create("Old");
        controller.dispose();
        create("New", false, vscode.tests.createTestController("go", "Go"));
        await flushMicrotasks();
        expect(published().map((profile) => profile.label)).toEqual(["New"]);
    });

    it("[api:TestRunProfile.onDidChangeDefault] another controller, a gone one and a disposed profile get nothing", async () => {
        const { vscode, create, events, setDefaults } = setup();
        const rust = vscode.tests.createTestController("rust", "Rust");
        create("Run");
        create("Cargo", false, rust);
        const gone = create("Gone");
        await flushMicrotasks();
        gone.dispose();
        setDefaults(["Run", "Gone"], "zz");
        expect(events).toEqual([]);
        setDefaults(["Run", "Gone", "Cargo"]);
        expect(events).toEqual(["Run: true"]);
    });
});
