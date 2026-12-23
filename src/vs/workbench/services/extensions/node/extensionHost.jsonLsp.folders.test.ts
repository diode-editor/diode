import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { type IFoldersWindow, openFoldersWindow } from "../../../../../TestUtils/foldersWindow.ts";
import {
    buildJsonLanguageFeatures,
    builtinRegistration,
    JSON_LANGUAGE_SERVICE,
    JSON_SERVER_CONFIGURATION,
} from "../../../../../TestUtils/JsonLanguageFeaturesHarness.ts";

/** The schema lies in the folder: its url is relative to the folder of the settings. */
const settings = JSON.stringify({ "json.schemas": [{ fileMatch: ["conf.json"], url: "./schema.json" }] });
const schema = (type: string) => JSON.stringify({ type: "object", properties: { size: { type } } });
const FILES = {
    "a/.diode/settings.json": settings,
    "a/schema.json": schema("string"),
    "a/conf.json": '{ "size": true }\n',
    "b/.diode/settings.json": settings,
    "b/schema.json": schema("number"),
    "b/conf.json": '{ "size": true }\n',
};
const POLL = { timeout: 15_000 };

describe("ExtensionHost — json.schemas of several workspace folders", { timeout: 60_000 }, () => {
    let window: IFoldersWindow;

    beforeAll(buildJsonLanguageFeatures, 180_000);

    afterEach(async () => {
        await window.dispose();
    });

    const start = async (folders: readonly string[]): Promise<void> => {
        window = await openFoldersWindow({
            files: FILES,
            folders,
            extension: builtinRegistration("json-language-features", ["onLanguage:json"]),
            languageService: JSON_LANGUAGE_SERVICE,
            activationEvent: "onLanguage:json",
            userSettings: JSON_SERVER_CONFIGURATION,
        });
    };
    const messages = (name: string): string[] => window.markers(name).map((marker) => marker.message);

    it("each folder's schema applies to its own files", async () => {
        await start(["a", "b"]);
        window.open("a/conf.json");
        window.open("b/conf.json");
        await expect.poll(() => messages("a/conf.json"), POLL).toEqual(['Incorrect type. Expected "string".']);
        await expect.poll(() => messages("b/conf.json"), POLL).toEqual(['Incorrect type. Expected "number".']);
    });

    it("the schema of a folder added on the fly applies to its files, and to no others", async () => {
        await start(["a"]);
        window.open("a/conf.json");
        window.open("b/conf.json");
        await expect.poll(() => messages("a/conf.json"), POLL).toEqual(['Incorrect type. Expected "string".']);
        expect(messages("b/conf.json")).toEqual([]);

        await window.setFolders(["a", "b"]);
        await expect.poll(() => messages("b/conf.json"), POLL).toEqual(['Incorrect type. Expected "number".']);
        expect(messages("a/conf.json")).toEqual(['Incorrect type. Expected "string".']);

        await window.setFolders(["a"]);
        await expect.poll(() => messages("b/conf.json"), POLL).toEqual([]);
    });
});
