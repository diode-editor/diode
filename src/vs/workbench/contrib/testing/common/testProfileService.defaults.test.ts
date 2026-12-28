import { describe, expect, it } from "vitest";

import { mockStateService } from "../../../../../TestUtils/mockDebug.ts";
import { testProfile } from "../../../../../TestUtils/testingExplorerHarness.ts";
import { ContextKeyService } from "../../../../platform/contextkey/common/contextKeyService.ts";
import { type IWireTestRunProfile, TestRunProfileBitset } from "../../../api/common/testingWireTypes.ts";

import { TestProfileService } from "./testProfileService.ts";

const { Run, Debug, Coverage } = TestRunProfileBitset;
const KEY = "testingPreferredProfiles2";

const RUN = testProfile(Run, { profileId: 1, label: "Run" });
const SLOW = testProfile(Run, { profileId: 2, label: "Slow", isDefault: false });

function setup(profiles: readonly IWireTestRunProfile[] = [RUN, SLOW], state = mockStateService()) {
    const contextKeys = new ContextKeyService();
    const service = new TestProfileService(contextKeys, state);
    for (const profile of profiles) service.addProfile(profile);
    /** The controller's profiles in their order, the defaults starred. */
    const shown = (controllerId = "vitest") =>
        service.getControllerProfiles(controllerId).map((p) => (p.isDefault ? `${p.label}*` : p.label));
    return { contextKeys, service, state, shown };
}

const labels = (profiles: readonly IWireTestRunProfile[]) => profiles.map((p) => p.label);

