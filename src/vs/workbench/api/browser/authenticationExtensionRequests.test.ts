import { describe, expect, it, vi } from "vitest";

import { createAuthenticationTestSink } from "../../../../TestUtils/authentication.ts";
import { CancellationTokenNone } from "../../../base/common/cancellation.ts";
import type { AuthenticationSession } from "../../services/authentication/common/authentication.ts";
import type { IWireAuthenticationGetSessionOptions } from "../common/authenticationWireTypes.ts";

const A = "pub.a";
const B = "pub.b";

function session(label: string, scopes: readonly string[], id = `${label}-${scopes.join(",")}`): AuthenticationSession {
    return { id, accessToken: `t-${label}`, account: { id: label, label }, scopes: [...scopes] };
}

/**
 * A provider over the production sink that announces what it adds, as an extension's provider does over the wire.
 * `next` names the account `createSession` signs in to; `"throw"` fails it. `announce: false` — a provider that
 * does not fire its event.
 */
function setup(options: { multi?: boolean; sessions?: AuthenticationSession[] } = {}) {
    const warn = vi.fn();
    const auth = createAuthenticationTestSink({
        displayNames: { [A]: "Ext A", [B]: "Ext B" },
        logger: { warn } as never,
    });
    const sessions = [...(options.sessions ?? [])];
    const state = { next: "alice", announce: true };
    const createSession = vi.fn((scopes: readonly string[]) => {
        if (state.next === "throw") return Promise.reject(new Error("the provider failed"));
        const created = session(state.next, scopes);
        sessions.push(created);
        if (state.announce) auth.sink.didChangeSessions({ id: "p", added: [created], removed: [] });
        return Promise.resolve(created);
    });
    const registration = auth.sink.registerProvider(
        { id: "p", label: "P", supportsMultipleAccounts: options.multi === true },
        {
            getSessions: (scopes) =>
                Promise.resolve(
                    sessions.filter((s) => scopes === undefined || scopes.every((scope) => s.scopes.includes(scope))),
                ),
            createSession,
            removeSession: () => Promise.resolve(),
        },
    );
    // The fake provider is not in a manifest: only the requests' own warnings count.
    warn.mockClear();
    const get = (extensionId: string, scopes: string[] = ["read"], opts: IWireAuthenticationGetSessionOptions = {}) =>
        auth.sink.getSession({ providerId: "p", scopes, extensionId, options: opts }, CancellationTokenNone);
    const labels = () => auth.requests.requests.map((request) => request.label);
    const run = (label: string) => {
        const request = auth.requests.requests.find((r) => r.label === label);
        if (request === undefined) throw new Error(`no request ${label}`);
        return request.run();
    };
    const remove = (removed: AuthenticationSession) => {
        sessions.splice(sessions.indexOf(removed), 1);
        auth.sink.didChangeSessions({ id: "p", added: [], removed: [removed] });
    };
    return { ...auth, sessions, state, createSession, registration, get, labels, run, remove, warn };
}

const SIGN_IN_A = "Sign in with P to use Ext A (1)";
const SIGN_IN_B = "Sign in with P to use Ext B (1)";
const GRANT_A = "Grant access to P for Ext A... (1)";
const GRANT_B = "Grant access to P for Ext B... (1)";

