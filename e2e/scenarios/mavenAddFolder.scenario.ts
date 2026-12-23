import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";

import { MAVEN_ID, PARENT_POM } from "../../src/TestUtils/mavenFixture.ts";
import { findTextCell } from "../helpers/frame.ts";

import { defineScenario, palette } from "./framework.ts";

// Stock Maven for Java: "No Archetype..." writes the project itself, neither `mvn` nor a JDK is needed. Its button calls
// `workspace.updateWorkspaceFolders`.

const sampleDir = mkdtempSync(join(tmpdir(), "diode-maven-add-folder-"));
const ADD = "Add as Workspace Folder";

export default defineScenario({
    name: "maven-add-folder",
    title: "Multi-root: Maven for Java creates a project and adds it as a workspace folder",
    open: [join(sampleDir, "shop")],
    installVsix: [MAVEN_ID],
    network: true,
    cols: 130,
    rows: 28,
    prepare() {
        mkdirSync(join(sampleDir, "shop"));
        mkdirSync(join(sampleDir, "services"));
        writeFileSync(join(sampleDir, "shop", "pom.xml"), PARENT_POM);
        return Promise.resolve();
    },
    async run(editor) {
        await editor.waitForReady();
        await palette(editor, "Maven: New Project...");
        await editor.waitForText((t) => t.includes("No Archetype..."), { timeoutMs: 30_000 });
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("Input group Id"));
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("Input artifact Id"));
        await editor.sendKey("Ctrl+A");
        await editor.sendText("orders");
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("Select Destination Folder"));
        await editor.sendKey("Ctrl+A");
        await editor.sendText(join(sampleDir, "services") + sep);
        await editor.sendKey("Enter");
        const frame = await editor.waitForText((t) => t.includes(ADD), { timeoutMs: 30_000 });
        await editor.capture("question");

        const button = findTextCell(frame, ADD);
        if (button === null) throw new Error(`"${ADD}" is not on the frame`);
        await editor.click(button.x, button.y);
        await editor.waitForText((t) => /shop[^]*pom\.xml[^]*services[^]*orders/u.test(t), { timeoutMs: 30_000 });
        await editor.capture("added");
    },
});
