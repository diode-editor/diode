import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { StyleFlags } from "@tuidom/core/common/styleFlags";

import { HARDHAT_SOLIDITY_ID, writeHardhatProject } from "../helpers/hardhatFixture.ts";
import { npmMissing } from "../helpers/npmProject.ts";
import { waitUntil } from "../helpers/waitFor.ts";

import { defineScenario } from "./framework.ts";

// Solidity from the marketplace: the REAL stock NomicFoundation.hardhat-solidity is installed by id into a Hardhat 2
// project (Hardhat from npm, solc downloaded by it). The demo covers the spec: solc's diagnostic, hover, Go to
// Definition into the imported contract, Format Document and the Hardhat tasks in Run Task.

const projectRoot = join(tmpdir(), "diode-scenario-hardhat");
const token = join(projectRoot, "contracts", "Token.sol");

export default defineScenario({
    name: "hardhat-solidity",
    title: "Solidity from the marketplace: solc diagnostics, hover, definition, formatting and Hardhat tasks",
    open: [projectRoot, token],
    installVsix: [HARDHAT_SOLIDITY_ID],
    network: true,
    cols: 110,
    rows: 26,
    // Extension host scenarios run a subprocess: Linux only.
    skipOn: ["win32", "darwin"],
    requires: npmMissing,
    prepare() {
        rmSync(projectRoot, { recursive: true, force: true });
        writeHardhatProject(projectRoot);
        return Promise.resolve();
    },
    async run(editor) {
        const goTo = async (lineColumn: string): Promise<void> => {
            await editor.sendKey("Ctrl+G");
            await editor.sendText(lineColumn);
            await editor.sendKey("Enter");
        };

        // `uint256 count = "many"`: solc's squiggle, its message on Ctrl+K Ctrl+U.
        await waitUntil(
            () => editor.captureFrame(),
            (frame) => frame.cells.some((cell) => (cell.style & StyleFlags.Undercurl) !== 0),
            { describe: "undercurl from solc", timeoutMs: 180_000, intervalMs: 500 },
        );
        await goTo("14:9");
        await editor.sendKey("Ctrl+K");
        await editor.sendKey("Ctrl+U");
        await editor.waitForText((t) => t.includes("is not implicitly convertible to expected type uint256"), {
            timeoutMs: 30_000,
        });
        await editor.capture("diagnostics");
        await editor.sendKey("Escape");

        // Hover on `balances`, then F12 on `Ownable` into the imported file.
        await goTo("10:10");
        await editor.sendKey("Ctrl+K");
        await editor.sendKey("Ctrl+U");
        await editor.waitForText((t) => t.includes("mapping(address => uint256) public balances"), {
            timeoutMs: 30_000,
        });
        await editor.capture("hover");
        await editor.sendKey("Escape");
        await goTo("6:20");
        await editor.sendKey("F12");
        await editor.waitForText((t) => t.includes("Restricts calls to the deployer."), { timeoutMs: 30_000 });
        await editor.capture("definition");

        // Ownable.sol closed, back in Token.sol: spaces before `+=` that prettier-plugin-solidity takes away.
        await editor.sendKey("Ctrl+W");
        await editor.waitForText((t) => t.includes("balances[to] += amount;"));
        await goTo("10:22");
        await editor.sendText("   ");
        await editor.waitForText((t) => t.includes("balances[to]    += amount;"));
        await editor.sendKey("F1");
        await editor.waitForNode("#quickInput");
        await editor.sendText("Format Document");
        await editor.waitForText((t) => t.includes("Format Document"));
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("balances[to] += amount;"), { timeoutMs: 30_000 });
        await editor.capture("formatted");

        // The extension's task provider, gated on `shellExecutionSupported`.
        await editor.sendKey("F1");
        await editor.waitForNode("#quickInput");
        await editor.sendText("Tasks: Run Task");
        await editor.waitForText((t) => t.includes("Tasks: Run Task"));
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("contributed"), { timeoutMs: 20_000 });
        await editor.sendText("hardhat");
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("hardhat: compile"), { timeoutMs: 30_000 });
        await editor.capture("tasks");
    },
});
