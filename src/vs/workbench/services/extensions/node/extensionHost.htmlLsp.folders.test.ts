import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { documentVersion, provideCompletions } from "../../../../../TestUtils/ExtensionTestHarness.ts";
import { type IFoldersWindow, openFoldersWindow } from "../../../../../TestUtils/foldersWindow.ts";
import {
    buildHtmlLanguageFeatures,
    HTML_LANGUAGE_SERVICE,
    HTML_SERVER_CONFIGURATION,
    htmlLanguageFeaturesRegistration,
} from "../../../../../TestUtils/HtmlLanguageFeaturesHarness.ts";

const settings = JSON.stringify({ "html.customData": ["./tags.json"] });
const tags = (name: string) => JSON.stringify({ version: 1.1, tags: [{ name }] });
const FILES = {
    "a/.diode/settings.json": settings,
    "a/tags.json": tags("a-card"),
    "a/index.html": "<\n",
    "b/.diode/settings.json": settings,
    "b/tags.json": tags("b-card"),
    "b/index.html": "<\n",
};
const POLL = { timeout: 15_000 };

describe("ExtensionHost — html.customData of several workspace folders", { timeout: 60_000 }, () => {
    let window: IFoldersWindow;

    beforeAll(buildHtmlLanguageFeatures, 180_000);

    afterEach(async () => {
        await window.dispose();
    });

    const start = async (folders: readonly string[]): Promise<void> => {
        window = await openFoldersWindow({
            files: FILES,
            folders,
            extension: htmlLanguageFeaturesRegistration(),
            languageService: HTML_LANGUAGE_SERVICE,
            activationEvent: "onLanguage:html",
            userSettings: HTML_SERVER_CONFIGURATION,
        });
    };
    /** The custom tags the completion offers after `<`; `null` while the server gives nothing. */
    const customTags = async (name: string): Promise<string[] | null> => {
        const uri = window.uri(name);
        const versionId = documentVersion(window.harness, uri);
        const at = { uri, languageId: "html", versionId, line: 0, character: 1 };
        const { items } = await provideCompletions(window.harness, at);
        if (items.length === 0) return null;
        return items.map((item) => item.label).filter((label) => label.endsWith("-card"));
    };

    // Upstream keeps one list for the window: the tags of a folder are offered in the others too.
    it("the tags of every folder are offered; a folder added on the fly brings its own, a removed one takes them away", async () => {
        await start(["a"]);
        window.open("a/index.html");
        window.open("b/index.html");
        await expect.poll(() => customTags("a/index.html"), POLL).toEqual(["a-card"]);

        await window.setFolders(["a", "b"]);
        await expect.poll(() => customTags("b/index.html"), POLL).toEqual(["a-card", "b-card"]);

        await window.setFolders(["a"]);
        await expect.poll(() => customTags("b/index.html"), POLL).toEqual(["a-card"]);
    });

    it("both folders from the start", async () => {
        await start(["a", "b"]);
        window.open("b/index.html");
        await expect.poll(() => customTags("b/index.html"), POLL).toEqual(["a-card", "b-card"]);
    });
});
