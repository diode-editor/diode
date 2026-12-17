import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { scopedStateStore } from "../../../../../TestUtils/authentication.ts";

import { AUTHENTICATION_USAGE_STATE, AuthenticationUsageService } from "./authenticationUsageService.ts";

describe("AuthenticationUsageService — which extensions used an account, and when last", () => {
    beforeEach(() => {
        vi.useFakeTimers({ now: 1000 });
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it("a use is stored outside the profile under upstream's key; the next one by the same extension replaces it", () => {
        const state = scopedStateStore();
        const usage = new AuthenticationUsageService(state);
        expect(usage.readAccountUsages("p", "alice")).toEqual([]);

        usage.addAccountUsage("p", "alice", ["read"], "Pub.One", "One");
        usage.addAccountUsage("p", "alice", undefined, "pub.two", "Two");
        vi.setSystemTime(2000);
        usage.addAccountUsage("p", "alice", ["write"], "pub.one", "One Renamed");

        expect(AUTHENTICATION_USAGE_STATE.scope).toBe("application");
        expect(state.get(AUTHENTICATION_USAGE_STATE)).toEqual({
            "p-alice-usages": [
                { extensionId: "pub.one", extensionName: "One Renamed", scopes: ["write"], lastUsed: 2000 },
                { extensionId: "pub.two", extensionName: "Two", scopes: undefined, lastUsed: 1000 },
            ],
        });
        // A new service over the same state: the uses survive a restart.
        expect(new AuthenticationUsageService(state).readAccountUsages("p", "alice")).toHaveLength(2);
    });

    it("removing forgets only that account; a corrupt entry reads as empty", () => {
        const state = scopedStateStore();
        const usage = new AuthenticationUsageService(state);
        usage.addAccountUsage("p", "alice", [], "pub.one", "One");
        usage.addAccountUsage("p", "bob", [], "pub.one", "One");
        usage.removeAccountUsage("p", "alice");
        expect(usage.readAccountUsages("p", "alice")).toEqual([]);
        expect(Object.keys(state.get(AUTHENTICATION_USAGE_STATE))).toEqual(["p-bob-usages"]);

        state.store(AUTHENTICATION_USAGE_STATE, { "p-carol-usages": "garbage" as never });
        expect(usage.readAccountUsages("p", "carol")).toEqual([]);
    });
});
