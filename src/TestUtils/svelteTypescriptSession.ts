import * as path from "node:path";

import { Uri } from "../vs/base/common/uri.ts";
import type { ICompletionRequest } from "../vs/editor/common/languages/iCompletionSource.ts";
import { type ILanguageService, NULL_LANGUAGE_SERVICE } from "../vs/editor/common/languages/iLanguageService.ts";
import type { INotificationRequest } from "../vs/workbench/api/common/iExtensionWindowSinks.ts";

import { until } from "./basedpyrightFixture.ts";
import {
    activatingLanguageService,
    createExtensionTestHarness,
    documentVersion,
    type IExtensionHarness,
    provideCompletions,
} from "./ExtensionTestHarness.ts";
import { type IInstalledSvelte, linkSvelteRuntime, svelteSampleFiles } from "./svelteFixture.ts";
import { waitUntil } from "./timing.ts";
import { typescriptLspRegistration } from "./typescriptLspFixture.ts";

const WAIT_MS = 90_000;

/** `.svelte` goes to the Svelte client, the rest to the built-in TypeScript one, as the app's language registry does. */
function languageOf(filePath: string): string {
    return filePath.endsWith(".svelte") ? "svelte" : "typescript";
}

const LANGUAGE_SERVICE: ILanguageService = { ...NULL_LANGUAGE_SERVICE, getLanguageIdForResource: languageOf };

export interface ISvelteTypescriptSession {
    readonly harness: IExtensionHarness;
    readonly output: readonly string[];
    readonly toasts: readonly INotificationRequest[];
    uriOf(name: string): string;
    /** Opens `name`: its language activates the extensions, as opening a file in the app does. */
    open(name: string): void;
    /** The position of `needle` in `main.ts`, `offset` characters into it. */
    at(needle: string, offset?: number): ICompletionRequest;
    /** Answers the notification that offers `title`: until then it waits, as for a user who has not looked yet. */
    answer(title: string): Promise<void>;
    /**
     * Waits for the props of `Button.svelte` in the completion inside `new Button({ props: { lab|el } })` of `main.ts`
     * to show or to be gone. Without the plugin the props are untyped and TypeScript offers the globals instead: an
     * empty list is not an answer yet. The syntax tsserver, which answers while the project loads, gets no
     * `configurePlugin` (upstream routes it the same way), so a turned-off plugin may answer for a moment: absence
     * is awaited, not sampled.
     */
    untilProps(present: boolean): Promise<void>;
    untilStarted(): Promise<void>;
    /** Starts of the TypeScript server: a plugin configuration must not restart it. */
    starts(): number;
}

/**
 * The Svelte sample with `svelte` in its `node_modules`, stock svelte.svelte-vscode and the built-in TypeScript;
 * `settings` are what both extensions read. Opens `first`: its language activates the extensions.
 */
export async function withSvelteAndTypescript(
    installed: IInstalledSvelte,
    settings: Readonly<Record<string, unknown>>,
    first: "main.ts" | "App.svelte",
    run: (session: ISvelteTypescriptSession) => Promise<void>,
): Promise<void> {
    const output: string[] = [];
    const toasts: INotificationRequest[] = [];
    const choices = new Map<INotificationRequest, (index: number) => void>();
    const files = svelteSampleFiles();
    const harness = await createExtensionTestHarness({
        languageService: activatingLanguageService(LANGUAGE_SERVICE),
        activateEvents: [],
        configuration: settings,
        outputSink: {
            append: (_channel, _label, _level, value) => output.push(value),
            /* v8 ignore start -- test helper: nothing asks to reveal a channel here */
            show: () => undefined,
            clear: () => undefined,
            hide: () => undefined,
            /* v8 ignore stop */
        },
        notificationSink: {
            showMessage: (request) =>
                new Promise((resolve) => {
                    toasts.push(request);
                    choices.set(request, resolve);
                }),
            /* v8 ignore start -- test helper: no extension here cancels a message */
            cancel: () => undefined,
            /* v8 ignore stop */
        },
        extensions: [typescriptLspRegistration(), installed.registration],
    });
    try {
        for (const [name, content] of Object.entries(files)) harness.writeFile(name, content);
        linkSvelteRuntime(installed.extensionPath, harness.tmpDir);
        const uriOf = (name: string): string => Uri.file(path.join(harness.tmpDir, name)).toString();
        const open = (name: string): void => {
            harness.group.openFile(path.join(harness.tmpDir, name));
        };
        const main = files["main.ts"].split("\n");
        const at = (needle: string, offset = 0): ICompletionRequest => {
            const line = main.findIndex((text) => text.includes(needle));
            /* v8 ignore start -- test helper: a needle that is not in the file is a mistake in the test */
            if (line < 0) throw new Error(`"${needle}" is not in main.ts`);
            /* v8 ignore stop */
            const uri = uriOf("main.ts");
            return {
                uri,
                languageId: "typescript",
                versionId: documentVersion(harness, uri),
                line,
                character: main[line].indexOf(needle) + offset,
            };
        };
        const starts = (): number =>
            output.filter((line) => line.startsWith("diodeTypescript: language server started")).length;
        open(first);
        await run({
            harness,
            output,
            toasts,
            uriOf,
            open,
            at,
            starts,
            answer: async (title) => {
                const offers = (request: INotificationRequest): boolean =>
                    request.items.some((item) => item.title === title);
                await waitUntil(`the notification with ${title}`, () => toasts.some(offers), WAIT_MS);
                const [toast] = toasts.filter(offers);
                choices.get(toast)?.(toast.items.findIndex((item) => item.title === title));
            },
            untilProps: async (present) => {
                await until(
                    present ? "the props of Button" : "the props gone",
                    async () => {
                        const result = await provideCompletions(harness, at("label:", 3));
                        const labels = result.items.map((item) => item.label);
                        return labels.length > 0 && labels.includes("label") === present ? true : null;
                    },
                    WAIT_MS,
                );
            },
            untilStarted: async () => {
                await until("the TypeScript server", () => (starts() > 0 ? true : null), WAIT_MS);
            },
        });
    } finally {
        await harness.dispose();
    }
}