describe("AuthenticationExtensionRequests — upstream's sign-in and access requests", () => {
    it("a passive getSession without sessions leaves one sign-in request; silent leaves none; a repeat adds nothing", async () => {
        const { get, labels, requests } = setup();
        await expect(get(A, ["read"], { silent: true })).resolves.toBeUndefined();
        expect(labels()).toEqual([]);

        await expect(get(A)).resolves.toBeUndefined();
        const changes = vi.fn();
        requests.onDidChange(changes);
        await expect(get(A)).resolves.toBeUndefined();
        expect(labels()).toEqual([SIGN_IN_A]);
        expect(requests.requests.map((request) => request.group)).toEqual(["2_signInRequests"]);
        expect(changes).not.toHaveBeenCalled();
    });

    it("two extensions on the same scopes: two entries; signing in through one settles both, access only for it", async () => {
        const { get, labels, run, access, ui } = setup();
        await get(A, ["read", "write"]);
        await get(B, ["read", "write"]);
        await get(B, ["read", "write"]);
        expect(labels()).toEqual([SIGN_IN_A, SIGN_IN_B]);

        await run(SIGN_IN_B);
        expect(labels()).toEqual([]);
        expect(access.isAccessAllowed("p", "alice", B)).toBe(true);
        expect(access.getAccountPreference(B, "p")).toBe("alice");
        expect(access.isAccessAllowed("p", "alice", A)).toBeUndefined();
        expect(ui.prompts).toEqual([]);

        // B gets the session silently now; A is asked for access.
        await expect(get(B, ["read", "write"])).resolves.toEqual(session("alice", ["read", "write"]));
        await expect(get(A, ["read", "write"])).resolves.toBeUndefined();
        expect(labels()).toEqual([GRANT_A]);
    });

    it("a sign-in tells the extensions: the provider's event, the access change, then the preference to its own", async () => {
        const { get, run, sink } = setup();
        const events = vi.fn();
        sink.onDidChangeSessions(events);
        await get(A);
        await run(SIGN_IN_A);
        expect(events.mock.calls).toEqual([
            [{ id: "p", label: "P" }],
            [{ id: "p", label: "P" }],
            [{ id: "p", label: "P", extensionIds: ["pub.a"] }],
        ]);
    });

    it("a session with other scopes settles nothing; one with the same scopes in another order does", async () => {
        const { get, labels, sink } = setup();
        await get(A, ["b", "a"]);
        await get(B, []);
        sink.didChangeSessions({ id: "p", added: [session("x", ["a"])], removed: [] });
        sink.didChangeSessions({ id: "q", added: [session("x", ["a", "b"])], removed: [] });
        expect(labels()).toEqual([SIGN_IN_A, SIGN_IN_B]);

        sink.didChangeSessions({ id: "p", added: [session("x", ["a", "b"])], removed: [] });
        expect(labels()).toEqual([SIGN_IN_B]);
        sink.didChangeSessions({ id: "p", added: [session("x", [])], removed: [] });
        expect(labels()).toEqual([]);

        // The other way round: the request in order, the session's scopes not.
        await get(A, ["c", "d"]);
        sink.didChangeSessions({ id: "p", added: [session("x", ["d", "c"])], removed: [] });
        expect(labels()).toEqual([]);
    });

    it("scopes are told apart as a list, not as glued text", async () => {
        const { get, labels, sink } = setup();
        await get(A, ["ab"]);
        await get(B, ["a", "b"]);
        sink.didChangeSessions({ id: "p", added: [session("x", ["a", "b"])], removed: [] });
        expect(labels()).toEqual([SIGN_IN_A]);
    });

    it("a failed sign-in keeps the request and logs it", async () => {
        const { get, labels, run, state, warn } = setup();
        await get(A);
        state.next = "throw";
        await expect(run(SIGN_IN_A)).resolves.toBeUndefined();
        expect(labels()).toEqual([SIGN_IN_A]);
        expect(warn).toHaveBeenCalledWith("Authentication request: Error: the provider failed");
    });

    it("createIfNone through the consent prompt settles the pending sign-in request of those scopes itself", async () => {
        const { get, labels, state } = setup();
        state.announce = false;
        await get(A, ["read"]);
        await get(B, ["other"]);
        await expect(get(A, ["read"], { createIfNone: true })).resolves.toEqual(session("alice", ["read"]));
        expect(labels()).toEqual([SIGN_IN_B]);
    });

    it("a session without access: Allow grants it and tells the extensions; the request goes away", async () => {
        const { get, labels, run, ui, access, usage, sink, requests } = setup({
            sessions: [session("demo", ["read"])],
        });
        await expect(get(A)).resolves.toBeUndefined();
        const changes = vi.fn();
        requests.onDidChange(changes);
        await get(A);
        expect(labels()).toEqual([GRANT_A]);
        expect(requests.requests.map((request) => request.group)).toEqual(["3_accessRequests"]);
        expect(changes).not.toHaveBeenCalled();

        const events = vi.fn();
        sink.onDidChangeSessions(events);
        ui.onPrompt = () => 0;
        await run(GRANT_A);
        expect(ui.prompts).toEqual([
            {
                severity: "info",
                message: "The extension 'Ext A' wants to access the P account 'demo'.",
                buttons: ["Allow", "Deny", "Cancel"],
            },
        ]);
        expect(access.isAccessAllowed("p", "demo", A)).toBe(true);
        // Upstream's prompt remembers the answer, not the account preference.
        expect(access.getAccountPreference(A, "p")).toBeUndefined();
        // Upstream `completeSessionAccessRequest`: the granted account counts as used.
        expect(usage.readAccountUsages("p", "demo")).toEqual([
            { extensionId: A, extensionName: "Ext A", scopes: ["read"], lastUsed: expect.any(Number) as number },
        ]);
        expect(events).toHaveBeenCalledWith({ id: "p", label: "P" });
        expect(labels()).toEqual([]);
        await expect(get(A)).resolves.toEqual(session("demo", ["read"]));
    });

    it("Deny remembers the refusal: silent stays undefined, a passive call asks again", async () => {
        const { get, labels, run, ui, access, usage } = setup({ sessions: [session("demo", ["read"])] });
        await get(A);
        ui.onPrompt = () => 1;
        await run(GRANT_A);
        expect(access.isAccessAllowed("p", "demo", A)).toBe(false);
        expect(usage.readAccountUsages("p", "demo")).toEqual([]);
        expect(labels()).toEqual([]);
        await expect(get(A, ["read"], { silent: true })).resolves.toBeUndefined();
        expect(labels()).toEqual([]);
        await get(A);
        expect(labels()).toEqual([GRANT_A]);
    });

    it("Escape on the access question changes nothing", async () => {
        const { get, labels, run, ui, access } = setup({ sessions: [session("demo", ["read"])] });
        await get(A);
        ui.onPrompt = () => 2;
        await run(GRANT_A);
        ui.onPrompt = () => undefined;
        await run(GRANT_A);
        expect(access.isAccessAllowed("p", "demo", A)).toBeUndefined();
        expect(labels()).toEqual([GRANT_A]);
    });

    it("a multi-account provider asks with the account pick; Escape keeps the request", async () => {
        const { get, labels, run, ui, access, usage } = setup({
            multi: true,
            sessions: [session("one", ["read"]), session("two", ["read"])],
        });
        await get(A);
        await get(B);
        expect(labels()).toEqual([GRANT_A, GRANT_B]);

        await run(GRANT_A);
        expect(ui.picks[0]?.items).toEqual(["one", "two", "Sign in to another account"]);
        expect(labels()).toEqual([GRANT_A, GRANT_B]);

        ui.onPick = () => 1;
        await run(GRANT_A);
        expect(access.isAccessAllowed("p", "two", A)).toBe(true);
        expect(access.getAccountPreference(A, "p")).toBe("two");
        expect(usage.readAccountUsages("p", "two").map((use) => use.extensionId)).toEqual([A]);
        expect(usage.readAccountUsages("p", "one")).toEqual([]);
        expect(labels()).toEqual([GRANT_B]);
        await expect(get(A)).resolves.toEqual(session("two", ["read"]));
    });

    it("removed sessions leave the access request; the last one takes it away", async () => {
        const first = session("demo", ["read"]);
        const second = session("demo", ["read", "x"], "second");
        const { get, labels, remove } = setup({ sessions: [first, second] });
        await get(A);
        remove(first);
        expect(labels()).toEqual([GRANT_A]);
        remove(second);
        expect(labels()).toEqual([]);
    });

    it("a request settled meanwhile does nothing when chosen from an open list", async () => {
        const { get, requests, remove, ui, warn } = setup({ sessions: [session("demo", ["read"])] });
        await get(A);
        const [stale] = requests.requests;
        remove(session("demo", ["read"]));
        await stale.run();
        expect(ui.prompts).toEqual([]);
        expect(warn).not.toHaveBeenCalled();
    });

    it("an access request of a provider gone meanwhile does nothing when chosen", async () => {
        const { get, requests, registration, ui, warn } = setup({ sessions: [session("demo", ["read"])] });
        await get(A);
        const [stale] = requests.requests;
        registration.dispose();
        await stale.run();
        expect(ui.prompts).toEqual([]);
        expect(warn).not.toHaveBeenCalled();
    });

    it("the provider going away while the question is open: the answer is remembered, nothing fails", async () => {
        const { get, labels, run, ui, access, registration, warn } = setup({ sessions: [session("demo", ["read"])] });
        await get(A);
        ui.onPrompt = () => {
            registration.dispose();
            return 0;
        };
        await run(GRANT_A);
        expect(access.isAccessAllowed("p", "demo", A)).toBe(true);
        expect(labels()).toEqual([]);
        expect(warn).not.toHaveBeenCalled();
    });

    it("the provider going away (its subprocess died) takes all its requests away", async () => {
        const { get, labels, registration, sessions } = setup();
        await get(A);
        sessions.push(session("demo", ["other"]));
        await get(B, ["other"]);
        expect(labels()).toEqual([SIGN_IN_A, GRANT_B]);
        registration.dispose();
        expect(labels()).toEqual([]);
    });

    it("disposing the sink takes its requests away", async () => {
        const { get, labels, sink } = setup();
        await get(A);
        sink.dispose();
        expect(labels()).toEqual([]);
    });
});
