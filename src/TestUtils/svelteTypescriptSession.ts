import * as path from "node:path";

import { Uri } from "../vs/base/common/uri.ts";
import { type ILanguageService, NULL_LANGUAGE_SERVICE } from "../vs/editor/common/languages/iLanguageService.ts";
import type { INotificationRequest } from "../vs/workbench/api/common/iExtensionWindowSinks.ts";

import { until } from "./basedpyrightFixture.ts";
import {
    createExtensionTestHarness,
    documentVersion,
    type IExtensionHarness,
    provideCompletions,
} from "./ExtensionTestHarness.ts";
import { type IInstalledSvelte, linkSvelteRuntime, svelteSampleFiles } from "./svelteFixture.ts";
import { typescriptLspRegistration } from "./typescriptLspFixture.ts";

/** `.svelte` goes to the Svelte client, the rest to the built-in TypeScript one, as the app's language registry does. */
const LANGUAGE_SERVICE: ILanguageService = {
    ...NULL_LANGUAGE_SERVICE,
    getLanguageIdForResource: (filePath) => (filePath.endsWith(".svelte") ? "svelte" : "typescript"),
};

const WAIT_MS = 90_000;

export interface ISvelteTypescriptPosition {
    readonly uri: string;
    readonly languageId: string;
    readonly versionId: number;
    readonly line: number;
    readonly character: number;
}

export interface ISvelteTypescriptSession {
    readonly harness: IExtensionHarness;
    readonly output: readonly string[];
    readonly toasts: readonly INotificationRequest[];
    uriOf(name: string): string;
    /** Opens `name` and fires its `onLanguage` event, as opening a file in the app does. */
    open(name: string): Promise<void>;
    /** The position of `needle` in the open file `name`, `offset` characters into it. */
    at(name: string, needle: string, offset?: number): ISvelteTypescriptPosition;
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
        languageService: LANGUAGE_SERVICE,
        activateEvents: [],
        configuration: settings,
        outputSink: {
            append: (_channel, _label, _level, value) => output.push(value),
            /* v8 ignore start -- test helper: nothing asks to reveal a channel here */
            show: () => undefined,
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
        /* v8 ignore start -- an installed extension always has its directory */
        linkSvelteRuntime(installed.registration.extensionPath ?? "", harness.tmpDir);
        /* v8 ignore stop */
        const uriOf = (name: string): string => Uri.file(path.join(harness.tmpDir, name)).toString();
        const languageOf = (name: string): string => (name.endsWith(".svelte") ? "svelte" : "typescript");
        const open = async (name: string): Promise<void> => {
            harness.group.openFile(path.join(harness.tmpDir, name));
            await harness.host.activateByEvent(`onLanguage:${languageOf(name)}`);
        };
        const at = (name: string, needle: string, offset = 0): ISvelteTypescriptPosition => {
            const lines = files[name].split("\n");
            const line = lines.findIndex((text) => text.includes(needle));
            /* v8 ignore start -- test helper: a needle that is not in the file is a mistake in the test */
            if (line < 0) throw new Error(`"${needle}" is not in ${name}`);
            /* v8 ignore stop */
            const uri = uriOf(name);
            return {
                uri,
                languageId: languageOf(name),
                versionId: documentVersion(harness, uri),
                line,
                character: lines[line].indexOf(needle) + offset,
            };
        };
        const starts = (): number =>
            output.filter((line) => line.startsWith("diodeTypescript: language server started")).length;
        await open(first);
        await run({
            harness,
            output,
            toasts,
            uriOf,
            open,
            at,
            starts,
            answer: async (title) => {
                const toast = await until(
                    `the notification with ${title}`,
                    () => toasts.find((request) => request.items.some((item) => item.title === title)) ?? null,
                );
                choices.get(toast)?.(toast.items.findIndex((item) => item.title === title));
            },
            untilProps: async (present) => {
                await until(
                    present ? "the props of Button" : "the props gone",
                    async () => {
                        const result = await provideCompletions(harness, at("main.ts", "label:", 3));
                        const labels = result.items.map((item) => item.label);
                        return labels.length > 0 && labels.includes("label") === present ? true : null;
                    },
                    WAIT_MS,
                );
            },
            untilStarted: () => until("the TypeScript server", () => (starts() > 0 ? true : null), WAIT_MS),
        });
    } finally {
        await harness.dispose();
    }
}
