import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
    expectRevisionReadOnly,
    GITLENS_ID,
    openFirstRevision,
    SECOND_TEXT,
    writeGitlensRepo,
} from "../helpers/gitlensFixture.ts";

import { defineScenario } from "./framework.ts";

// Stock GitLens opens a file at a revision: its `contributes.resourceLabelFormatters` name the read-only `gitlens:`
// tab `a.ts (<short sha>)`, next to the working copy's `a.ts`.

const repoDir = join(tmpdir(), "diode-scenario-gitlens");
let firstSha = "";

export default defineScenario({
    name: "gitlens-revision-tab",
    title: "GitLens: Open File at Revision — the tab a.ts (sha) next to the working copy a.ts",
    open: [repoDir, join(repoDir, "a.ts")],
    installVsix: [GITLENS_ID],
    network: true,
    cols: 110,
    rows: 16,
    // Extension host scenarios run a subprocess — Linux only.
    skipOn: ["win32", "darwin"],
    prepare() {
        rmSync(repoDir, { recursive: true, force: true });
        firstSha = writeGitlensRepo(repoDir);
        return Promise.resolve();
    },
    async run(editor) {
        await editor.waitForText((t) => t.includes(SECOND_TEXT), { timeoutMs: 30_000 });
        await editor.waitForReady();

        await openFirstRevision(editor, firstSha);
        await editor.capture("revision-tab");

        await expectRevisionReadOnly(editor);
        await editor.capture("read-only");
    },
});
