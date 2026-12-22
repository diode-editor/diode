import * as fs from "node:fs";

import { parse as parseJsonc } from "jsonc-parser";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { testRegistry } from "../../../TestUtils/configurationLayersFixture.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../TestUtils/TempWorkspace.ts";
import { Uri } from "../../base/common/uri.ts";
import {
    type ConfigurationService,
    loadConfiguration,
} from "../../platform/configuration/node/configurationService.ts";
import { resolveUserDataPaths } from "../../platform/environment/node/userDataPaths.ts";
import { loadWorkspaceFile } from "../../platform/workspace/common/workspaceFile.ts";
import { WorkspaceEditingServiceDIToken } from "../services/workspaces/browser/workspaceEditingService.ts";

/**
 * An extension that adds a folder and writes a workspace setting without waiting in between: both live in the
 * `.code-workspace` file, both calls report success, so both have to be in the file.
 */
describe("Workbench — folders and settings of the workspace file written at the same time", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;
    let configuration: ConfigurationService;
    let file: string;

    beforeEach(async () => {
        ws = createTempWorkspace({
            prefix: "diode-update-folders-settings-",
            files: {
                "w.code-workspace": '{ "folders": [{ "path": "a" }] }',
                "a/one.txt": "1",
                "b/two.txt": "2",
            },
        });
        file = ws.path("w.code-workspace");
        configuration = await loadConfiguration(
            resolveUserDataPaths({ homedir: "/never", userDataDir: ws.path("user-data") }),
            undefined,
            undefined,
            testRegistry(),
            { folders: [ws.path("a")], configuration: file },
        );
        h = createAppTestHarness({
            configurationService: configuration,
            environment: { userHome: ws.dir, untitledWorkspacesHome: ws.path("Workspaces") },
        });
        h.workbench.openWorkspaceFile(file, await loadWorkspaceFile(file, (p) => fs.promises.readFile(p, "utf-8")));
    });

    afterEach(() => {
        h.dispose();
        configuration.dispose();
        ws.dispose();
    });

    const addFolder = (): Promise<void> =>
        h.container
            .get(WorkspaceEditingServiceDIToken)
            .updateFolders(1, 0, [{ uri: Uri.file(ws.path("b")), name: "b" }]);
    const writeSetting = (): Promise<void> => configuration.updateValue("editor.tabSize", 3, "workspace");
    const both = { folders: [{ path: "a" }, { path: "b" }], settings: { "editor.tabSize": 3 } };
    const stored = (): unknown => parseJsonc(fs.readFileSync(file, "utf-8"));

    it("one after the other: both are in the file", async () => {
        await writeSetting();
        await addFolder();
        expect(stored()).toEqual(both);
    });

    it("the setting first, the folder right behind it: neither is lost", async () => {
        await Promise.all([writeSetting(), addFolder()]);
        expect(stored()).toEqual(both);
    });

    it("the folder first, the setting right behind it: neither is lost", async () => {
        await Promise.all([addFolder(), writeSetting()]);
        expect(stored()).toEqual(both);
    });
});
