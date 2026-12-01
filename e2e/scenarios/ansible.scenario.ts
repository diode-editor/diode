import { resolve } from "node:path";

import { StyleFlags } from "@tuidom/core/common/styleFlags";

import { ANSIBLE_ID, ANSIBLE_SAMPLE_DIR, ANSIBLE_SETTINGS, ansibleToolsMissing } from "../helpers/ansibleFixture.ts";
import { waitUntil } from "../helpers/waitFor.ts";

import { defineScenario } from "./framework.ts";

// Ansible from the marketplace: the REAL stock redhat.ansible (a universal vsix, ansible-language-server is a node
// script inside it) is installed by id with its dependencies (Python, Python Environments, YAML). The hover is the
// machine's ansible-doc, the diagnostics its ansible-lint. The demo covers the spec: the ansible language, the
// ansible-lint squiggle, the module hover, completion of a module and of its options, Create an empty Ansible playbook.

const playbook = resolve(ANSIBLE_SAMPLE_DIR, "playbook.yml");

export default defineScenario({
    name: "ansible",
    title: "Ansible from the marketplace: ansible-lint squiggle, module hover, module and option completion, new playbook",
    open: [ANSIBLE_SAMPLE_DIR, playbook],
    installVsix: [ANSIBLE_ID],
    network: true,
    requires: ansibleToolsMissing,
    settings: ANSIBLE_SETTINGS,
    cols: 140,
    rows: 30,
    // Extension host scenarios run a subprocess: Linux only.
    skipOn: ["win32", "darwin"],
    async run(editor) {
        await editor.waitForText((t) => t.includes("ansible.builtin.shell: echo hi"));
        // `playbook.yml` is the `ansible` language (status bar), the `Say hi` task gets ansible-lint's squiggle.
        await editor.waitForState("EditorElement", (state) => state?.languageId === "ansible", { timeoutMs: 120_000 });
        await waitUntil(
            () => editor.captureFrame(),
            (frame) => frame.cells.some((cell) => (cell.style & StyleFlags.Undercurl) !== 0),
            { describe: "undercurl squiggle from ansible-lint", timeoutMs: 120_000, intervalMs: 500 },
        );

        // The caret on the `Say hi` task (line 10, where ansible-lint reports) → hover (Ctrl+K Ctrl+U): its messages.
        for (let i = 0; i < 9; i++) await editor.sendKey("ArrowDown");
        for (let i = 0; i < 12; i++) await editor.sendKey("ArrowRight");
        await editor.sendKey("Ctrl+K");
        await editor.sendKey("Ctrl+U");
        await editor.waitForText((t) => t.includes("Use shell only when shell functionality is required"), {
            timeoutMs: 30_000,
        });
        await editor.capture("ansible-lint");
        await editor.sendKey("Escape");

        // `ansible.builtin.copy` on line 5: the module documentation from ansible-doc.
        for (let i = 0; i < 5; i++) await editor.sendKey("ArrowUp");
        await editor.sendKey("Ctrl+K");
        await editor.sendKey("Ctrl+U");
        await editor.waitForText((t) => t.includes("Copy files to remote locations"), { timeoutMs: 60_000 });
        await editor.capture("hover");
        await editor.sendKey("Escape");

        // A new task typed key by key on the last line: `ansible.builtin.cop` offers `ansible.builtin.copy`, Enter
        // takes it with the colon and a new indented line, `de` offers the module's options with `dest` (required).
        await editor.sendKey("Ctrl+End");
        for (const char of "    - ansible.builtin.cop") await editor.sendKey(char);
        await editor.waitForNode("#suggestWidget", { timeoutMs: 30_000 });
        await editor.waitForText((t) => t.includes("ansible.builtin.copy"), { timeoutMs: 30_000 });
        await editor.capture("module-completion");
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("- ansible.builtin.copy:"), { timeoutMs: 10_000 });
        for (const char of "de") await editor.sendKey(char);
        await editor.waitForText((t) => t.includes("(required)"), { timeoutMs: 30_000 });
        await editor.capture("option-completion");
        await editor.sendKey("Escape");

        // Ansible: Create an empty Ansible playbook opens an untitled playbook.
        await editor.sendKey("F1");
        await editor.waitForNode("#quickInput");
        await editor.sendText("Ansible: Create an empty Ansible playbook");
        await editor.waitForText((t) => t.includes("Ansible: Create an empty Ansible playbook"));
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("# Write your playbook below."), { timeoutMs: 30_000 });
        await editor.capture("new-playbook");
    },
});
