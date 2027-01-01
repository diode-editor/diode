import * as fs from "node:fs";
import * as path from "node:path";

import { Size } from "@tuidom/core/common/geometryPromitives";
import { expect, it } from "vitest";

import { createAppTestHarness } from "../../../../../TestUtils/AppTestHarness.ts";
import { createTempWorkspace } from "../../../../../TestUtils/TempWorkspace.ts";
import { StateService } from "../../../../platform/state/node/stateService.ts";

// Upstream (`_restoreState`) falls back to no pins when the stored value cannot be read as a list of ids.
it.each([
    ["an object", { a: 1 }],
    ["a number", 5],
])("the editor starts with nothing pinned when the stored pins are %s", (_name, stored) => {
    const ws = createTempWorkspace({ prefix: "diode-langstatus-broken-", files: { "notes.txt": "hello\n" } });
    const globalStateFile = path.join(ws.dir, "user", "globalState.json");
    fs.mkdirSync(path.dirname(globalStateFile), { recursive: true });
    fs.writeFileSync(globalStateFile, JSON.stringify({ "languageStatus.dedicated": stored }));
    const state = new StateService({
        globalStateFile,
        workspaceStorageDir: path.join(ws.dir, "user", "workspaceStorage"),
    });
    try {
        const h = createAppTestHarness({
            workspaceFolder: ws.dir,
            openFile: `${ws.dir}/notes.txt`,
            focusEditor: true,
            size: new Size(120, 24),
            stateService: state,
        });
        try {
            h.testApp.render();
            expect(h.testApp.backend.screenToString().split("\n").at(-1)).toContain("plaintext");
        } finally {
            h.dispose();
        }
    } finally {
        state.dispose();
        ws.dispose();
    }
});
