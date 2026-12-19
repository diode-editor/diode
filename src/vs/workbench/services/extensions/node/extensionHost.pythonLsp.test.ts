import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
    CLIENT_CRASH_PATTERNS,
    DEFS_PY,
    type IInstalledBasedpyright,
    installBasedpyright,
    MAIN_PY,
    PY_LANGUAGE_SERVICE,
    until,
} from "../../../../../TestUtils/basedpyrightFixture.ts";
import {
    createExtensionTestHarness,
    documentVersion,
    type IExtensionHarness,
    provideDefinitions,
} from "../../../../../TestUtils/ExtensionTestHarness.ts";
import { MARKETPLACE_OFFLINE } from "../../../../../TestUtils/marketplaceEnv.ts";
import { Uri } from "../../../../base/common/uri.ts";
import { createRange } from "../../../../editor/common/core/iRange.ts";
import { createTextEdit } from "../../../../editor/common/core/iTextEdit.ts";
import type { WireMarker } from "../../../api/common/wireTypes.ts";

let installed: IInstalledBasedpyright;

describe.skipIf(MARKETPLACE_OFFLINE)("ExtensionHost — stock basedpyright.vsix (Python LSP, end-to-end)", () => {
    beforeAll(async () => {
        installed = await installBasedpyright();
        expect(installed.registration.id).toBe("detachhead.basedpyright");
    }, 120_000);

    afterAll(() => {
        installed.dispose();
    });

    it(
        "activation without errors, a diagnostic arrives and goes away after an unsaved edit",
        { timeout: 240_000 },
        async () => {
            const published: { resource: string; markers: readonly WireMarker[] }[] = [];
            const outputLines: { level: string; value: string }[] = [];
            const harness: IExtensionHarness = await createExtensionTestHarness({
                languageService: PY_LANGUAGE_SERVICE,
                activateEvents: [],
                diagnosticsSink: (_owner, resource, markers) => published.push({ resource, markers }),
                outputSink: {
                    append: (_channel, _label, level, value) => outputLines.push({ level, value }),
                    show: () => undefined,
                    clear: () => undefined,
                    hide: () => undefined,
                },
                extensions: [installed.registration],
            });
            try {
                harness.writeFile("defs.py", DEFS_PY);
                const mainPath = harness.writeFile("main.py", MAIN_PY);
                const mainUri = Uri.file(mainPath).toString();
                const markersFor = (uri: string): readonly WireMarker[] =>
                    published.filter((p) => p.resource === uri).at(-1)?.markers ?? [];

                harness.group.openFile(mainPath);
                // Lazy activation by exactly the event the vsix manifest declares.
                await harness.host.activateByEvent("onLanguage:python");
                expect(harness.host.hasExtension("detachhead.basedpyright")).toBe(true);

                // Diagnostics from the REAL bundled server double as the readiness signal.
                const marker = await until("'is not assignable' diagnostic in main.py", () => {
                    const hit = markersFor(mainUri).find((m) => m.message.includes("is not assignable"));
                    return Promise.resolve(hit ?? null);
                });
                expect(marker.range.start.line).toBe(2);

                // No save: the server must see the live buffer.
                harness.group
                    .getActiveEditor()
                    ?.applyExternalEdits([createTextEdit(createRange(2, 7, 2, 10), "str")], "fix type");
                await until("diagnostic gone after the fix", () =>
                    Promise.resolve(
                        markersFor(mainUri).some((m) => m.message.includes("is not assignable")) ? null : true,
                    ),
                );

                const crashes = outputLines.filter((l) => CLIENT_CRASH_PATTERNS.test(l.value));
                expect(crashes).toEqual([]);
            } finally {
                await harness.dispose();
            }
        },
    );

    it("go to definition: from the greet call to the declaration in defs.py", { timeout: 240_000 }, async () => {
        const harness: IExtensionHarness = await createExtensionTestHarness({
            languageService: PY_LANGUAGE_SERVICE,
            activateEvents: [],
            extensions: [installed.registration],
        });
        try {
            const defsPath = harness.writeFile("defs.py", DEFS_PY);
            const mainPath = harness.writeFile("main.py", MAIN_PY);
            const mainUri = Uri.file(mainPath).toString();
            const defsUri = Uri.file(defsPath).toString();

            harness.group.openFile(mainPath);
            await harness.host.activateByEvent("onLanguage:python");

            // Cursor on the `greet` call (line 2, inside the name) → the declaration.
            const locations = await until("definition of the greet call", async () => {
                const found = await provideDefinitions(harness, {
                    uri: mainUri,
                    languageId: "python",
                    versionId: documentVersion(harness, mainUri),
                    line: 2,
                    character: 15,
                });
                return found.length > 0 ? found : null;
            });
            expect(locations[0].uri).toBe(defsUri);
            // `def greet(...)`: the name starts at column 4 of the first line.
            expect(locations[0].range.start).toMatchObject({ line: 0, character: 4 });
        } finally {
            await harness.dispose();
        }
    });
});
