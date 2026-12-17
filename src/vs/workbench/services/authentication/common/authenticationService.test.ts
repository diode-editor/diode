import { afterEach, describe, expect, it, vi } from "vitest";

import { CancellationTokenSource } from "../../../../base/common/cancellation.ts";
import { ActivationKind, type IExtensionService } from "../../extensions/common/extensions.ts";

import type { AuthenticationSession, IAuthenticationProvider } from "./authentication.ts";
import {
    AuthenticationService,
    bindExtensionAuthentication,
    PROVIDER_REGISTRATION_TIMEOUT_MS,
} from "./authenticationService.ts";

function session(label: string, id = label): AuthenticationSession {
    return { id, accessToken: `t-${label}`, account: { id: label, label }, scopes: [] };
}

function provider(id: string, sessions: AuthenticationSession[] = [], label = id): IAuthenticationProvider {
    return {
        id,
        label,
        supportsMultipleAccounts: false,
        getSessions: vi.fn(() => Promise.resolve(sessions)),
        createSession: vi.fn((_scopes: readonly string[]) => Promise.resolve(session("new"))),
        removeSession: vi.fn(() => Promise.resolve()),
    };
}

afterEach(() => {
    vi.useRealTimers();
});

describe("AuthenticationService — the registry of the extensions' providers", () => {
    it("a registered provider answers at once, without activation; disposing removes only itself", async () => {
        const service = new AuthenticationService();
        const activate = vi.fn(() => Promise.resolve());
        service.setActivator(activate);
        const first = provider("p", [session("a")]);
        const registration = service.registerAuthenticationProvider(first);

        await expect(service.getSessions("p", ["s"])).resolves.toEqual([session("a")]);
        expect(first.getSessions).toHaveBeenCalledWith(["s"], undefined, expect.anything());
        expect(activate).not.toHaveBeenCalled();

        const unregistered = vi.fn();
        service.onDidUnregisterAuthenticationProvider(unregistered);
        const second = provider("p");
        const secondRegistration = service.registerAuthenticationProvider(second);
        registration.dispose();
        expect(service.getProvider("p")).toBe(second);
        expect(unregistered).not.toHaveBeenCalled();
        secondRegistration.dispose();
        secondRegistration.dispose();
        expect(unregistered).toHaveBeenCalledExactlyOnceWith("p");
    });

    it("getProvider of an unknown id throws upstream's text", () => {
        expect(() => new AuthenticationService().getProvider("x")).toThrow(
            "No authentication provider 'x' is currently registered.",
        );
    });

    it("a missing provider activates onAuthenticationRequest:<id> and is used once it registers", async () => {
        const service = new AuthenticationService();
        const registered = provider("p", [session("a")]);
        service.setActivator((event) => {
            expect(event).toBe("onAuthenticationRequest:p");
            service.registerAuthenticationProvider(provider("other"));
            service.registerAuthenticationProvider(registered);
            return Promise.resolve();
        });
        await expect(service.ensureProvider("p")).resolves.toBe(registered);
    });

    it("a declared provider registering during the grace period after activation is still taken", async () => {
        vi.useFakeTimers();
        const service = new AuthenticationService();
        service.setDeclaredProviders([
            { id: "q", label: "Q" },
            { id: "p", label: "P" },
        ]);
        service.setActivator(() => Promise.resolve());
        const pending = service.ensureProvider("p");
        await vi.advanceTimersByTimeAsync(1);
        // Another provider does not end the wait.
        service.registerAuthenticationProvider(provider("q"));
        await vi.advanceTimersByTimeAsync(PROVIDER_REGISTRATION_TIMEOUT_MS - 2);
        const late = provider("p");
        service.registerAuthenticationProvider(late);
        await expect(pending).resolves.toBe(late);
    });

    it("a declared provider with no registration within 5000 ms after the activation: upstream's timeout text", async () => {
        vi.useFakeTimers();
        const service = new AuthenticationService();
        service.setDeclaredProviders([{ id: "p", label: "P" }]);
        service.setActivator(() => Promise.resolve());
        const pending = service.ensureProvider("p");
        const outcome = expect(pending).rejects.toThrow(
            "Timed out waiting for authentication provider 'p' to register.",
        );
        await vi.advanceTimersByTimeAsync(PROVIDER_REGISTRATION_TIMEOUT_MS - 1);
        let settled = false;
        void pending.catch(() => {
            settled = true;
        });
        await vi.advanceTimersByTimeAsync(0);
        expect(settled).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        await outcome;
    });

    it("the wait lets go of the cancellation token once the provider is there", async () => {
        const service = new AuthenticationService();
        expect(service.declaredProviders).toEqual([]);
        service.setActivator(() => {
            service.registerAuthenticationProvider(provider("p"));
            return Promise.resolve();
        });
        const dispose = vi.fn();
        const token = { isCancellationRequested: false, onCancellationRequested: () => ({ dispose }) };
        await service.ensureProvider("p", token as never);
        expect(dispose).toHaveBeenCalledOnce();
    });

    it("without an activator a declared provider is only waited for, then times out", async () => {
        vi.useFakeTimers();
        const service = new AuthenticationService();
        service.setDeclaredProviders([{ id: "p", label: "P" }]);
        const pending = service.ensureProvider("p");
        const outcome = expect(pending).rejects.toThrow(
            "Timed out waiting for authentication provider 'p' to register.",
        );
        await vi.advanceTimersByTimeAsync(PROVIDER_REGISTRATION_TIMEOUT_MS);
        await outcome;
    });

    it("a provider nobody declares and the activation did not register fails at once, without the grace period", async () => {
        // vscode-buf asks `github` silently under its own 5 s fetch timeout; Diode has no built-in `github`.
        vi.useFakeTimers();
        const service = new AuthenticationService();
        service.setDeclaredProviders([{ id: "q", label: "Q" }]);
        const activate = vi.fn(() => Promise.resolve());
        service.setActivator(activate);
        const pending = service.ensureProvider("github");
        const outcome = expect(pending).rejects.toThrow("No authentication provider 'github' is currently registered.");
        await vi.advanceTimersByTimeAsync(0);
        await outcome;
        expect(activate).toHaveBeenCalledExactlyOnceWith("onAuthenticationRequest:github");
    });

    it("an undeclared provider registered by its activation is taken", async () => {
        const service = new AuthenticationService();
        const registered = provider("p");
        service.setActivator(() => {
            service.registerAuthenticationProvider(registered);
            return Promise.resolve();
        });
        await expect(service.ensureProvider("p")).resolves.toBe(registered);
    });

    it("a cancelled request stops waiting for the provider", async () => {
        const service = new AuthenticationService();
        service.setActivator(() => new Promise(() => undefined));
        const source = new CancellationTokenSource();
        const pending = service.ensureProvider("p", source.token);
        source.cancel();
        await expect(pending).rejects.toThrow("Canceled");
    });

    it("getAccounts: unique by label, in session order, over every session of the provider", async () => {
        const service = new AuthenticationService();
        const registered = provider("p", [session("a", "1"), session("b", "2"), session("a", "3")]);
        service.registerAuthenticationProvider(registered);
        await expect(service.getAccounts("p")).resolves.toEqual([session("a").account, session("b").account]);
        expect(registered.getSessions).toHaveBeenCalledWith(undefined, undefined, expect.anything());
    });

    it("createSession goes to the provider with the account", async () => {
        const service = new AuthenticationService();
        const registered = provider("p");
        service.registerAuthenticationProvider(registered);
        await expect(service.createSession("p", ["s"], { id: "a", label: "a" })).resolves.toEqual(session("new"));
        expect(registered.createSession).toHaveBeenCalledWith(["s"], { id: "a", label: "a" }, expect.anything());
    });

    it("removeSession goes to the registered provider; an unregistered one rejects, declared or not", async () => {
        const service = new AuthenticationService();
        const registered = provider("p");
        service.setDeclaredProviders([{ id: "q", label: "Q" }]);
        service.registerAuthenticationProvider(registered);
        await service.removeSession("p", "s1");
        expect(registered.removeSession).toHaveBeenCalledExactlyOnceWith("s1");
        await expect(service.removeSession("q", "s1")).rejects.toThrow(
            "No authentication provider 'q' is currently registered.",
        );
    });

    it("getProviderIds: the registered providers only, not the declared ones", () => {
        const service = new AuthenticationService();
        service.setDeclaredProviders([{ id: "q", label: "Q" }]);
        expect(service.getProviderIds()).toEqual([]);
        service.registerAuthenticationProvider(provider("p"));
        const registration = service.registerAuthenticationProvider(provider("r"));
        expect(service.getProviderIds()).toEqual(["p", "r"]);
        registration.dispose();
        expect(service.getProviderIds()).toEqual(["p"]);
    });

    it("fireSessionsChanged reaches the listeners", () => {
        const service = new AuthenticationService();
        const listener = vi.fn();
        service.onDidChangeSessions(listener);
        service.fireSessionsChanged("p", "P", { added: [session("a")], removed: [] });
        expect(listener).toHaveBeenCalledExactlyOnceWith({
            providerId: "p",
            label: "P",
            event: { added: [session("a")], removed: [] },
        });
    });
});

