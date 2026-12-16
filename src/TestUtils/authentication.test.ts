import { describe, expect, it } from "vitest";

import { scopedStateStore } from "./authentication.ts";

describe("scopedStateStore — the state fake of the sign-in tests", () => {
    it("keeps workspace and application apart; remove forgets one value, clearWorkspace only the workspace", () => {
        const state = scopedStateStore();
        const workspace = { key: "k", scope: "workspace", default: "none" } as const;
        const application = { key: "k", scope: "application", default: "none" } as const;
        state.store(workspace, "w");
        state.store(application, "a");
        expect([state.get(workspace), state.get(application)]).toEqual(["w", "a"]);

        state.remove(application);
        expect([state.get(workspace), state.get(application)]).toEqual(["w", "none"]);
        state.store(application, "a");
        state.clearWorkspace();
        expect([state.get(workspace), state.get(application)]).toEqual(["none", "a"]);
    });
});
