import { describe, expect, it } from "vitest";

import {
    parseWireAuthenticationAccount,
    parseWireAuthenticationCreateSession,
    parseWireAuthenticationGetSession,
    parseWireAuthenticationGetSessions,
    parseWireAuthenticationProviderId,
    parseWireAuthenticationProviderRegistration,
    parseWireAuthenticationProviderSessionsChanged,
    parseWireAuthenticationRemoveSession,
    parseWireAuthenticationSession,
    parseWireAuthenticationSessions,
    parseWireAuthenticationSessionsChanged,
} from "./authenticationWireTypes.ts";

const ACCOUNT = { id: "1", label: "alice" };
const SESSION = { id: "s", accessToken: "t", account: ACCOUNT, scopes: ["a"] };

describe("authenticationWireTypes — parsers of foreign shapes", () => {
    it("a session keeps the known fields only; anything else is null", () => {
        expect(parseWireAuthenticationSession({ ...SESSION, idToken: "i", extra: 1 })).toStrictEqual({
            ...SESSION,
            idToken: "i",
        });
        expect(parseWireAuthenticationSession({ ...SESSION, idToken: 5 })).toStrictEqual(SESSION);
        expect(parseWireAuthenticationSession({ ...SESSION, id: 1 })).toBeNull();
        expect(parseWireAuthenticationSession({ ...SESSION, accessToken: undefined })).toBeNull();
        expect(parseWireAuthenticationSession({ ...SESSION, account: { id: "1" } })).toBeNull();
        expect(parseWireAuthenticationSession({ ...SESSION, scopes: [1] })).toBeNull();
        expect(parseWireAuthenticationSession({ ...SESSION, scopes: "a" })).toBeNull();
        expect(parseWireAuthenticationSession({ ...SESSION, scopes: undefined })).toStrictEqual({
            ...SESSION,
            scopes: [],
        });
        expect(parseWireAuthenticationSession(null)).toBeNull();
        expect(parseWireAuthenticationSessions([SESSION, null, 3])).toStrictEqual([SESSION]);
        expect(parseWireAuthenticationSessions({})).toStrictEqual([]);
        expect(parseWireAuthenticationAccount({ id: "1", label: 2 })).toBeNull();
        expect(parseWireAuthenticationAccount({ label: "alice" })).toBeNull();
    });

    it("a registration needs a non-empty id and a label; multiple accounts only when exactly true", () => {
        expect(
            parseWireAuthenticationProviderRegistration({ id: "p", label: "P", supportsMultipleAccounts: true }),
        ).toStrictEqual({ id: "p", label: "P", supportsMultipleAccounts: true });
        expect(
            parseWireAuthenticationProviderRegistration({ id: "p", label: "P", supportsMultipleAccounts: 1 }),
        ).toStrictEqual({ id: "p", label: "P", supportsMultipleAccounts: false });
        expect(parseWireAuthenticationProviderRegistration({ id: "", label: "P" })).toBeNull();
        expect(parseWireAuthenticationProviderRegistration({ id: "p" })).toBeNull();
        expect(parseWireAuthenticationProviderRegistration({ label: "P" })).toBeNull();
        expect(parseWireAuthenticationProviderId({ id: "p" })).toBe("p");
        expect(parseWireAuthenticationProviderId({ id: "" })).toBeNull();
        expect(parseWireAuthenticationProviderId("p")).toBeNull();
    });

    it("getSession keeps the known options; interactive options are booleans or objects of strings", () => {
        expect(
            parseWireAuthenticationGetSession({
                providerId: "p",
                scopes: ["a"],
                extensionId: "e",
                options: {
                    createIfNone: { detail: "d", learnMore: "u", other: 1 },
                    forceNewSession: false,
                    silent: true,
                    clearSessionPreference: true,
                    account: ACCOUNT,
                },
            }),
        ).toStrictEqual({
            providerId: "p",
            scopes: ["a"],
            extensionId: "e",
            options: {
                createIfNone: { detail: "d", learnMore: "u" },
                forceNewSession: false,
                silent: true,
                clearSessionPreference: true,
                account: ACCOUNT,
            },
        });
        expect(
            parseWireAuthenticationGetSession({
                providerId: "p",
                scopes: [],
                extensionId: "e",
                options: {
                    createIfNone: { detail: 1, learnMore: 2 },
                    forceNewSession: null,
                    silent: "yes",
                    account: {},
                },
            }),
        ).toStrictEqual({ providerId: "p", scopes: [], extensionId: "e", options: { createIfNone: {} } });
        expect(parseWireAuthenticationGetSession({ providerId: "p", scopes: [], extensionId: "e" })).toStrictEqual({
            providerId: "p",
            scopes: [],
            extensionId: "e",
            options: {},
        });
        expect(
            parseWireAuthenticationGetSession({
                providerId: "p",
                scopes: [],
                extensionId: "e",
                options: { createIfNone: "yes" },
            }),
        ).toStrictEqual({ providerId: "p", scopes: [], extensionId: "e", options: {} });
        expect(parseWireAuthenticationGetSession({ providerId: "p", scopes: [1], extensionId: "e" })).toBeNull();
        expect(parseWireAuthenticationGetSession({ providerId: 1, scopes: [], extensionId: "e" })).toBeNull();
        expect(parseWireAuthenticationGetSession({ providerId: "p", scopes: [] })).toBeNull();
    });

    it("the host's provider requests", () => {
        expect(parseWireAuthenticationGetSessions({ id: "p", scopes: null })).toStrictEqual({ id: "p", scopes: null });
        expect(parseWireAuthenticationGetSessions({ id: "p", scopes: ["a"], account: ACCOUNT })).toStrictEqual({
            id: "p",
            scopes: ["a"],
            account: ACCOUNT,
        });
        expect(parseWireAuthenticationGetSessions({ id: "p" })).toBeNull();
        expect(parseWireAuthenticationGetSessions({ scopes: null })).toBeNull();
        expect(parseWireAuthenticationCreateSession({ id: "p", scopes: ["a"], account: ACCOUNT })).toStrictEqual({
            id: "p",
            scopes: ["a"],
            account: ACCOUNT,
        });
        expect(parseWireAuthenticationCreateSession({ id: "p", scopes: null })).toBeNull();
        expect(parseWireAuthenticationCreateSession({ scopes: [] })).toBeNull();
        expect(parseWireAuthenticationSessionsChanged({ id: "p", label: "P" })).toStrictEqual({ id: "p", label: "P" });
        expect(parseWireAuthenticationSessionsChanged({ label: "P" })).toBeNull();
        expect(parseWireAuthenticationSessionsChanged({ id: "p", label: "P", extensionIds: ["a.b"] })).toStrictEqual({
            id: "p",
            label: "P",
            extensionIds: ["a.b"],
        });
        expect(parseWireAuthenticationSessionsChanged({ id: "p", label: "P", extensionIds: [1] })).toStrictEqual({
            id: "p",
            label: "P",
        });
        expect(parseWireAuthenticationRemoveSession({ id: "p", sessionId: "s" })).toStrictEqual({
            id: "p",
            sessionId: "s",
        });
        expect(parseWireAuthenticationRemoveSession({ id: "p", sessionId: 1 })).toBeNull();
        expect(parseWireAuthenticationRemoveSession({ sessionId: "s" })).toBeNull();
    });

    it("the provider's change event: the sessions that are sessions, missing lists are empty", () => {
        expect(
            parseWireAuthenticationProviderSessionsChanged({ id: "p", added: [SESSION, 1], removed: [SESSION] }),
        ).toStrictEqual({ id: "p", added: [SESSION], removed: [SESSION] });
        expect(parseWireAuthenticationProviderSessionsChanged({ id: "p" })).toStrictEqual({
            id: "p",
            added: [],
            removed: [],
        });
        expect(parseWireAuthenticationProviderSessionsChanged({ added: [SESSION] })).toBeNull();
        expect(parseWireAuthenticationProviderSessionsChanged(null)).toBeNull();
    });
});