describe("bindExtensionAuthentication — contributes.authentication of the manifests", () => {
    function extensions(
        list: { id: string; authentication: unknown }[],
        activateByEvent = vi.fn(() => Promise.resolve()),
    ): IExtensionService {
        return {
            extensions: list.map(({ id, authentication }) => ({
                id,
                manifest: { name: id, publisher: "p", version: "1.0.0", contributes: { authentication } },
            })),
            activateByEvent,
        } as unknown as IExtensionService;
    }

    it("valid entries are declared; missing id/label and duplicates are reported with upstream's texts", () => {
        const service = new AuthenticationService();
        const warn = vi.fn();
        bindExtensionAuthentication(
            service,
            extensions([
                {
                    id: "a.ext",
                    authentication: [{ id: "one", label: "One" }, { label: "No id" }, { id: " ", label: "x" }],
                },
                {
                    id: "b.ext",
                    authentication: [
                        { id: "two" },
                        { id: "one", label: "Again" },
                        null,
                        { id: "three", label: " " },
                        { id: "four", label: "Four" },
                    ],
                },
                { id: "c.ext", authentication: { id: "not-an-array", label: "x" } },
            ]),
            { warn } as never,
        );
        expect(service.declaredProviders).toEqual([
            { id: "one", label: "One" },
            { id: "four", label: "Four" },
        ]);
        expect(warn.mock.calls.map(([message]) => message as string)).toEqual([
            "a.ext: An authentication contribution must specify an id.",
            "a.ext: An authentication contribution must specify an id.",
            "b.ext: An authentication contribution must specify a label.",
            "b.ext: This authentication id 'one' has already been registered",
            "b.ext: An authentication contribution must specify an id.",
            "b.ext: An authentication contribution must specify a label.",
        ]);
    });

    it("the activator is the extension service", async () => {
        const service = new AuthenticationService();
        const activateByEvent = vi.fn(() => {
            service.registerAuthenticationProvider(provider("p"));
            return Promise.resolve();
        });
        bindExtensionAuthentication(service, extensions([], activateByEvent), { warn: vi.fn() } as never);
        await service.ensureProvider("p");
        // Immediate: the request may come from inside another extension's `activate()`, which the barrier waits for.
        expect(activateByEvent).toHaveBeenCalledExactlyOnceWith("onAuthenticationRequest:p", ActivationKind.Immediate);
    });
});
