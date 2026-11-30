import * as fs from "node:fs";
import * as path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../../../../TestUtils/AppTestHarness.ts";
import { typeText } from "../../../../../../TestUtils/domQueries.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../../../../TestUtils/TempWorkspace.ts";
import { CommandRegistryDIToken } from "../../../../../platform/commands/common/commandRegistry.ts";
import { LanguageServiceDIToken } from "../../../../../editor/common/languages/iLanguageService.ts";
import type { IExtension } from "../../../../../platform/extensions/common/iExtension.ts";
import { EditorServiceDIToken } from "../../../../services/editor/common/editorService.ts";
import { LanguageRegistry } from "../../../../services/language/common/languageRegistry.ts";
import { IUserDataProfileServiceDIToken } from "../../../../services/userDataProfile/common/userDataProfile.ts";
import { SnippetsServiceDIToken } from "../snippetsService.ts";

// Upstream's templates, verbatim: a changed line is a changed file for the user.
const MARKDOWN_TEMPLATE = [
    "{",
    "\t// Place your snippets for markdown here. Each snippet is defined under a snippet name and has a prefix, body and ",
    "\t// description. The prefix is what is used to trigger the snippet and the body will be expanded and inserted. Possible variables are:",
    "\t// $1, $2 for tab stops, $0 for the final cursor position, and ${1:label}, ${2:another} for placeholders. Placeholders with the ",
    "\t// same ids are connected.",
    "\t// Example:",
    '\t// "Print to console": {',
    '\t// \t"prefix": "log",',
    '\t// \t"body": [',
    "\t// \t\t\"console.log('$1');\",",
    '\t// \t\t"$2"',
    "\t// \t],",
    '\t// \t"description": "Log output to console"',
    "\t// }",
    "\t//",
    "\t// You can also restrict snippets to specific files using include/exclude patterns:",
    '\t// "Test snippet": {',
    '\t// \t"prefix": "test",',
    '\t// \t"body": "test(\'$1\', () => {\\n\\t$0\\n});",',
    '\t// \t"include": ["**/*.test.ts", "*.spec.ts"],',
    '\t// \t"exclude": ["**/temp/*.ts"],',
    '\t// \t"description": "Insert test block"',
    "\t// }",
    "}",
].join("\n");

const GLOBAL_TEMPLATE = [
    "{",
    "\t// Place your global snippets here. Each snippet is defined under a snippet name and has a scope, prefix, body and ",
    "\t// description. Add comma separated ids of the languages where the snippet is applicable in the scope field. If scope ",
    "\t// is left empty or omitted, the snippet gets applied to all languages. The prefix is what is ",
    "\t// used to trigger the snippet and the body will be expanded and inserted. Possible variables are: ",
    "\t// $1, $2 for tab stops, $0 for the final cursor position, and ${1:label}, ${2:another} for placeholders. ",
    "\t// Placeholders with the same ids are connected.",
    "\t// Example:",
    '\t// "Print to console": {',
    '\t// \t"scope": "javascript,typescript",',
    '\t// \t"prefix": "log",',
    '\t// \t"body": [',
    "\t// \t\t\"console.log('$1');\",",
    '\t// \t\t"$2"',
    "\t// \t],",
    '\t// \t"description": "Log output to console"',
    "\t// }",
    "\t//",
    "\t// You can also restrict snippets to specific files using include/exclude patterns:",
    '\t// "Test snippet": {',
    '\t// \t"scope": "javascript,typescript",',
    '\t// \t"prefix": "test",',
    '\t// \t"body": "test(\'$1\', () => {\\n\\t$0\\n});",',
    '\t// \t"include": ["**/*.test.ts", "*.spec.ts"],',
    '\t// \t"exclude": ["**/temp/*.ts"],',
    '\t// \t"description": "Insert test block"',
    "\t// }",
    "}",
].join("\n");

