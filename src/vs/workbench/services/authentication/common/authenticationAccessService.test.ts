import { describe, expect, it, vi } from "vitest";

import { scopedStateStore } from "../../../../../TestUtils/authentication.ts";

import {
    AUTHENTICATION_ACCESS_STATE,
    AUTHENTICATION_ACCOUNT_PREFERENCE_APPLICATION_STATE,
    AUTHENTICATION_ACCOUNT_PREFERENCE_WORKSPACE_STATE,
    AuthenticationAccessService,
} from "./authenticationAccessService.ts";

describe("AuthenticationAccessService — which extension may use which account", () => {
    it("not asked is undefined; the decision is stored outside the profile under the provider and the account", () => {
        const state = scopedStateStore();
        const access = new AuthenticationAccessService(state);
        const changed = vi.fn();
        access.onDidChangeExtensionSessionAccess(changed);
        expect(access.isAccessAllowed("p", "alice", "Pub.Ext")).toBeUndefined();

        access.updateAllowedExtensions("p", "alice", [{ id: "Pub.Ext", name: "Ext", allowed: true }]);

        expect(access.isAccessAllowed("p", "alice", "pub.ext")).toBe(true);
        expect(access.isAccessAllowed("p", "bob", "pub.ext")).toBeUndefined();
        expect(AUTHENTICATION_ACCESS_STATE.scope).toBe("application");
        expect(state.get(AUTHENTICATION_ACCESS_STATE)).toEqual({
            "p-alice": [{ id: "pub.ext", name: "Ext", allowed: true }],
        });
        expect(changed).toHaveBeenCalledExactlyOnceWith({ providerId: "p", accountName: "alice" });
    });

    it("an update changes the existing entry in place; an entry without `allowed` means allowed", () => {
        const state = scopedStateStore();
        state.store(AUTHENTICATION_ACCESS_STATE, {
            "p-alice": [
                { id: "old.ext", name: "Old" },
                { id: "pub.ext", name: "Ext", allowed: true, lastUsed: 5 },
            ],
        });
        const access = new AuthenticationAccessService(state);
        expect(access.isAccessAllowed("p", "alice", "old.ext")).toBe(true);

        access.updateAllowedExtensions("p", "alice", [{ id: "PUB.EXT", name: "Ext 2", allowed: false }]);

        expect(access.isAccessAllowed("p", "alice", "pub.ext")).toBe(false);
        expect(access.readAllowedExtensions("p", "alice")).toEqual([
            { id: "old.ext", name: "Old" },
            { id: "pub.ext", name: "Ext 2", allowed: false, lastUsed: 5 },
        ]);
    });

    it("a corrupt entry reads as empty", () => {
        const state = scopedStateStore();
        state.store(AUTHENTICATION_ACCESS_STATE, { "p-alice": "garbage" as never });
        expect(new AuthenticationAccessService(state).readAllowedExtensions("p", "alice")).toEqual([]);
    });

    it("removing an account's list forgets every extension's decision on it, and says so", () => {
        const state = scopedStateStore();
        const access = new AuthenticationAccessService(state);
        access.updateAllowedExtensions("p", "alice", [{ id: "pub.ext", name: "Ext", allowed: true }]);
        access.updateAllowedExtensions("p", "bob", [{ id: "pub.ext", name: "Ext", allowed: false }]);
        const changed = vi.fn();
        access.onDidChangeExtensionSessionAccess(changed);
        access.removeAllowedExtensions("p", "alice");
        expect(access.isAccessAllowed("p", "alice", "pub.ext")).toBeUndefined();
        expect(state.get(AUTHENTICATION_ACCESS_STATE)).toEqual({
            "p-bob": [{ id: "pub.ext", name: "Ext", allowed: false }],
        });
        expect(changed).toHaveBeenCalledExactlyOnceWith({ providerId: "p", accountName: "alice" });
    });

    it("the account preference is written to workspace and application, read from workspace first", () => {
        const state = scopedStateStore();
        const access = new AuthenticationAccessService(state);
        const changed = vi.fn();
        access.onDidChangeAccountPreference(changed);
        expect(access.getAccountPreference("Pub.Ext", "p")).toBeUndefined();

        access.updateAccountPreference("Pub.Ext", "p", "alice");
        expect(changed).toHaveBeenCalledExactlyOnceWith({ extensionIds: ["pub.ext"], providerId: "p" });
        expect(state.get(AUTHENTICATION_ACCOUNT_PREFERENCE_WORKSPACE_STATE)).toEqual({ "pub.ext-p": "alice" });
        expect(state.get(AUTHENTICATION_ACCOUNT_PREFERENCE_APPLICATION_STATE)).toEqual({ "pub.ext-p": "alice" });

        state.store(AUTHENTICATION_ACCOUNT_PREFERENCE_WORKSPACE_STATE, { "pub.ext-p": "bob" });
        expect(access.getAccountPreference("pub.ext", "p")).toBe("bob");
        // Another folder: the application one is the default.
        state.clearWorkspace();
        expect(access.getAccountPreference("pub.ext", "p")).toBe("alice");
    });

    it("removing the preference clears both scopes and keeps the others", () => {
        const state = scopedStateStore();
        const access = new AuthenticationAccessService(state);
        access.updateAccountPreference("pub.ext", "p", "alice");
        access.updateAccountPreference("pub.ext", "q", "carol");
        access.removeAccountPreference("Pub.Ext", "p");
        expect(access.getAccountPreference("pub.ext", "p")).toBeUndefined();
        expect(state.get(AUTHENTICATION_ACCOUNT_PREFERENCE_APPLICATION_STATE)).toEqual({ "pub.ext-q": "carol" });
        expect(state.get(AUTHENTICATION_ACCOUNT_PREFERENCE_WORKSPACE_STATE)).toEqual({ "pub.ext-q": "carol" });
    });
});
