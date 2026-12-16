import { afterEach, describe, expect, it } from "vitest";

import {
    createExtensionTestHarness,
    extensionFixture,
    type IExtensionHarness,
} from "../../../../../TestUtils/ExtensionTestHarness.ts";
import { settle } from "../../../../../TestUtils/timing.ts";
import type { IExtensionManifest } from "../../../../platform/extensions/common/iExtensionManifest.ts";
import { NERD_FONT_ICONS } from "../../../../platform/theme/common/productIconService.ts";
import { LabelService, registerResourceLabelFormatters } from "../../label/common/labelService.ts";

import type { IExtensionRegistration } from "./iExtensionEntry.ts";

// The memfs provider of extensionHost.fileSystemTab.test.ts named by its manifest's `resourceLabelFormatters`, as
// stock GitLens names its `gitlens:` revisions (`${path} (${query.ref})`).
const PLAIN = extensionFixture("diode.fsTabs", "providesFileSystemTabs.cjs");
const FORMATTED: IExtensionRegistration = {
    ...PLAIN,
    manifest: {
        ...PLAIN.manifest,
        contributes: {
            resourceLabelFormatters: [
                { scheme: "memfs", authority: "*", formatting: { label: "${path} (${query.ref})" } },
                // Files keep their names whatever an extension contributes.
                { scheme: "file", formatting: { label: "${path} (formatted)" } },
            ],
        },
    },
};

const revision = (ref: string) => `memfs://x/folder/a.txt?${encodeURIComponent(JSON.stringify({ ref }))}`;

describe("ExtensionHost — contributes.resourceLabelFormatters names the tabs of the extension's scheme", () => {
    let harness: IExtensionHarness;

    afterEach(async () => {
        await harness.dispose();
    });

    async function start(registration: IExtensionRegistration, ...others: IExtensionRegistration[]): Promise<void> {
        const extensions = [registration, ...others];
        // The manifests' contributions, as workbenchStartup registers them.
        const labels = new LabelService({ userHome: "" });
        registerResourceLabelFormatters(
            extensions.map((reg) => ({ id: reg.id, manifest: reg.manifest as IExtensionManifest })),
            labels,
        );
        harness = await createExtensionTestHarness({ extensions, labels });
        await harness.flushRpc(6);
        await harness.commandRegistry.execute("memfs.seed");
    }

    async function open(uri: string): Promise<void> {
        await expect(harness.commandRegistry.execute("fsTab.show", uri, { preview: false })).resolves.toMatchObject({
            ok: true,
        });
    }

    const tabStrip = () => {
        harness.app.render();
        return harness.app.backend.screenToString().split("\n").slice(0, 3).join("\n");
    };

    it("two revisions of a file and the file on disk get three names", async () => {
        await start(FORMATTED);
        const onDisk = harness.writeFile("a.txt", "on disk\n");

        await open(revision("r1"));
        await open(revision("r2"));
        await open(`file://${onDisk}`);

        expect(
            harness.group.editorGroups.activeGroup.getPanes().map((pane) => harness.group.displayName(pane)),
        ).toEqual(["a.txt (r1)", "a.txt (r2)", "a.txt"]);
        const strip = tabStrip();
        expect(strip).toContain("a.txt (r1)");
        expect(strip).toContain("a.txt (r2)");
        // The file is unique once formatted: no distinguishing path tail.
        expect(strip).not.toContain("a.txt —");
    });

    it("same names after formatting are told apart by the path tail", async () => {
        await start(FORMATTED);
        await open(revision("r1"));
        await open(`memfs://x/other/a.txt?${encodeURIComponent(JSON.stringify({ ref: "r1" }))}`);

        const strip = tabStrip();
        expect(strip).toContain("a.txt (r1) — folder");
        expect(strip).toContain("a.txt (r1) — other");
    });

    it("a revision's icon is the file's: a formatted b.ts (r1) is still TypeScript", async () => {
        await start(FORMATTED);
        await open(`memfs://x/b.ts?${encodeURIComponent(JSON.stringify({ ref: "r1" }))}`);

        const tsIcon = NERD_FONT_ICONS.fileIcon("b.ts")?.icon;
        expect(tsIcon).toBeTruthy();
        expect(tabStrip()).toContain(`${tsIcon} b.ts (r1)`);
    });

    it("without the extension's formatter a revision is named by the basename of its path", async () => {
        await start(PLAIN);
        await open(revision("r1"));

        expect(harness.group.displayName(harness.group.getActiveEditor()!)).toBe("a.txt");
        expect(tabStrip()).not.toContain("(r1)");
    });

    it("an extension reads the formatted name as Tab.label of window.tabGroups, as upstream's getName()", async () => {
        await start(FORMATTED, extensionFixture("test.tabs", "tabGroupsWatcher.cjs"));
        await open(revision("r1"));
        await settle();

        const snapshot = (await harness.commandRegistry.execute("test.tabs.snapshot")) as {
            groups: { tabs: { label: string }[] }[];
        };
        expect(snapshot.groups.flatMap((group) => group.tabs.map((tab) => tab.label))).toEqual(["a.txt (r1)"]);
    });
});