const LANGUAGES: IExtension = {
    id: "test.languages",
    location: "languages/",
    isBuiltin: true,
    manifest: {
        name: "languages",
        publisher: "test",
        version: "1.0.0",
        engines: { vscode: "*" },
        contributes: {
            languages: [
                { id: "markdown", aliases: ["Markdown"], extensions: [".md"] },
                { id: "json", aliases: ["JSON"], extensions: [".json"] },
                { id: "typescript", aliases: ["TypeScript"], extensions: [".ts"] },
                { id: "go", aliases: ["Go"], extensions: [".go"] },
                { id: "rust", aliases: ["Rust"], extensions: [".rs"] },
                { id: "unnamed", extensions: [".unnamed"] },
            ],
        },
    },
};

describe("workbench.action.openSnippets — Snippets: Configure Snippets", () => {
    let workspace: ITempWorkspace;
    let harness: IAppHarness;
    let snippetsHome: string;

    afterEach(() => {
        harness.dispose();
        workspace.dispose();
    });

    /** `userFiles` in the profile's `snippets/`, `files` in the workspace folder (or no folder). */
    function start(options: { userFiles?: Record<string, string>; files?: Record<string, string> } = {}): void {
        workspace = createTempWorkspace({ prefix: "diode-configure-snippets-", files: options.files ?? {} });
        harness = createAppTestHarness({
            workspaceFolder: options.files === undefined ? undefined : workspace.dir,
            containerOverrides: (container) => {
                const languages = new LanguageRegistry();
                languages.register(LANGUAGES);
                container.bind(LanguageServiceDIToken, () => languages);
            },
        });
        snippetsHome = harness.container.get(IUserDataProfileServiceDIToken).currentProfile.snippetsHome;
        for (const [name, content] of Object.entries(options.userFiles ?? {})) {
            fs.mkdirSync(snippetsHome, { recursive: true });
            fs.writeFileSync(path.join(snippetsHome, name), content);
        }
    }

    function screen(): string {
        harness.testApp.render();
        return harness.testApp.backend.screenToString();
    }

    function rows(): string[] {
        return screen().split("\n");
    }

    async function openPicker(): Promise<void> {
        harness.testApp.sendKey("Ctrl+Shift+P");
        typeText(harness.testApp, "Configure Snippets");
        await vi.waitFor(() => {
            expect(screen()).toContain("Snippets: Configure Snippets");
        });
        harness.testApp.sendKey("Enter");
        await vi.waitFor(() => {
            expect(screen()).toContain("Select Snippets File or Create Snippets");
        });
    }

    /** Runs the command directly, so that a test can await its end: the palette only logs a rejection. */
    async function runPicker(): Promise<{ run: unknown }> {
        const run = harness.container.get(CommandRegistryDIToken).execute("workbench.action.openSnippets");
        await vi.waitFor(() => {
            expect(screen()).toContain("Select Snippets File or Create Snippets");
        });
        return { run };
    }

    async function pick(query: string, row: string | RegExp): Promise<void> {
        typeText(harness.testApp, query);
        await vi.waitFor(() => {
            expect(screen()).toMatch(row);
        });
        harness.testApp.sendKey("Enter");
    }

    async function activeFile(): Promise<string> {
        let file = "";
        await vi.waitFor(() => {
            const active = harness.container.get(EditorServiceDIToken).getActiveEditor();
            expect(active).not.toBeNull();
            file = active?.uri.fsPath ?? "";
        });
        return file;
    }

    async function prefixes(languageId: string): Promise<string[]> {
        const snippets = await harness.container.get(SnippetsServiceDIToken).getSnippets(languageId, "/p/file");
        return snippets.map((snippet) => snippet.prefix);
    }

    it("without a folder: a new global file and a file per named language, nothing for a folder", async () => {
        start();
        await openPicker();
        const frame = rows();
        expect(frame.find((row) => row.includes("New Global Snippets file..."))).toMatch(/New Snippets/);
        expect(screen()).not.toContain("Existing Snippets");
        expect(screen()).not.toContain("New Snippets file for");
        // By id, right after the new global file; a language without a name is not offered.
        const newGlobal = frame.findIndex((row) => row.includes("New Global Snippets file..."));
        expect(frame.slice(newGlobal + 1, newGlobal + 7).map((row) => /^\W*(\w+)/.exec(row)?.[1])).toEqual([
            "go",
            "json",
            "markdown",
            "plaintext",
            "rust",
            "typescript",
        ]);
        expect(screen()).not.toContain("unnamed");
    });

    it("the existing files first: `.code-snippets` with their languages, then `<language>.json`; those languages are not offered again", async () => {
        start({
            userFiles: {
                "markdown.json": "{}",
                // A language not registered: named by its id.
                "zzz.json": "{}",
                // After `markdown.json` by name, before it as a `.code-snippets`.
                "n.code-snippets": JSON.stringify({
                    One: { prefix: "1", body: "1", scope: "markdown,json,unknown" },
                    Two: { prefix: "2", body: "2", scope: "typescript,go,rust" },
                }),
                "a.code-snippets": JSON.stringify({ Any: { prefix: "any", body: "any" } }),
                "t.code-snippets": JSON.stringify({ Ts: { prefix: "ts", body: "ts", scope: "typescript" } }),
            },
        });
        await openPicker();
        const frame = rows();
        const a = frame.findIndex((row) => /a\.code-snippets\s+\(global\)\s+Existing Snippets/.test(row));
        const b = frame.findIndex((row) =>
            /n\.code-snippets\s+\(Markdown, JSON, TypeScript, Go, Rust\.\.\.\)/.test(row),
        );
        const t = frame.findIndex((row) => /t\.code-snippets\s+\(TypeScript\)/.test(row));
        const markdown = frame.findIndex((row) => /markdown\.json\s+\(Markdown\)/.test(row));
        const zzz = frame.findIndex((row) => /zzz\.json\s+\(zzz\)/.test(row));
        const newGlobal = frame.findIndex((row) => row.includes("New Global Snippets file..."));
        expect([a, b, t, markdown, zzz, newGlobal].every((index) => index >= 0)).toBe(true);
        expect(a).toBeLessThan(b);
        expect(b).toBeLessThan(t);
        expect(t).toBeLessThan(markdown);
        expect(markdown).toBeLessThan(zzz);
        expect(zzz).toBeLessThan(newGlobal);
        expect(frame.some((row) => /^\W*markdown\s+\(Markdown\)/.test(row.trim()))).toBe(false);
    });

    it("an existing file opens", async () => {
        start({ userFiles: { "markdown.json": "{}" } });
        await openPicker();
        await pick("markdown.json", /markdown\.json/);
        expect(await activeFile()).toBe(path.join(snippetsHome, "markdown.json"));
    });

    it("a language: its `<language>.json` is created from the template and opens; a saved snippet is suggested at once", async () => {
        start();
        await openPicker();
        await pick("markdown", /markdown\s+\(Markdown\)/);
        const file = path.join(snippetsHome, "markdown.json");
        expect(await activeFile()).toBe(file);
        expect(fs.readFileSync(file, "utf8")).toBe(MARKDOWN_TEMPLATE);

        harness.testApp.sendKey("Ctrl+A");
        typeText(harness.testApp, '{ "Bold": { "prefix": "bold", "body": "**$1**" } }');
        harness.testApp.sendKey("Ctrl+S");
        await vi.waitFor(async () => {
            expect(await prefixes("markdown")).toEqual(["bold"]);
        });
    });

    it("a language whose file appeared on disk meanwhile: the file is kept and opens", async () => {
        start();
        await openPicker();
        fs.mkdirSync(snippetsHome, { recursive: true });
        fs.writeFileSync(path.join(snippetsHome, "markdown.json"), "{ mine }");
        await pick("markdown", /markdown\s+\(Markdown\)/);
        expect(await activeFile()).toBe(path.join(snippetsHome, "markdown.json"));
        expect(fs.readFileSync(path.join(snippetsHome, "markdown.json"), "utf8")).toBe("{ mine }");
    });

    it("a new global file: the name is checked, `.code-snippets` added, the template written and the file opened", async () => {
        start({ userFiles: { "taken.code-snippets": "{}" } });
        await openPicker();
        await pick("New Global", /New Global Snippets file\.\.\./);
        await vi.waitFor(() => {
            expect(screen()).toContain("Type snippet file name");
        });
        await vi.waitFor(() => {
            expect(screen()).toContain("Invalid file name");
        });
        typeText(harness.testApp, "a/b");
        await vi.waitFor(() => {
            expect(screen()).toContain("'a/b' is not a valid file name");
        });
        harness.testApp.sendKey("Enter");
        for (let i = 0; i < 3; i++) harness.testApp.sendKey("Backspace");
        typeText(harness.testApp, "taken");
        await vi.waitFor(() => {
            expect(screen()).toContain("'taken' already exists");
        });
        // Enter is refused: the box stays with its message.
        harness.testApp.sendKey("Enter");
        expect(screen()).toContain("'taken' already exists");
        for (let i = 0; i < 5; i++) harness.testApp.sendKey("Backspace");
        typeText(harness.testApp, "mine.code-snippets");
        await vi.waitFor(() => {
            expect(screen()).not.toContain("already exists");
        });
        harness.testApp.sendKey("Enter");

        const file = path.join(snippetsHome, "mine.code-snippets");
        expect(await activeFile()).toBe(file);
        expect(fs.readFileSync(file, "utf8")).toBe(GLOBAL_TEMPLATE);
    });

    it("a name of spaces only is refused, as upstream's `isValidBasename`: no ` .code-snippets` file", async () => {
        start();
        await openPicker();
        await pick("New Global", /New Global Snippets file\.\.\./);
        await vi.waitFor(() => {
            expect(screen()).toContain("Type snippet file name");
        });
        typeText(harness.testApp, "  ");
        await vi.waitFor(() => {
            expect(screen()).toContain("'  ' is not a valid file name");
        });
        harness.testApp.sendKey("Enter");
        expect(screen()).toContain("'  ' is not a valid file name");
        expect(fs.readdirSync(snippetsHome)).toEqual([]);
    });

    it("Escape in the name box creates nothing", async () => {
        start();
        const { run } = await runPicker();
        await pick("New Global", /New Global Snippets file\.\.\./);
        await vi.waitFor(() => {
            expect(screen()).toContain("Type snippet file name");
        });
        harness.testApp.sendKey("Escape");
        await vi.waitFor(() => {
            expect(screen()).not.toContain("Type snippet file name");
        });
        await expect(run).resolves.toBeUndefined();
        expect(fs.readdirSync(snippetsHome)).toEqual([]);
    });

    it("a folder: a new file in its `.diode/`, with the workspace template; its snippets are suggested at once", async () => {
        start({ files: { "a.md": "" } });
        const name = path.basename(workspace.dir);
        await openPicker();
        await pick("New Snippets file for", `New Snippets file for '${name}'...`);
        await vi.waitFor(() => {
            expect(screen()).toContain("Type snippet file name");
        });
        typeText(harness.testApp, "x");
        await vi.waitFor(() => {
            expect(screen()).not.toContain("Invalid file name");
        });
        harness.testApp.sendKey("Enter");

        const file = workspace.path(".diode/x.code-snippets");
        expect(await activeFile()).toBe(file);
        expect(fs.readFileSync(file, "utf8")).toContain(`\t// Place your ${name} workspace snippets here.`);

        harness.testApp.sendKey("Ctrl+A");
        typeText(harness.testApp, '{ "Ts": { "scope": "typescript", "prefix": "ts", "body": "ts" } }');
        harness.testApp.sendKey("Ctrl+S");
        await vi.waitFor(async () => {
            expect(await prefixes("typescript")).toEqual(["ts"]);
        });
        expect(await prefixes("markdown")).toEqual([]);
    });

    it("Escape in the picker does nothing", async () => {
        start();
        const { run } = await runPicker();
        harness.testApp.sendKey("Escape");
        await expect(run).resolves.toBeUndefined();
        expect(harness.container.get(EditorServiceDIToken).getActiveEditor()).toBeNull();
    });
});