describe("TestProfileService — the chosen default profiles", () => {
    it("[api:TestRunProfile.isDefault] the choice becomes the default, goes first and outlives a restart", () => {
        const { service, state, shown } = setup();
        let changes = 0;
        service.onDidChange(() => changes++);
        expect(shown()).toEqual(["Run*", "Slow"]);
        service.setGroupDefaultProfiles(Run, [SLOW]);
        expect(shown()).toEqual(["Slow*", "Run"]);
        expect(changes).toBe(1);
        expect(state.values.get(KEY)).toEqual({ vitest: { 1: false, 2: true } });
        expect(setup([RUN, SLOW], state).shown()).toEqual(["Slow*", "Run"]);
    });

    it("[api:TestRunProfile.isDefault] a profile registered again gets its choice back", () => {
        const { service, shown } = setup();
        service.setGroupDefaultProfiles(Run, [SLOW]);
        service.removeProfile("vitest");
        service.addProfile(RUN);
        service.addProfile(SLOW);
        expect(shown()).toEqual(["Slow*", "Run"]);
    });

    it("[api:TestRunProfile.isDefault] only what differs from the extension's own value is stored", () => {
        const { service, state } = setup();
        service.setGroupDefaultProfiles(Run, [RUN, SLOW]);
        expect(state.values.get(KEY)).toEqual({ vitest: { 2: true } });
        service.setGroupDefaultProfiles(Run, [RUN]);
        expect(state.values.get(KEY)).toEqual({ vitest: {} });
    });

    it("[api:TestRunProfile.isDefault] the extension's change is stored as a choice, its other edits are not", () => {
        const { service, state } = setup();
        service.updateProfile({ controllerId: "vitest", profileId: 1, update: { label: "All" } });
        expect(state.values.has(KEY)).toBe(false);
        service.updateProfile({ controllerId: "vitest", profileId: 2, update: { isDefault: true } });
        expect(state.values.get(KEY)).toEqual({ vitest: { 2: true } });
    });

    it("the choice for one group keeps those of the other and of a controller not registered now", () => {
        const attach = testProfile(Debug, { profileId: 3, label: "Attach", isDefault: false });
        const { service, state } = setup([RUN, SLOW, attach]);
        state.values.set(KEY, { gone: { 9: true } });
        service.setGroupDefaultProfiles(Debug, [attach]);
        service.setGroupDefaultProfiles(Run, [SLOW]);
        expect(state.values.get(KEY)).toEqual({ gone: { 9: true }, vitest: { 1: false, 2: true, 3: true } });
    });

    it("a same-named profile of another group follows the choice, any other keeps its state", () => {
        const { service, shown } = setup([
            RUN,
            SLOW,
            testProfile(Debug, { profileId: 3, label: "Run" }),
            testProfile(Debug, { profileId: 4, label: "Slow", isDefault: false }),
            testProfile(Coverage, { profileId: 5, label: "Cover" }),
            testProfile(Run, { controllerId: "go", profileId: 6, label: "Pkg" }),
            testProfile(Debug, { controllerId: "go", profileId: 7, label: "Slow", isDefault: false }),
        ]);
        service.setGroupDefaultProfiles(Run, [SLOW]);
        expect(shown()).toEqual(["Cover*", "Slow*", "Slow*", "Run", "Run"]);
        // Its controller has no such Run profile; its only Run one was not chosen.
        expect(shown("go")).toEqual(["Pkg", "Slow"]);
    });

    it("same-named profiles of two controllers are chosen apart", () => {
        const go = { ...RUN, controllerId: "go" };
        const { service, shown } = setup([RUN, go]);
        service.setGroupDefaultProfiles(Run, [go]);
        expect(shown()).toEqual(["Run"]);
        expect(shown("go")).toEqual(["Run*"]);
    });

    it("the group's defaults are those of every controller, without any — its first profile", () => {
        const go = testProfile(Run, { controllerId: "go", profileId: 1, label: "Go" });
        const { service } = setup([SLOW, go, testProfile(Debug, { label: "Attach", isDefault: false })]);
        expect(labels(service.getGroupDefaultProfiles(Run))).toEqual(["Go"]);
        service.setGroupDefaultProfiles(Run, [SLOW, go]);
        expect(labels(service.getGroupDefaultProfiles(Run))).toEqual(["Slow", "Go"]);
        expect(labels(service.getGroupDefaultProfiles(Debug))).toEqual(["Attach"]);
        expect(service.getGroupDefaultProfiles(Coverage)).toEqual([]);
    });

    it("without a default only the first of several profiles acts as one", () => {
        const { service } = setup([SLOW, { ...SLOW, profileId: 3, label: "All" }]);
        expect(labels(service.getGroupDefaultProfiles(Run))).toEqual(["All"]);
    });

    it("same-named profiles of one group are chosen apart", () => {
        const { service } = setup([RUN, { ...RUN, profileId: 3 }]);
        service.setGroupDefaultProfiles(Run, [{ controllerId: "vitest", profileId: 3 }]);
        expect(service.getGroupDefaultProfiles(Run).map((p) => p.profileId)).toEqual([3]);
    });

    it("another workspace has its own choice", () => {
        const { service, state, shown } = setup();
        service.setGroupDefaultProfiles(Run, [SLOW]);
        const chosen = state.values;
        let changes = 0;
        service.onDidChange(() => changes++);
        state.openWorkspace(new Map());
        expect(shown()).toEqual(["Run*", "Slow"]);
        expect(changes).toBe(1);
        state.openWorkspace(chosen);
        expect(shown()).toEqual(["Slow*", "Run"]);
    });

    it("there is a choice in a group with several profiles over all controllers; Coverage is not offered", () => {
        const { service, contextKeys } = setup([RUN]);
        const key = () => contextKeys.get("testing.canSelectDefaultProfile");
        service.addProfile(testProfile(Debug, { profileId: 3 }));
        service.addProfile(testProfile(Coverage, { profileId: 4 }));
        service.addProfile(testProfile(Coverage, { profileId: 5 }));
        expect(service.getGroupsWithChoice()).toEqual([]);
        expect(key()).toBe(false);
        service.addProfile(testProfile(Debug, { controllerId: "go", profileId: 1 }));
        expect(service.getGroupsWithChoice()).toEqual([Debug]);
        expect(key()).toBe(true);
        service.addProfile(SLOW);
        expect(service.getGroupsWithChoice()).toEqual([Run, Debug]);
    });
});
