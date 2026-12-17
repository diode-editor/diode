import { readFileSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { createAuthenticationTestSink, type IAuthenticationTestSink } from "../../../../../TestUtils/authentication.ts";
import {
    createExtensionTestHarness,
    extensionFixture,
    type IExtensionHarness,
} from "../../../../../TestUtils/ExtensionTestHarness.ts";
import { buildHtmlLanguageFeatures as buildBuiltins } from "../../../../../TestUtils/HtmlLanguageFeaturesHarness.ts";
import type { IClipboard } from "../../../../platform/clipboard/common/iClipboard.ts";
import type { IExtensionManifest } from "../../../../platform/extensions/common/iExtensionManifest.ts";
import { Container } from "../../../../platform/instantiation/common/diContainer.ts";
import type { IProgressStartOptions } from "../../../api/common/iExtensionWindowSinks.ts";
import type { IWireShowMessageRequest } from "../../../api/common/wireTypes.ts";
import { getCodeExchangeProxyEndpointsAction } from "../../../contrib/authentication/browser/actions/getCodeExchangeProxyEndpointsAction.ts";
import { computeActivationEvents } from "../common/activationEvents.ts";

import type { IExtensionRegistration } from "./iExtensionEntry.ts";

/**
 * The built-in GitHub Authentication (upstream's code, vendored) in a real extension host, GitHub behind a fake
 * `fetch` (`__fixtures__/githubFetchMock.cjs`). The flows are upstream's: device code, then PAT on request.
 */

const ID = "vscode.github-authentication";
const CONSUMER = "test.authConsumer";
const EXTENSION_DIR = fileURLToPath(new URL("../../../../../../extensions/github-authentication", import.meta.url));
const MANIFEST = JSON.parse(readFileSync(path.join(EXTENSION_DIR, "package.json"), "utf8")) as IExtensionManifest;

/** As the app registers the builtin: the real manifest and the activation events the app computes for it. */
function githubAuthentication(): IExtensionRegistration {
    return {
        id: ID,
        manifest: MANIFEST,
        mainPath: path.join(EXTENSION_DIR, "out/extension.cjs"),
        activationEvents: computeActivationEvents(MANIFEST, ID, true),
    };
}

type Answer = (message: IWireShowMessageRequest) => string | undefined;

interface IStarted {
    readonly harness: IExtensionHarness;
    readonly auth: IAuthenticationTestSink;
    readonly messages: IWireShowMessageRequest[];
    readonly progress: IProgressStartOptions[];
    readonly inputBoxes: { readonly prompt?: string; readonly placeHolder?: string }[];
    readonly clipboard: { text: string };
}

const started: IExtensionHarness[] = [];

beforeAll(buildBuiltins, 120_000);

afterEach(async () => {
    for (const harness of started.splice(0)) await harness.dispose();
});

/** `answer` picks a button of each message by its title (`undefined`: dismissed); `pat` is typed in the input box. */
async function start(answer: Answer, pat?: string): Promise<IStarted> {
    const messages: IWireShowMessageRequest[] = [];
    const progress: IProgressStartOptions[] = [];
    const inputBoxes: IStarted["inputBoxes"] = [];
    const clipboardState = { text: "" };
    const clipboard: IClipboard = {
        readText: () => Promise.resolve(clipboardState.text),
        writeText: (text) => {
            clipboardState.text = text;
            return Promise.resolve();
        },
    };
    const auth = createAuthenticationTestSink({ displayNames: { [CONSUMER]: "Auth Consumer" } });
    const providers = MANIFEST.contributes?.authentication as { id: string; label: string }[];
    auth.service.setDeclaredProviders(providers.map(({ id, label }) => ({ id, label })));
    const harness = await createExtensionTestHarness({
        extensions: [
            extensionFixture("test.githubFetchMock", "githubFetchMock.cjs"),
            githubAuthentication(),
            extensionFixture(CONSUMER, "authConsumer.cjs"),
            extensionFixture("test.inspector", "inspectsExtensions.cjs"),
        ],
        authenticationSink: auth.sink,
        clipboard,
        notificationSink: {
            showMessage: (request) => {
                messages.push(request);
                const title = answer(request);
                const index = request.items.findIndex((item) => item.title === title);
                return Promise.resolve(index === -1 ? undefined : index);
            },
            cancel: () => undefined,
        },
        progressSink: {
            start: (_handle, options) => {
                progress.push(options);
            },
            report: () => undefined,
            end: () => undefined,
        },
        quickInputSink: {
            showInputBox: (request) => {
                inputBoxes.push({ prompt: request.prompt, placeHolder: request.placeHolder });
                return Promise.resolve(pat);
            },
            showQuickPick: () => Promise.resolve(undefined),
            setQuickPickItems: () => undefined,
            cancel: () => undefined,
            updateQuickPick: () => undefined,
            disposeQuickPick: () => undefined,
        },
    });
    started.push(harness);
    harness.commandRegistry.register(getCodeExchangeProxyEndpointsAction.id, () =>
        getCodeExchangeProxyEndpointsAction.run(new Container()),
    );
    auth.service.setActivator((event) => harness.host.activateByEvent(event));
    return { harness, auth, messages, progress, inputBoxes, clipboard: clipboardState };
}

function getSession(harness: IExtensionHarness, providerId: string, scopes: string[]): Promise<unknown> {
    return Promise.resolve(
        harness.commandRegistry.execute(`${CONSUMER}.getSession`, providerId, scopes, { createIfNone: true }),
    );
}

async function requests(harness: IExtensionHarness): Promise<unknown> {
    return harness.commandRegistry.execute("test.githubFetchMock.requests");
}

const COPY_AND_CONTINUE = "Copy & Continue to Browser";

describe("ExtensionHost — the built-in GitHub Authentication (upstream's device code and PAT flows)", () => {
    it("other extensions see it by its id (GitLens checks); it starts only on the first sign-in request", async () => {
        const { harness } = await start(() => undefined);
        const seen = (): Promise<unknown> =>
            harness.commandRegistry.execute("test.extensions.get", ID) as Promise<unknown>;
        await expect(seen()).resolves.toEqual(expect.objectContaining({ id: ID, isActive: false }));
        expect(harness.host.hasExtension("test.githubFetchMock")).toBe(true);
        expect(harness.host.hasExtension(ID)).toBe(false);

        await expect(
            harness.commandRegistry.execute(`${CONSUMER}.getAccounts`, "github") as Promise<unknown>,
        ).resolves.toEqual([]);
        expect(harness.host.hasExtension(ID)).toBe(true);
        await expect(seen()).resolves.toEqual(expect.objectContaining({ id: ID, isActive: true }));
    });

    it("device code: the code in a modal and on the clipboard, a cancellable progress with it, then the session", async () => {
        const { harness, messages, progress, clipboard } = await start(() => COPY_AND_CONTINUE);

        await expect(getSession(harness, "github", ["read:user"])).resolves.toEqual({
            account: "octocat",
            token: "gho_device",
        });

        expect(messages).toEqual([
            expect.objectContaining({
                severity: "info",
                message: "Your Code: ABCD-1234",
                detail: "To finish authenticating, navigate to GitHub and paste in the above one-time code.",
                modal: true,
                items: [{ title: COPY_AND_CONTINUE, isCloseAffordance: false }],
            }),
        ]);
        expect(clipboard.text).toBe("ABCD-1234");
        expect(progress).toEqual([
            expect.objectContaining({
                title: "Open [https://github.com/login/device](https://github.com/login/device) in a new tab and paste your one-time code: ABCD-1234",
                cancellable: true,
            }),
        ]);
        // Diode's own OAuth App, not upstream's "Visual Studio Code".
        expect(await requests(harness)).toEqual([
            "POST https://github.com/login/device/code?client_id=Ov23liiJNcIzSUJPHF4M&scope=read:user",
            "POST https://github.com/login/oauth/access_token?client_id=Ov23liiJNcIzSUJPHF4M&device_code=device-1&grant_type=urn:ietf:params:oauth:grant-type:device_code",
            "POST https://github.com/login/oauth/access_token?client_id=Ov23liiJNcIzSUJPHF4M&device_code=device-1&grant_type=urn:ietf:params:oauth:grant-type:device_code",
            "GET https://api.github.com/user",
        ]);

        // The provider keeps it: the next request is silent.
        await expect(getSession(harness, "github", ["read:user"])).resolves.toEqual({
            account: "octocat",
            token: "gho_device",
        });
        expect(messages).toHaveLength(1);
    });

    it("declining the code offers a personal access token; its scopes are checked, the account is its user", async () => {
        const { harness, messages, inputBoxes } = await start(
            (message) =>
                ({
                    "Your Code: ABCD-1234": undefined,
                    "Continue to GitHub to create a Personal Access Token (PAT)": "Continue to GitHub",
                })[message.message] ?? "Yes",
            "ghp_valid",
        );

        await expect(getSession(harness, "github", ["repo"])).resolves.toEqual({
            account: "hubot",
            token: "ghp_valid",
        });

        expect(messages.map(({ message, modal }) => ({ message, modal }))).toEqual([
            { message: "Your Code: ABCD-1234", modal: true },
            {
                message: "Having trouble logging in? Would you like to try a different way? (personal access token)",
                modal: false,
            },
            { message: "Continue to GitHub to create a Personal Access Token (PAT)", modal: true },
        ]);
        expect(messages[1].items.map((item) => item.title)).toEqual(["Yes", "No"]);
        expect(inputBoxes).toEqual([{ prompt: "GitHub Personal Access Token - repo", placeHolder: "ghp_1a2b3c4..." }]);
    });

    it("a token GitHub refuses fails the sign-in; No to another way is a plain cancellation", async () => {
        const bad = await start(
            (message) =>
                message.modal ? (message.message.startsWith("Your Code") ? undefined : "Continue to GitHub") : "Yes",
            "ghp_wrong",
        );
        await expect(getSession(bad.harness, "github", ["repo"])).resolves.toEqual({
            error: "No auth flow succeeded.",
        });

        const declined = await start((message) => (message.modal ? undefined : "No"));
        await expect(getSession(declined.harness, "github", ["repo"])).resolves.toEqual({ error: "Cancelled" });
    });

    it("github-enterprise without github-enterprise.uri refuses to sign in, as upstream's NullAuthProvider", async () => {
        const { harness } = await start(() => undefined);
        await expect(getSession(harness, "github-enterprise", ["repo"])).resolves.toEqual({
            error: '"github-enterprise.uri" not set',
        });
    });
});
