import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { blendRgb, compositeOver, packRgb, packRgba } from "@tuidom/core/common/colorUtils";
import { StyleFlags } from "@tuidom/core/common/styleFlags";

import {
    ANGULAR_ID,
    ANGULAR_SAMPLE_DIR,
    ensureAngularLibrary,
    linkAngularLibrary,
} from "../../src/TestUtils/angularFixture.ts";
import {
    ensureEslintLibrary,
    ESLINT_FLAT_CONFIG,
    LINT_JS,
    linkEslintLibrary,
} from "../../src/TestUtils/eslintFixture.ts";
import { CLANGD_ID, clangdMissing, CPP_SAMPLE_DIR } from "../../src/TestUtils/clangdFixture.ts";
import { ensureGopls, GO_SAMPLE_DIR, GO_SESSION_ENV, goToolchainMissing } from "../../src/TestUtils/goFixture.ts";
import { APP_JAVA, APP_JAVA_PATH, JAVA_ID, POM_XML } from "../../src/TestUtils/javaFixture.ts";
import { mavenMissing, writeMavenProject } from "../../src/TestUtils/mavenFixture.ts";
import { linkSvelteRuntime, SVELTE_ID, SVELTE_SAMPLE_DIR } from "../../src/TestUtils/svelteFixture.ts";
import { YAML_ID, YAML_SETTINGS } from "../../src/TestUtils/yamlFixture.ts";
import { computeWorkspaceId } from "../../src/vs/platform/workspace/common/workspaceId.ts";
import { ANSIBLE_ID, ANSIBLE_SAMPLE_DIR, ANSIBLE_SETTINGS, ansibleToolsMissing } from "../helpers/ansibleFixture.ts";
import { startHeadlessApp } from "../helpers/appSession.ts";
import { BASH_IDE_ID, BASH_IDE_SAMPLE_DIR, bashToolsMissing } from "../helpers/bashIdeFixture.ts";
import {
    AUTO_RENAME_TAG_ID,
    showsEachOnce,
    waitForAutoRenameTagServer,
    writeAutoRenameTagProject,
} from "../helpers/autoRenameTagFixture.ts";
import { BLACK_FORMATTED, BLACK_ID, BLACK_SETTINGS, writeBlackProject } from "../helpers/blackFixture.ts";
import {
    BOOKMARKS_FIRST_LINE,
    BOOKMARKS_ID,
    BOOKMARKS_LAST_LINE,
    BOOKMARKS_LAST_LINE_NUMBER,
    clickBookmarksTreeRow,
    waitForBookmarkIcons,
    writeBookmarksProject,
} from "../helpers/bookmarksFixture.ts";
import { BIOME_SETTINGS, writeBiomeProject } from "../helpers/biomeFixture.ts";
import { CSPELL_ID, CSPELL_MD_ISSUE, writeCSpellProject } from "../helpers/cspellFixture.ts";
import { DEBUGPY_ID, writeDebugpyProject } from "../helpers/debugpyFixture.ts";
import { FLAKE8_ID, FLAKE8_UNUSED_IMPORT, writeFlake8Project } from "../helpers/flake8Fixture.ts";
import { CLAUDE_CODE_ID, claudeCodeSessionEnv, IdeProbe, waitForIdeLock } from "../helpers/claudeIde.ts";
import { CMAKE_TOOLS_ID, cmakeToolsMissing, writeCMakeProject } from "../helpers/cmakeFixture.ts";
import { waitForEslintDiagnostics } from "../helpers/eslintReady.ts";
import { fgAfterText, findTextCell, frameLine, frameToText, textInBox } from "../helpers/frame.ts";
import { npmMissing } from "../helpers/npmProject.ts";
import { pythonMissing } from "../helpers/pythonMissing.ts";
import {
    TAILWIND_CLASSES,
    TAILWIND_CLASSES_COLUMN,
    TAILWIND_EMPTY_CLASS_COLUMN,
    TAILWIND_NAMED_COLOR_CLASS,
    TAILWIND_P4_COLUMN,
    writeTailwindProject,
} from "../helpers/tailwindFixture.ts";
import { GRAPHQL_ID, GRAPHQL_SAMPLE_DIR } from "../helpers/graphqlFixture.ts";
import {
    expectRevisionReadOnly,
    GITLENS_ID,
    openFirstRevision,
    SECOND_TEXT,
    writeGitlensRepo,
} from "../helpers/gitlensFixture.ts";
import { ASTRO_ID, ASTRO_SAMPLE_DIR } from "../helpers/astroFixture.ts";
import { MDX_ID, MDX_SAMPLE_DIR } from "../helpers/mdxFixture.ts";
import { HARDHAT_SOLIDITY_ID, writeHardhatProject } from "../helpers/hardhatFixture.ts";
import {
    GRADLE_HELLO_OUTPUT,
    GRADLE_ID,
    GRADLE_PROJECT_NAME,
    gradleJdkMissing,
    writeGradleProject,
} from "../helpers/gradleFixture.ts";
import { findNode } from "../helpers/inspectorClient.ts";
import {
    CSV_LINT_ERROR,
    csvLintColor,
    hoverCsvLint,
    RAINBOW_CSV_ID,
    showsRainbowColumns,
    writeRainbowCsvProject,
} from "../helpers/rainbowCsvFixture.ts";
import {
    MAKEFILE_CONFIGURE_QUESTION,
    MAKEFILE_HELLO_RECIPE,
    MAKEFILE_TOOLS_ID,
    makefileToolsMissing,
    writeMakefileProject,
} from "../helpers/makefileFixture.ts";
import { JAVA_DEBUG_ID, jdkMissing, writeJavaDebugProject } from "../helpers/javaDebugFixture.ts";
import { JAVA_TEST_FAILURE, JAVA_TEST_ID, writeJavaTestProject } from "../helpers/javaTestFixture.ts";
import {
    acceptKotlinFirstRun,
    KOTLIN_ID,
    KOTLIN_SETTINGS,
    kotlinToolsMissing,
    TYPE_MISMATCH,
    writeKotlinProject,
} from "../helpers/kotlinFixture.ts";
import { OXC_FIXED_AND_FORMATTED, OXC_ID, OXC_SETTINGS, writeOxcProject } from "../helpers/oxcFixture.ts";
import { MYPY_ASSIGNMENT_ERROR, MYPY_ID, MYPY_SETTINGS, writeMypyProject } from "../helpers/mypyFixture.ts";
import { TOML_BROKEN_TAIL_LENGTH, writeTomlProject } from "../helpers/tomlProject.ts";
import {
    searchFooWithoutSwatch,
    typeVimKeys,
    VIM_ID,
    VIM_LINES,
    waitForVimMode,
    writeVimProject,
} from "../helpers/vimFixture.ts";
import { waitUntil } from "../helpers/waitFor.ts";
import { XML_ID, XML_SAMPLE_DIR, XML_SETTINGS } from "../helpers/xmlFixture.ts";
import { strongIsBold, TINYMIST_ID, TYPST_SAMPLE_DIR } from "../helpers/typstFixture.ts";
import { STYLELINT_FIXED, STYLELINT_ID, STYLELINT_RULE, writeStylelintProject } from "../helpers/stylelintFixture.ts";

import { expectNotRegistered } from "./apiJournal.ts";

/**
 * A check exercises the extension's real functionality and inspects editor state, not the mere fact
 * of loading (lesson #194/#195). The table is incomplete by design: a missing check blocks nothing,
 * the marketplace decides the lineup.
 */

const here = fileURLToPath(new URL(".", import.meta.url));
const FIXTURES = resolve(here, "..", "fixtures");

export interface ICheckContext {
    /** Session root; the extension is already installed from the registry into `<root>/user-data-dir`. */
    readonly root: string;
    /** Where the installed extension is unpacked. */
    readonly extensionDir: string;
}

export interface IMarketplaceCheck {
    readonly id: string;
    /** Paths inside the installed extension's directory that must exist. */
    readonly expectFiles: readonly string[];
    /** Case timeout when the default is too short (language server cold start). */
    readonly timeoutMs?: number;
    /**
     * Skip reason when an external tool is missing (Go toolchain for `golang.go`), like scenario
     * `requires`: CI installs the tool in the job, locally the case is honestly skipped without it.
     */
    requires?(): string | undefined;
    run(ctx: ICheckContext): Promise<void>;
}

/**
 * What `hashicorp.terraform` stores after a token sign-in (`HashiCorpTerraformCloudSession` in its secrets): with a
 * host name its provider answers `getSessions` without asking app.terraform.io.
 */
/** The status bar Accounts entry with one request (`$(account) 1`): the Nerd Font glyph or its Unicode fallback. */
function accountsEntryWithOneRequest(frame: Parameters<typeof findTextCell>[0]): ReturnType<typeof findTextCell> {
    return findTextCell(frame, "\ueb99 1") ?? findTextCell(frame, "☺ 1");
}

function seedTerraformCloudSession(root: string): void {
    const profileDir = join(root, "user-data-dir", "user-data", "User");
    mkdirSync(profileDir, { recursive: true });
    const session = {
        accessToken: "fake",
        hostName: "app.terraform.io",
        account: { label: "demo", id: "user-1" },
        id: "HashiCorpTerraformCloud",
        scopes: [],
    };
    writeFileSync(
        join(profileDir, "secrets.json"),
        JSON.stringify({ "hashicorp.terraform": { HashiCorpTerraformCloudSession: JSON.stringify(session) } }),
        { mode: 0o600 },
    );
}

/**
 * The HCP Terraform organization `hashicorp.terraform` keeps in its `workspaceState` for the folder `workspace`: without
 * one its trees return before asking for a session.
 */
function seedTerraformCloudOrganization(root: string, workspace: string): void {
    const dir = join(root, "user-data-dir", "user-data", "User", "workspaceStorage", computeWorkspaceId(workspace));
    mkdirSync(dir, { recursive: true });
    writeFileSync(
        join(dir, "state.json"),
        JSON.stringify({ "extensionState/hashicorp.terraform": { "terraform.cloud.organization": "demo-org" } }),
    );
}

/** The effect is read via the inspector, with no PTY input, so the check works on all platforms. */
async function expectTabSize(ctx: ICheckContext, file: string, tabSize: number): Promise<void> {
    const app = await startHeadlessApp({ root: ctx.root, keepRoot: true, open: [file] });
    try {
        await app.session.waitForDocument(
            (root) => findNode(root, (n) => n.type === "EditorElement")?.state?.tabSize === tabSize,
            { timeoutMs: 40_000 },
        );
    } finally {
        await app.dispose();
    }
}

export const MARKETPLACE_CHECKS: readonly IMarketplaceCheck[] = [
    {
        // kind: "native", declarative: only a language and grammar contribution, no extension host
        // is started for it at all. Source and packager live in the sibling `sample-extension/`.
        id: "test.sample-lang",
        expectFiles: ["package.json", "syntaxes/diodesample.tmGrammar.json"],
        run: async (ctx) => {
            // The observable effect of the language contribution is the language name in the
            // status bar: a `.diodesample` file is no longer Plain Text.
            const file = join(ctx.root, "sample.diodesample");
            writeFileSync(file, "sample marketplace 42\n# comment\n");
            const app = await startHeadlessApp({ root: ctx.root, keepRoot: true, open: [file] });
            try {
                await app.session.waitForText((text) => text.includes("Diode Sample"), { timeoutMs: 40_000 });
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "native", runtime extension: `main` + subprocess extension host.
        id: "test.tab-setter",
        expectFiles: ["package.json", "extension.js"],
        run: async (ctx) => {
            // On activation the extension sets tabSize=7 on the active editor via
            // `vscode.window.activeTextEditor.options`, so this covers both the
            // subprocess extension host and the RPC to it.
            await expectTabSize(ctx, join(FIXTURES, "tabbed.txt"), 7);
        },
    },
    {
        // kind: "proxy-openvsx": a third-party .vsix downloaded from open-vsx by the URL in the metadata.
        id: "EditorConfig.EditorConfig",
        expectFiles: ["package.json", "out/editorConfigMain.js", "node_modules/editorconfig/lib/index.js"],
        run: async (ctx) => {
            // `[*.tabbed] indent_size = 3` from the project's .editorconfig; the project is copied into
            // the session root so the run doesn't depend on the repository's .editorconfig.
            const project = join(ctx.root, "editorconfig-project");
            cpSync(join(FIXTURES, "editorconfig", "project"), project, { recursive: true });
            await expectTabSize(ctx, join(project, "indent.tabbed"), 3);
        },
    },
    {
        // kind: "proxy-openvsx": the real basedpyright. Activation relies on the curated default
        // `basedpyright.importStrategy: "useBundled"` (`curatedConfigInjection`): the manifest's
        // `fromEnvironment` calls the ms-python.python API and crashes activate().
        id: "detachhead.basedpyright",
        expectFiles: [
            "package.json",
            "dist/extension.js",
            "dist/server.js",
            "dist/typeshed-fallback/stdlib/builtins.pyi",
        ],
        // The bundled server's cold start takes tens of seconds on top of downloading
        // the 6.4 MB artifact: the default 240 s barely suffices.
        timeoutMs: 420_000,
        run: async (ctx) => {
            // Type error → undercurl (StyleFlags.Undercurl === 8), the readiness signal of our LSP e2e.
            const file = join(ctx.root, "typed.py");
            writeFileSync(file, 'reply: int = "hi"\nprint(reply)\n');
            const app = await startHeadlessApp({ root: ctx.root, keepRoot: true, open: [file] });
            try {
                await waitUntil(
                    () => app.session.captureFrame(),
                    (frame) => frame.cells.some((cell) => (cell.style & 8) !== 0),
                    { describe: "undercurl squiggle from basedpyright", timeoutMs: 180_000, intervalMs: 500 },
                );
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx", PLATFORM-SPECIFIC vsix: the real ruff. Proves the whole platform route:
        // machine `targetPlatform` → its artifact → unpacking with the exec bit → spawning the native
        // `ruff server` → diagnostics in the frame. Plus the curated `ruff.importStrategy: "useBundled"`.
        id: "charliermarsh.ruff",
        expectFiles: ["package.json", "dist/extension.js", "bundled/libs/bin/ruff"],
        timeoutMs: 420_000,
        run: async (ctx) => {
            // Unused import → F401 from the default rule set → undercurl.
            const file = join(ctx.root, "lint.py");
            writeFileSync(file, "import sys\n\nprint(1)\n");
            const app = await startHeadlessApp({ root: ctx.root, keepRoot: true, open: [file] });
            try {
                await waitUntil(
                    () => app.session.captureFrame(),
                    (frame) => frame.cells.some((cell) => (cell.style & 8) !== 0),
                    { describe: "undercurl squiggle from ruff", timeoutMs: 180_000, intervalMs: 500 },
                );
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx", PLATFORM-SPECIFIC vsix with the native `bin/pyrefly` language server: no
        // Python or ms-python.python needed (`from-environment` falls back to the bundled binary).
        id: "meta.pyrefly",
        expectFiles: ["package.json", "dist/extension.js", "bin/pyrefly"],
        timeoutMs: 420_000,
        run: async (ctx) => {
            // Without a `pyrefly.toml` Pyrefly runs the `basic` preset, which has no `bad-assignment`: the
            // config file is what turns the type error into an undercurl, in VS Code too.
            writeFileSync(join(ctx.root, "pyrefly.toml"), "");
            const file = join(ctx.root, "typed.py");
            writeFileSync(file, 'reply: int = "hi"\nprint(reply)\n');
            const app = await startHeadlessApp({ root: ctx.root, keepRoot: true, open: [file] });
            try {
                await waitUntil(
                    () => app.session.captureFrame(),
                    (frame) => frame.cells.some((cell) => (cell.style & StyleFlags.Undercurl) !== 0),
                    { describe: "undercurl squiggle from pyrefly", timeoutMs: 180_000, intervalMs: 500 },
                );
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx", universal: black and its LSP server are pure Python inside the vsix, run by the
        // interpreter ms-python.python (a dependency from the registry) finds — the machine's python3, no setting.
        id: BLACK_ID,
        expectFiles: ["package.json", "dist/extension.js", "bundled/tool/lsp_server.py", "bundled/libs/black"],
        timeoutMs: 420_000,
        requires: pythonMissing,
        run: async (ctx) => {
            const file = writeBlackProject(join(ctx.root, "black-project"));
            const app = await startHeadlessApp({
                root: ctx.root,
                keepRoot: true,
                open: [dirname(file), file],
                settings: BLACK_SETTINGS,
            });
            const { session } = app;
            try {
                // Format Document is a no-op until the server registers the formatter: repeat until black's output.
                await waitUntil(
                    async () => {
                        await session.executeCommand("editor.action.formatDocument");
                        return session.captureFrame();
                    },
                    (frame) => frameToText(frame).includes('values = {"alpha": 1, "beta": 2, "gamma": 3}'),
                    { describe: "messy.py formatted by black", timeoutMs: 180_000, intervalMs: 1_000 },
                );
                // Saved (black again on save): black's exact output, with the final newline it appended.
                await session.executeCommand("workbench.action.files.save");
                await waitUntil(
                    () => readFileSync(file, "utf8"),
                    (text) => text === BLACK_FORMATTED,
                    { describe: "messy.py on disk is black's output", timeoutMs: 30_000, intervalMs: 250 },
                );
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx", universal: flake8 and its LSP server are pure Python inside the vsix, run by the
        // interpreter ms-python.python (a dependency from the registry) finds — the machine's python3, no setting.
        id: FLAKE8_ID,
        expectFiles: ["package.json", "dist/extension.js", "bundled/tool/lsp_server.py", "bundled/libs/flake8"],
        timeoutMs: 420_000,
        requires: pythonMissing,
        run: async (ctx) => {
            const file = writeFlake8Project(join(ctx.root, "flake8-project"));
            const app = await startHeadlessApp({ root: ctx.root, keepRoot: true, open: [dirname(file), file] });
            const { session } = app;
            try {
                // The unused `import os` → F401 → undercurl in the open file.
                await waitUntil(
                    () => session.captureFrame(),
                    (frame) => frame.cells.some((cell) => (cell.style & StyleFlags.Undercurl) !== 0),
                    { describe: "undercurl squiggle from flake8", timeoutMs: 180_000, intervalMs: 500 },
                );
                await session.executeCommand("workbench.actions.view.problems");
                await waitUntil(
                    () => session.captureFrame(),
                    (frame) => {
                        const text = frameToText(frame);
                        return text.includes(FLAKE8_UNUSED_IMPORT) && text.includes("Flake8(F401)");
                    },
                    { describe: "flake8's F401 in Problems", timeoutMs: 60_000, intervalMs: 500 },
                );
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx", universal: mypy and its LSP server are pure Python inside the vsix, run by the
        // interpreter ms-python.python (a dependency from the registry) finds — the machine's python3, no setting.
        id: MYPY_ID,
        expectFiles: ["package.json", "dist/extension.js", "bundled/tool/lsp_server.py", "bundled/libs/mypy"],
        timeoutMs: 420_000,
        requires: pythonMissing,
        run: async (ctx) => {
            const file = writeMypyProject(join(ctx.root, "mypy-project"));
            const app = await startHeadlessApp({
                root: ctx.root,
                keepRoot: true,
                open: [dirname(file), file],
                settings: MYPY_SETTINGS,
            });
            const { session } = app;
            try {
                // `reply: int = "hi"` → mypy's assignment error → undercurl in the open file.
                await waitUntil(
                    () => session.captureFrame(),
                    (frame) => frame.cells.some((cell) => (cell.style & StyleFlags.Undercurl) !== 0),
                    { describe: "undercurl squiggle from mypy", timeoutMs: 180_000, intervalMs: 500 },
                );
                // reportingScope: workspace — Problems lists the file that was never opened, with mypy's message.
                await session.executeCommand("workbench.actions.view.problems");
                await waitUntil(
                    () => session.captureFrame(),
                    (frame) => {
                        const text = frameToText(frame);
                        return text.includes("unopened.py") && text.includes(MYPY_ASSIGNMENT_ERROR);
                    },
                    { describe: "mypy's error of unopened.py in Problems", timeoutMs: 120_000, intervalMs: 500 },
                );
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx", PLATFORM-SPECIFIC vsix with debugpy as Python inside (`bundled/libs`), run by the
        // interpreter ms-python.python (a dependency from the registry) finds — the machine's python3, no setting.
        // activate() registers a port attributes provider (proposed): before it was accepted as a no-op the
        // activation threw midway.
        id: DEBUGPY_ID,
        expectFiles: ["package.json", "dist/extension.js", "bundled/libs/debugpy"],
        timeoutMs: 420_000,
        requires: pythonMissing,
        run: async (ctx) => {
            const file = writeDebugpyProject(join(ctx.root, "debugpy-project"));
            const app = await startHeadlessApp({ root: ctx.root, keepRoot: true, open: [dirname(file), file] });
            const { session } = app;
            try {
                await session.waitForText((text) => text.includes("total = a + b"), { timeoutMs: 60_000 });
                // F9 on line 2, F5 runs the `debugpy` launch configuration: paused in add() with its locals.
                await session.sendKey("ArrowDown");
                await session.sendKey("F9");
                await session.sendKey("F5");
                await session.waitForText(
                    (text) => text.includes("add  app.py:2") && text.includes("a: 2") && text.includes("b: 3"),
                    { timeoutMs: 180_000, intervalMs: 500 },
                );
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx", universal. The debug server is a jdt.ls bundle: redhat.java (not in the manifest) comes
        // from the registry too (`installVsix`), the program runs on the machine's JDK. The Run | Debug code lens waits for the
        // redhat.java API through Extension.activate(), which rejected a dormant extension before 0.21.1.
        id: JAVA_DEBUG_ID,
        expectFiles: ["package.json", "dist/extension.js", "server/com.microsoft.java.debug.plugin-0.53.2.jar"],
        // Installing the 139 MB redhat.java, importing the Maven project, two JVMs and the debuggee.
        timeoutMs: 600_000,
        requires: jdkMissing,
        run: async (ctx) => {
            // The project lives in a subdirectory: the root holds `user-data-dir/` with jdt.ls's eclipse state.
            const projectRoot = join(ctx.root, "javaproj");
            const file = writeJavaDebugProject(projectRoot);
            const app = await startHeadlessApp({
                root: ctx.root,
                keepRoot: true,
                open: [projectRoot, file],
                installVsix: [JAVA_ID],
                settings: { "redhat.telemetry.enabled": false },
            });
            const { session } = app;
            try {
                await session.waitForText((text) => text.includes("Run | Debug"), { timeoutMs: 420_000 });
                // F9 on `int total = a + b;` (line 5), F5 with no launch.json debugs the main class: paused in add().
                for (let i = 0; i < 4; i++) await session.sendKey("ArrowDown");
                await session.sendKey("F9");
                await session.sendKey("F5");
                await session.waitForText(
                    (text) => text.includes("App.add(int,int)") && text.includes("a: 0") && text.includes("b: 0"),
                    { timeoutMs: 120_000, intervalMs: 500 },
                );
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx", universal. The manifest declares redhat.java and vscjava.vscode-java-debug: the install
        // brings both from the registry. Run All from the Testing view: the failed test's badge after its line.
        id: JAVA_TEST_ID,
        expectFiles: ["package.json", "dist/extension.bundle.js", "server/com.microsoft.java.test.plugin-0.43.1.jar"],
        // redhat.java, the Maven import with JUnit from Maven Central, and the test JVM.
        timeoutMs: 600_000,
        requires: jdkMissing,
        run: async (ctx) => {
            // The project lives in a subdirectory: the root holds `user-data-dir/` with jdt.ls's eclipse state.
            const projectRoot = join(ctx.root, "javaproj");
            const file = writeJavaTestProject(projectRoot);
            const app = await startHeadlessApp({
                root: ctx.root,
                keepRoot: true,
                open: [projectRoot, file],
                settings: { "redhat.telemetry.enabled": false },
            });
            const { session } = app;
            try {
                // The Testing container appears with the first controller; the extension creates it once jdt.ls is
                // ready and sets this key right after. The view's root is the Maven project.
                await waitUntil(
                    () => session.getContextKey("java:testRunnerActivated"),
                    (value) => value === true,
                    { describe: "java:testRunnerActivated", timeoutMs: 420_000, intervalMs: 1000 },
                );
                await session.executeCommand("workbench.view.extension.test");
                await session.waitForText((text) => text.includes("java-test"), { timeoutMs: 120_000 });
                await session.executeCommand("testing.runAll");
                await session.waitForText((text) => text.includes(JAVA_TEST_FAILURE) && text.includes("1/2"), {
                    timeoutMs: 120_000,
                    intervalMs: 500,
                });
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx", universal: no server inside, the extension downloads kotlin-language-server on first
        // start, and on Node.js 26 its unpacking hangs. The check gives it the server through `kotlin.languageServer.path`
        // (the readme's workaround); the server resolves the Gradle classpath with the machine's `gradle` on the JDK.
        id: KOTLIN_ID,
        expectFiles: ["package.json", "dist/extension.js", "syntaxes/kotlin.tmLanguage.json"],
        // Gradle resolves the project (the Kotlin plugin from the network on a cold cache), then the compiler indexes.
        timeoutMs: 600_000,
        requires: kotlinToolsMissing,
        run: async (ctx) => {
            // The project lives in a subdirectory: the root holds `user-data-dir/`.
            const projectRoot = join(ctx.root, "ktproj");
            const file = writeKotlinProject(projectRoot);
            const app = await startHeadlessApp({
                root: ctx.root,
                keepRoot: true,
                open: [projectRoot, file],
                settings: KOTLIN_SETTINGS,
            });
            const { session } = app;
            try {
                await acceptKotlinFirstRun(session);
                // TYPE_MISMATCH alone in Problems: `println` resolved, so the Gradle classpath with the stdlib arrived.
                await session.executeCommand("workbench.actions.view.problems");
                await session.waitForText((t) => t.includes(TYPE_MISMATCH) && !t.includes("UNRESOLVED_REFERENCE"), {
                    timeoutMs: 420_000,
                    intervalMs: 1000,
                });
                await waitUntil(
                    () => session.captureFrame(),
                    (frame) => frame.cells.some((cell) => (cell.style & StyleFlags.Undercurl) !== 0),
                    { describe: "undercurl from kotlin-language-server", timeoutMs: 30_000, intervalMs: 500 },
                );
                // The caret inside `greet` of `greeter.greet()` (line 5) → hover with its signature.
                await session.executeCommand("workbench.action.focusActiveEditorGroup");
                for (let i = 0; i < 4; i++) await session.key("ArrowDown");
                await session.key("End");
                for (let i = 0; i < 3; i++) await session.key("ArrowLeft");
                await session.executeCommand("editor.action.showHover");
                await session.waitForText((t) => t.includes("fun greet(): String"), { timeoutMs: 60_000 });
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx", PLATFORM-SPECIFIC vsix with the native `out/tinymist` (language server, Typst compiler,
        // typstyle): no toolchain. activate() registers drop and paste edit providers without checking for the
        // functions: before they were accepted as no-ops the activation failed and nothing worked.
        id: TINYMIST_ID,
        expectFiles: ["package.json", "out/extension.js", "out/tinymist"],
        timeoutMs: 420_000,
        run: async (ctx) => {
            const project = join(ctx.root, "typst-project");
            cpSync(TYPST_SAMPLE_DIR, project, { recursive: true });
            const main = join(project, "main.typ");
            const app = await startHeadlessApp({ root: ctx.root, keepRoot: true, open: [project, main] });
            const { session } = app;
            try {
                // `*Strong*` is bold only through the server's semantic tokens: the grammar leaves it plain.
                await waitUntil(() => session.captureFrame(), strongIsBold, {
                    describe: "*Strong* drawn bold by Tinymist",
                    timeoutMs: 180_000,
                    intervalMs: 500,
                });

                await session.executeCommand("tinymist.exportCurrentPdf");
                await waitUntil(
                    () => existsSync(join(project, "main.pdf")),
                    (exists) => exists,
                    { describe: "main.pdf next to main.typ", timeoutMs: 60_000, intervalMs: 500 },
                );
                await session.executeCommand("notifications.clearAll");

                // Key by key, as a user types: `#tab` offers `table`.
                await session.key("Ctrl+End");
                for (const key of ["#", "t", "a", "b"]) await session.key(key);
                await session.waitForNode("#suggestWidget", { timeoutMs: 30_000 });
                await session.waitForText((t) => t.includes("table"), { timeoutMs: 30_000 });
                await session.key("Escape");
                for (let i = 0; i < "#tab".length; i++) await session.key("Backspace");

                // An unclosed parenthesis → Typst's syntax error as an undercurl.
                await session.text("#let x = (1 +");
                await waitUntil(
                    () => session.captureFrame(),
                    (frame) => frame.cells.some((cell) => (cell.style & StyleFlags.Undercurl) !== 0),
                    { describe: "undercurl from Tinymist", timeoutMs: 60_000, intervalMs: 500 },
                );
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx", universal vsix: the Intelephense server is a node script inside it, PHP itself is
        // not needed. Proprietary freemium: the free features (diagnostics, hover, completion, F12) need no key.
        id: "bmewburn.vscode-intelephense-client",
        expectFiles: ["package.json", "lib/extension.js", "node_modules/intelephense/lib/intelephense.js"],
        timeoutMs: 420_000,
        run: async (ctx) => {
            // A call of an unknown function → "Undefined function" (P1010) → undercurl.
            const file = join(ctx.root, "main.php");
            writeFileSync(file, "<?php\n\nundefined_function_call();\n");
            const app = await startHeadlessApp({ root: ctx.root, keepRoot: true, open: [file] });
            try {
                await waitUntil(
                    () => app.session.captureFrame(),
                    (frame) => frame.cells.some((cell) => (cell.style & StyleFlags.Undercurl) !== 0),
                    { describe: "undercurl squiggle from intelephense", timeoutMs: 180_000, intervalMs: 500 },
                );
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx", universal vsix: bash-language-server is a node script inside it. Its diagnostics are
        // the machine's `shellcheck` (CI installs it with apt), the hover is its own tree-sitter analysis.
        id: BASH_IDE_ID,
        expectFiles: ["package.json", "out/extension.js", "out/server.js"],
        timeoutMs: 300_000,
        requires: bashToolsMissing,
        run: async (ctx) => {
            const project = join(ctx.root, "bash-project");
            cpSync(BASH_IDE_SAMPLE_DIR, project, { recursive: true });
            const app = await startHeadlessApp({
                root: ctx.root,
                keepRoot: true,
                open: [project, join(project, "main.sh")],
            });
            const { session } = app;
            try {
                // `echo $x` → SC2086 → undercurl.
                await waitUntil(
                    () => session.captureFrame(),
                    (frame) => frame.cells.some((cell) => (cell.style & StyleFlags.Undercurl) !== 0),
                    { describe: "undercurl squiggle from Bash IDE", timeoutMs: 120_000, intervalMs: 500 },
                );
                // `greet` on line 7, defined in the sourced lib.sh: the hover carries the comment above it.
                await session.key("Ctrl+Home");
                for (let i = 0; i < 6; i++) await session.key("ArrowDown");
                await session.executeCommand("editor.action.showHover");
                await session.waitForText((t) => t.includes("Prints a greeting for the given name."), {
                    timeoutMs: 30_000,
                });
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx", universal: ansible-language-server is a node script inside the vsix; the dependencies
        // (ms-python.python, ms-python.vscode-python-envs, redhat.vscode-yaml) come from the registry too. The hover is
        // the machine's `ansible-doc`, the diagnostics its `ansible-lint` (CI installs both with pipx).
        id: ANSIBLE_ID,
        expectFiles: ["package.json", "dist/extension/extension.js"],
        timeoutMs: 420_000,
        requires: ansibleToolsMissing,
        run: async (ctx) => {
            const project = join(ctx.root, "ansible-project");
            cpSync(ANSIBLE_SAMPLE_DIR, project, { recursive: true });
            const app = await startHeadlessApp({
                root: ctx.root,
                keepRoot: true,
                open: [project, join(project, "playbook.yml")],
                settings: ANSIBLE_SETTINGS,
            });
            const { session } = app;
            try {
                // `playbook.yml` is the extension's `ansible` language, not YAML.
                await session.waitForDocument(
                    (root) => findNode(root, (n) => n.type === "EditorElement")?.state?.languageId === "ansible",
                    { timeoutMs: 180_000 },
                );
                // The `ansible.builtin.shell` task → command-instead-of-shell from ansible-lint → undercurl.
                await waitUntil(
                    () => session.captureFrame(),
                    (frame) => frame.cells.some((cell) => (cell.style & StyleFlags.Undercurl) !== 0),
                    { describe: "undercurl squiggle from ansible-lint", timeoutMs: 180_000, intervalMs: 500 },
                );
                // `ansible.builtin.copy` on line 5: the module documentation from ansible-doc.
                await session.key("Ctrl+Home");
                for (let i = 0; i < 4; i++) await session.key("ArrowDown");
                for (let i = 0; i < 12; i++) await session.key("ArrowRight");
                await session.executeCommand("editor.action.showHover");
                await session.waitForText((t) => t.includes("Copy files to remote locations"), { timeoutMs: 60_000 });
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx", universal: the language server runs on Node.js inside the vsix. The language and the
        // grammar come from `extensionDependencies` (GraphQL.vscode-graphql-syntax), installed from the registry too.
        id: GRAPHQL_ID,
        expectFiles: ["package.json", "out/extension.js"],
        timeoutMs: 300_000,
        run: async (ctx) => {
            const project = join(ctx.root, "graphql-project");
            cpSync(GRAPHQL_SAMPLE_DIR, project, { recursive: true });
            const app = await startHeadlessApp({
                root: ctx.root,
                keepRoot: true,
                open: [project, join(project, "query.graphql")],
            });
            const { session } = app;
            try {
                // `pages` is not a field of `Book` in the schema from `.graphqlrc.yml` → undercurl.
                const frame = await waitUntil(
                    () => session.captureFrame(),
                    (f) => f.cells.some((cell) => (cell.style & StyleFlags.Undercurl) !== 0),
                    { describe: "undercurl squiggle from the GraphQL server", timeoutMs: 180_000, intervalMs: 500 },
                );
                // The dependency's grammar is there: the keyword `query` is not drawn like the brace after the name.
                if (
                    fgAfterText(frame, "query Shelf {") === fgAfterText(frame, "query Shelf {", "query Shelf ".length)
                ) {
                    throw new Error("`query` is not highlighted");
                }

                // Hover on `title` (line 3): the type and the description from the schema.
                await session.key("Ctrl+Home");
                for (let i = 0; i < 2; i++) await session.key("ArrowDown");
                await session.key("End");
                await session.key("ArrowLeft");
                await session.executeCommand("editor.action.showHover");
                await session.waitForText((t) => t.includes("Book.title: String!") && t.includes("The book's title."), {
                    timeoutMs: 30_000,
                });
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx", universal: the language server, TypeScript and Prettier are bundled. The extension
        // reads its `tsdk` from `<env.appRoot>/extensions/node_modules/typescript/lib` in activate(): without
        // TypeScript there it threw `Cannot read properties of undefined (reading 'tsdk')` and nothing worked.
        id: ASTRO_ID,
        expectFiles: ["package.json", "dist/node/client.js", "dist/node/server.js"],
        timeoutMs: 300_000,
        run: async (ctx) => {
            const project = join(ctx.root, "astro-project");
            cpSync(ASTRO_SAMPLE_DIR, project, { recursive: true });
            const app = await startHeadlessApp({
                root: ctx.root,
                keepRoot: true,
                open: [project, join(project, "src", "pages", "index.astro")],
            });
            const { session } = app;
            try {
                // `const count: number = "three"` in the frontmatter → TypeScript's undercurl.
                const frame = await waitUntil(
                    () => session.captureFrame(),
                    (f) => f.cells.some((cell) => (cell.style & StyleFlags.Undercurl) !== 0),
                    { describe: "undercurl from the Astro server", timeoutMs: 180_000, intervalMs: 500 },
                );
                // The extension's grammar: the keyword `const` is not drawn like the name after it.
                if (fgAfterText(frame, "const count") === fgAfterText(frame, "const count", "const ".length)) {
                    throw new Error("`const` is not highlighted");
                }

                // Hover on the imported component (line 6, `<Card`).
                await session.executeCommand("workbench.action.gotoLine");
                await session.text("6:7");
                await session.key("Enter");
                await session.executeCommand("editor.action.showHover");
                await session.waitForText((t) => t.includes("function Card(_props: Props)"), { timeoutMs: 30_000 });
                await session.key("Escape");

                // Astro: Find File References sets `references.preferredLocation` of the built-in references-view
                // around the command: both importers of Card.astro, the page and the `.ts` file.
                await session.executeCommand("workbench.action.quickOpen", "Card.astro");
                await session.key("Enter");
                await session.waitForText((t) => t.includes("Astro.props"), { timeoutMs: 20_000 });
                await session.executeCommand("astro.findFileReferences");
                await session.waitForText((t) => t.includes("2 results in 2 files") && t.includes("src/util.ts"), {
                    timeoutMs: 60_000,
                });
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx", universal. The TypeScript features of `.mdx` come from the extension's tsserver plugin
        // in the built-in TypeScript, which the extension wakes with `extensions.getExtension(...).activate()`: before
        // that API activated anything, an `.mdx`-only session had highlighting and nothing else.
        id: MDX_ID,
        expectFiles: [
            "package.json",
            "out/extension.js",
            "out/language-server.js",
            "node_modules/@mdx-js/typescript-plugin.js",
        ],
        timeoutMs: 300_000,
        run: async (ctx) => {
            const project = join(ctx.root, "mdx-project");
            cpSync(MDX_SAMPLE_DIR, project, { recursive: true });
            const app = await startHeadlessApp({
                root: ctx.root,
                keepRoot: true,
                open: [project, join(project, "doc.mdx")],
            });
            const { session } = app;
            try {
                // `{missingName.length}` → TypeScript's undercurl through the plugin.
                const frame = await waitUntil(
                    () => session.captureFrame(),
                    (f) => f.cells.some((cell) => (cell.style & StyleFlags.Undercurl) !== 0),
                    { describe: "undercurl from the MDX TypeScript plugin", timeoutMs: 180_000, intervalMs: 500 },
                );
                // The extension's grammar: the heading and the JSX tag name are not drawn like plain text.
                const plain = fgAfterText(frame, "Some");
                if (fgAfterText(frame, "# Hello") === plain) throw new Error("the heading is not highlighted");
                if (fgAfterText(frame, "<Button", 1) === plain) throw new Error("the JSX tag is not highlighted");

                // Hover on the imported component (line 7, `<Button`).
                await session.executeCommand("workbench.action.gotoLine");
                await session.text("7:3");
                await session.key("Enter");
                await session.executeCommand("editor.action.showHover");
                await session.waitForText((t) => t.includes("function Button(props"), { timeoutMs: 30_000 });
                await session.key("Escape");

                // MDX: Toggle Strong on `word` (line 5): the server answers with a workspace edit.
                await session.executeCommand("workbench.action.gotoLine");
                await session.text("5:26");
                await session.key("Enter");
                for (let i = 0; i < "word".length; i++) await session.key("Shift+ArrowRight");
                await session.executeCommand("mdx.toggleStrong");
                await session.waitForText((t) => t.includes("a **word** here"), { timeoutMs: 30_000 });
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx", universal: the language server runs on Node.js inside the vsix, solc is downloaded by
        // the project's Hardhat (npm, cached). Its `taskDefinitions` are gated on `shellExecutionSupported`: before the
        // key was set, Run Task did not list the `hardhat` type.
        id: HARDHAT_SOLIDITY_ID,
        expectFiles: ["package.json", "out/extension.js", "server/out/index.js"],
        requires: npmMissing,
        timeoutMs: 300_000,
        run: async (ctx) => {
            const project = join(ctx.root, "hardhat-project");
            writeHardhatProject(project);
            const app = await startHeadlessApp({
                root: ctx.root,
                keepRoot: true,
                open: [project, join(project, "contracts", "Token.sol")],
            });
            const { session } = app;
            try {
                // `uint256 count = "many"` → solc's undercurl.
                const frame = await waitUntil(
                    () => session.captureFrame(),
                    (f) => f.cells.some((cell) => (cell.style & StyleFlags.Undercurl) !== 0),
                    { describe: "undercurl from solc", timeoutMs: 180_000, intervalMs: 500 },
                );
                // The extension's grammar: the keyword `contract` is not drawn like the name after it.
                if (fgAfterText(frame, "contract Token") === fgAfterText(frame, "contract Token", "contract ".length)) {
                    throw new Error("`contract` is not highlighted");
                }

                // Hover on the state variable (line 10, `balances[to]`).
                await session.executeCommand("workbench.action.gotoLine");
                await session.text("10:10");
                await session.key("Enter");
                await session.executeCommand("editor.action.showHover");
                // The declaration is on screen anyway (line 7): the text counts only inside the hover widget.
                const hover = await session.waitForNode("#hoverWidget", { timeoutMs: 30_000 });
                await waitUntil(
                    () => session.captureFrame(),
                    (f) => textInBox(f, hover.box).includes("mapping(address => uint256) public balances"),
                    { describe: "hover on balances", timeoutMs: 30_000, intervalMs: 300 },
                );
                await session.key("Escape");

                // F12 on the imported base contract (line 6, `is Ownable`).
                await session.executeCommand("workbench.action.gotoLine");
                await session.text("6:20");
                await session.key("Enter");
                await session.key("F12");
                await session.waitForText((t) => t.includes("Restricts calls to the deployer."), { timeoutMs: 30_000 });

                await session.executeCommand("workbench.action.tasks.runTask");
                await session.waitForText((t) => t.includes("contributed"), { timeoutMs: 20_000 });
                await session.text("hardhat");
                await session.key("Enter");
                await session.waitForText((t) => t.includes("hardhat: compile"), { timeoutMs: 30_000 });
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx", PLATFORM-SPECIFIC vsix with the native LemMinX binary (`server/lemminx-*`): no Java.
        // Auto-closing on `>` comes twice from the server, as an `insertSnippet` and as an inline completion: the
        // inserted tag must not keep the stale ghost text of the same tag next to it.
        id: XML_ID,
        expectFiles: ["package.json", "dist/extension.js"],
        timeoutMs: 420_000,
        run: async (ctx) => {
            const project = join(ctx.root, "xml-project");
            cpSync(XML_SAMPLE_DIR, project, { recursive: true });
            const app = await startHeadlessApp({
                root: ctx.root,
                keepRoot: true,
                open: [project, join(project, "broken.xml")],
                settings: XML_SETTINGS,
            });
            const { session } = app;
            try {
                // The unclosed `<item>` → ETagRequired → undercurl.
                await waitUntil(
                    () => session.captureFrame(),
                    (frame) => frame.cells.some((cell) => (cell.style & StyleFlags.Undercurl) !== 0),
                    { describe: "undercurl squiggle from LemMinX", timeoutMs: 180_000, intervalMs: 500 },
                );
                await session.key("Ctrl+End");
                // Key by key, as the user types: a paste asks for no inline completion.
                for (const char of "<extra>") await session.key(char);
                await session.waitForText((t) => t.includes("<extra></extra>"), { timeoutMs: 30_000 });
                await session.waitForIdle();
                if (frameToText(await session.captureFrame()).includes("</extra></extra>")) {
                    throw new Error("the auto-closed tag is drawn twice");
                }
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx", platform-specific vsix with a bundled `terraform-ls`. Full activation
        // (TreeItem, context.extension, createTelemetryLogger, authentication: without any of them the
        // server didn't start) up to diagnostics in the frame. Provider schemas are bundled: no terraform
        // CLI needed.
        id: "hashicorp.terraform",
        expectFiles: ["package.json", "dist/extension.js", "bin/terraform-ls"],
        timeoutMs: 420_000,
        run: async (ctx) => {
            // Extra resource attribute → "Unexpected attribute" from the server →
            // undercurl (StyleFlags.Undercurl === 8).
            const file = join(ctx.root, "main.tf");
            writeFileSync(file, 'resource "aws_instance" "web" {\n  bogus_attr = 1\n}\n');
            seedTerraformCloudSession(ctx.root);
            seedTerraformCloudOrganization(ctx.root, ctx.root);
            const app = await startHeadlessApp({ root: ctx.root, keepRoot: true, open: [ctx.root, file] });
            try {
                await waitUntil(
                    () => app.session.captureFrame(),
                    (frame) => frame.cells.some((cell) => (cell.style & 8) !== 0),
                    { describe: "undercurl squiggle from terraform-ls", timeoutMs: 180_000, intervalMs: 500 },
                );
                // Passive request (#1415): the HCP Terraform trees ask `getSession(…, { createIfNone: false })`.
                // The provider reads the seeded session from its own `context.secrets` without the network, the
                // extension may not use it yet: an access request in the Accounts entry of the status bar.
                await app.session.executeCommand("workbench.view.extension.terraform-cloud");
                const accounts = await waitUntil(
                    () => app.session.captureFrame(),
                    (frame) => accountsEntryWithOneRequest(frame) !== null,
                    { describe: "the Accounts entry with one request", timeoutMs: 60_000, intervalMs: 500 },
                );
                const entry = accountsEntryWithOneRequest(accounts);
                if (entry === null) throw new Error("the Accounts entry is not on screen");
                await app.session.click(entry.x, entry.y);
                await app.session.waitForText((t) =>
                    t.includes("Grant access to HashiCorp Cloud Platform Terraform for HashiCorp Terraform"),
                );
                await app.session.key("Enter");
                await app.session.waitForText(
                    // The modal wraps its message: the provider's label lands on the next line.
                    (t) =>
                        t.includes("The extension 'HashiCorp Terraform' wants to access the") &&
                        t.includes("HashiCorp Cloud Platform Terraform account 'demo'."),
                    { timeoutMs: 30_000 },
                );
                await app.session.key("Enter");
                await waitUntil(
                    () => app.session.captureFrame(),
                    (frame) => accountsEntryWithOneRequest(frame) === null,
                    { describe: "the Accounts entry gone after Allow", timeoutMs: 30_000, intervalMs: 500 },
                );
                // Sign-in (#1414): the access is granted now, so the login command gets the session without a
                // question. The command waits for the session.
                await app.session.executeCommand("terraform.cloud.login");
                await app.session.waitForText((t) => t.includes("Hello demo"), { timeoutMs: 30_000 });
                // The HCP panel then asks app.terraform.io with the seeded fake token, is refused and asks to sign
                // in again (`forceNewSession`): decline it, or the modal takes the keys of the steps below.
                await app.session.waitForText((t) => t.includes("Your token is invalid or has expired"), {
                    timeoutMs: 60_000,
                });
                await app.session.key("Escape");
                await app.session.waitForText((t) => !t.includes("Your token is invalid or has expired"));
                // Sign Out (#1416): Accounts: Manage Accounts → the account → Sign Out → confirm. The provider's
                // `removeSession` deletes the token from its secrets, and the panel offers to log in again.
                await app.session.executeCommand("workbench.action.manageAccounts");
                await app.session.waitForText(
                    (t) =>
                        t.includes("Select an account to manage") && t.includes("HashiCorp Cloud Platform Terraform"),
                );
                await app.session.key("Enter");
                await app.session.waitForText((t) => t.includes("Manage 'demo'") && t.includes("Sign Out"));
                await app.session.key("ArrowDown");
                await app.session.key("Enter");
                await app.session.waitForText(
                    (t) => t.includes("The account 'demo' has been used by:") && t.includes("HashiCorp Terraform"),
                );
                await app.session.key("Enter");
                const secrets = join(ctx.root, "user-data-dir", "user-data", "User", "secrets.json");
                await waitUntil(
                    () => readFileSync(secrets, "utf8"),
                    (text) => !text.includes("HashiCorpTerraformCloudSession"),
                    { describe: "the session gone from secrets.json", timeoutMs: 30_000, intervalMs: 500 },
                );
                await app.session.waitForText((t) => t.includes("Login to HCP Terraform"), { timeoutMs: 30_000 });
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx": rg from `env.appRoot` scans the workspace, the tags reach the TODOS tree.
        // 0.0.215's highlight timer throws (`ThemeColor` without `new`) — the extension host must survive it.
        id: "Gruntfuggly.todo-tree",
        expectFiles: ["package.json", "dist/extension.js", "resources/todo-tree-container.svg"],
        run: async (ctx) => {
            const file = join(ctx.root, "a.ts");
            writeFileSync(file, "// TODO: first\nconst a = 1;\n// FIXME: broken\n");
            const app = await startHeadlessApp({
                root: ctx.root,
                keepRoot: true,
                open: [ctx.root, file],
                // Nodes start collapsed; the setting expands them as the user would. Colored highlights give the
                // types an `overviewRulerColor`, which once drew false git change bars in the gutter (#1235).
                settings: {
                    "todo-tree.tree.expanded": true,
                    "todo-tree.highlights.defaultHighlight": { foreground: "#ffffff", background: "#ff0000" },
                },
            });
            try {
                await app.session.waitForText((t) => t.includes("// FIXME: broken"), { timeoutMs: 40_000 });
                await app.session.executeCommand("workbench.view.extension.todo-tree-container");
                const frame = await app.session.waitForText(
                    (t) => t.includes("TODO : first") && t.includes("FIXME : broken"),
                    { timeoutMs: 60_000 },
                );
                // The file is not in git: any change bar in the gutter would be a decoration type's.
                const bars = frameToText(frame)
                    .split("\n")
                    .filter((row) => /[┃┋]\s*\d/.test(row));
                if (bars.length > 0) throw new Error(`change bars in the gutter:\n${bars.join("\n")}`);
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx", a universal vsix without the binary: the extension downloads buf from GitHub itself
        // (the user's path with no buf on PATH). It activates only on `workspaceContains:**/*.proto`, so the folder
        // is opened, not a lone file, as in VS Code.
        id: "bufbuild.vscode-buf",
        expectFiles: ["package.json", "out/src/extension.js", "syntaxes/proto.json"],
        timeoutMs: 420_000,
        run: async (ctx) => {
            // A typo in the field type → buf's "cannot find `Usr`" → undercurl (StyleFlags.Undercurl === 8).
            const folder = join(ctx.root, "proto");
            mkdirSync(folder);
            const file = join(folder, "demo.proto");
            writeFileSync(file, 'syntax = "proto3";\npackage demo.v1;\n\nmessage User {\n  Usr broken = 1;\n}\n');
            // Without a token in the environment buf asks the built-in GitHub provider (#1417):
            // `getSession("github", [], { createIfNone: false })` before downloading its release.
            const app = await startHeadlessApp({
                root: ctx.root,
                keepRoot: true,
                open: [folder, file],
                env: { GITHUB_TOKEN: "", GH_TOKEN: "" },
            });
            try {
                await waitUntil(
                    () => app.session.captureFrame(),
                    (frame) => frame.cells.some((cell) => (cell.style & 8) !== 0),
                    { describe: "undercurl squiggle from buf", timeoutMs: 180_000, intervalMs: 500 },
                );
                // No session yet: the passive request waits in the Accounts entry of the status bar, without the
                // network to GitHub.
                const accounts = await waitUntil(
                    () => app.session.captureFrame(),
                    (frame) => accountsEntryWithOneRequest(frame) !== null,
                    { describe: "the Accounts entry with buf's request", timeoutMs: 60_000, intervalMs: 500 },
                );
                const entry = accountsEntryWithOneRequest(accounts);
                if (entry === null) throw new Error("the Accounts entry is not on screen");
                await app.session.click(entry.x, entry.y);
                await app.session.waitForText((t) => t.includes("Sign in with GitHub to use Buf (1)"));
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx": the stock Catppuccin theme (`contributes.themes`, inline tokenColors,
        // colors with alpha): `workbench.colorTheme` → the very first frame is themed (background =
        // `editor.background` from themes/mocha.json) and the theme is in the picker. The extension's
        // runtime part is unused.
        id: "Catppuccin.catppuccin-vsc",
        expectFiles: ["package.json", "themes/mocha.json", "themes/latte.json"],
        run: async (ctx) => {
            const file = join(ctx.root, "themed.ts");
            writeFileSync(file, "const answer = 42;\n// mocha\n");
            const app = await startHeadlessApp({
                root: ctx.root,
                keepRoot: true,
                open: [file],
                settings: { "workbench.colorTheme": "Catppuccin Mocha" },
                // The headless DSL can't encode a real Ctrl+K Ctrl+T, so the picker is bound to F8.
                keybindings: [{ key: "f8", command: "workbench.action.selectTheme" }],
            });
            try {
                const frame = await app.session.waitForText((t) => t.includes("const answer"), { timeoutMs: 40_000 });
                const editor = findNode((await app.session.getDocument()).root, (n) => n.type === "EditorElement");
                if (editor === null) throw new Error("EditorElement not found in the tree");
                // Second line, near the right edge: the first is under the cursor and occurrence highlight.
                const cell = frame.cells[(editor.box.y + 1) * frame.cols + editor.box.x + editor.box.width - 2];
                if (cell.bg !== 0x1e1e2e) {
                    throw new Error(
                        `editor background #${cell.bg.toString(16)} is not Catppuccin Mocha editor.background (#1e1e2e)`,
                    );
                }
                await app.session.sendKey("F8");
                await app.session.waitForText((t) => t.includes("Select Color Theme"), { timeoutMs: 20_000 });
                await app.session.sendText("Catppuccin");
                await app.session.waitForText((t) => t.includes("Catppuccin Mocha") && t.includes("Catppuccin Latte"), {
                    timeoutMs: 20_000,
                });
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx": the stock ESLint. It does NOT bundle the eslint library, so we supply it
        // as a symlink from the fixture's npm cache. We wait for eslintServer diagnostics, not undercurl:
        // the builtin TS client lints .js too, and the check would be falsely green (e2e/helpers/eslintReady.ts).
        id: "dbaeumer.vscode-eslint",
        expectFiles: ["package.json", "client/out/extension.js", "server/out/eslintServer.js"],
        timeoutMs: 420_000,
        run: async (ctx) => {
            writeFileSync(join(ctx.root, "eslint.config.mjs"), ESLINT_FLAT_CONFIG);
            const file = join(ctx.root, "lint.js");
            writeFileSync(file, LINT_JS);
            linkEslintLibrary(ctx.root, ensureEslintLibrary());
            const app = await startHeadlessApp({ root: ctx.root, keepRoot: true, open: [file] });
            try {
                await waitForEslintDiagnostics({
                    key: (name) => app.session.sendKey(name),
                    text: (value) => app.session.sendText(value),
                    waitForText: (predicate, opts) => app.session.waitForText(predicate, opts),
                });
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx": the stock redhat.java. The undercurl under `int broken = message;` appears
        // only if jdt.ls started, imported and built the project; it also checks the curated lombokSupport
        // (the manifest's `true` would yield "Internal compiler error").
        // `expectFiles` lists only paths shared by the platform-specific and universal artifacts: which one
        // resolution returns depends on the client version.
        id: "redhat.java",
        expectFiles: ["package.json", "dist/extension.js", "server/config_linux/config.ini"],
        timeoutMs: 600_000,
        run: async (ctx) => {
            // The project lives in a SUBDIRECTORY: the root holds `user-data-dir/` with the extension's
            // eclipse state, and jdt.ls silently falls back to "non-project file, only syntax errors".
            const projectRoot = join(ctx.root, "javaproj");
            const file = join(projectRoot, APP_JAVA_PATH);
            mkdirSync(dirname(file), { recursive: true });
            writeFileSync(join(projectRoot, "pom.xml"), POM_XML);
            writeFileSync(file, APP_JAVA);
            const app = await startHeadlessApp({
                root: ctx.root,
                keepRoot: true,
                // Folder FIRST: redhat.java only has `workspaceContains:` activation events.
                open: [projectRoot, file],
                // Otherwise the telemetry toast covers the right part of the editor
                // (exactly the lines where the squiggle is drawn) and the check races.
                settings: { "redhat.telemetry.enabled": false },
            });
            try {
                await waitUntil(
                    () => app.session.captureFrame(),
                    (frame) => frame.cells.some((cell) => (cell.style & 8) !== 0),
                    { describe: "undercurl squiggle from jdt.ls", timeoutMs: 420_000, intervalMs: 1000 },
                );
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx": the stock golang.go. The undercurl appears only if its languageclient
        // started gopls (diode has no Go client of its own). gopls isn't in the vsix, so GOBIN gets the
        // one built by the fixture (in CI, .github/actions/go-tools); auto-install is covered by
        // goLsp.test.ts. Without a Go toolchain the extension doesn't activate in VS Code either, so the
        // case is skipped.
        id: "golang.go",
        expectFiles: ["package.json", "dist/goMain.js"],
        requires: goToolchainMissing,
        // The first local run builds gopls inside the case (`ensureGopls`).
        timeoutMs: 600_000,
        run: async (ctx) => {
            const gobin = dirname(ensureGopls());
            // The module lives in a subdirectory: the session root holds user-data-dir.
            const projectRoot = join(ctx.root, "goproj");
            cpSync(GO_SAMPLE_DIR, projectRoot, { recursive: true });
            const app = await startHeadlessApp({
                root: ctx.root,
                keepRoot: true,
                open: [projectRoot, join(projectRoot, "main.go")],
                env: { ...GO_SESSION_ENV, GOBIN: gobin },
            });
            try {
                await waitUntil(
                    () => app.session.captureFrame(),
                    (frame) => frame.cells.some((cell) => (cell.style & 8) !== 0),
                    { describe: "undercurl squiggle from gopls", timeoutMs: 300_000, intervalMs: 500 },
                );
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx": prettier, the ONLY ESM extension in the marketplace. Covers markdown
        // formatting (none of our LSPs does) and loading an ESM entry point under SEA, where a direct
        // `import()` from the embedded main doesn't work. The Ctrl+K Ctrl+E chord is sent via the
        // inspector, like the neighboring checks.
        id: "esbenp.prettier-vscode",
        expectFiles: ["package.json", "dist/extension.js", "node_modules/prettier/package.json"],
        timeoutMs: 300_000,
        run: async (ctx) => {
            const file = join(ctx.root, "notes.md");
            writeFileSync(file, "#   Hello\n\n*  item one\n");
            const app = await startHeadlessApp({ root: ctx.root, keepRoot: true, open: [file] });
            try {
                // The status bar item appears at the end of activate(): the formatting
                // providers are registered by then.
                await app.session.waitForText((text) => text.includes("Prettier"), { timeoutMs: 120_000 });
                await app.session.key("Ctrl+K");
                await app.session.key("Ctrl+E");
                // This text wasn't in the file: it can only come from edits by
                // the real prettier.
                await app.session.waitForText((text) => text.includes("# Hello") && text.includes("- item one"), {
                    timeoutMs: 60_000,
                });
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx": the stock Auto Close Tag answers each typed `>` from
        // `onDidChangeTextDocument` with `editor.edit` and `editor.selection =`. It reads `event.reason` to
        // leave undo alone: without it, restoring a deleted `>` closes the tag a second time.
        id: "formulahendry.auto-close-tag",
        expectFiles: ["package.json", "out/src/extension.js"],
        run: async (ctx) => {
            const file = join(ctx.root, "page.xml");
            writeFileSync(file, "");
            const app = await startHeadlessApp({ root: ctx.root, keepRoot: true, open: [file] });
            try {
                // Awaits activation, and in an empty document there is nothing to close.
                await app.session.executeCommand("auto-close-tag.closeTag");
                // `sendText` is a paste; the extension answers only a `>` typed on its own.
                await app.session.sendText("<p");
                await app.session.key(">");
                await app.session.waitForText((text) => text.includes("<p></p>"), { timeoutMs: 40_000 });
                // The caret stayed between the tags.
                await app.session.sendText("abc");
                await app.session.waitForText((text) => text.includes("<p>abc</p>"), { timeoutMs: 20_000 });
                await app.session.key("Home");
                await app.session.key("ArrowRight");
                await app.session.key("ArrowRight");
                await app.session.key("Delete");
                await app.session.waitForText((text) => text.includes("<pabc</p>"), { timeoutMs: 20_000 });
                await app.session.key("Ctrl+Z");
                await app.session.waitForText((text) => text.includes("<p"), { timeoutMs: 20_000 });
                await app.session.key("End");
                // A round trip through the extension host: a wrong answer to the undo was sent before its
                // reply. At the end of a closed tag the command itself inserts nothing.
                await app.session.executeCommand("auto-close-tag.closeTag");
                await app.session.waitForText((text) => text.includes("<p>abc</p>"), { timeoutMs: 20_000 });
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx": the stock markdownlint answers with diagnostics and code actions. Without
        // a config file `markdownlint.openConfigFile` writes the default config into an untitled document
        // addressed by uri; a client that ignores the uri puts it into the active editor instead.
        id: "DavidAnson.vscode-markdownlint",
        expectFiles: ["package.json", "bundle.js"],
        run: async (ctx) => {
            // The command walks `workspaceFolders`, and the session root holds user-data-dir.
            const projectRoot = join(ctx.root, "project");
            mkdirSync(projectRoot);
            const file = join(projectRoot, "page.md");
            writeFileSync(file, "# Title\n\n#bad heading\n");
            const app = await startHeadlessApp({ root: ctx.root, keepRoot: true, open: [projectRoot, file] });
            try {
                await app.session.executeCommand("workbench.actions.view.problems");
                await app.session.waitForText((text) => text.includes("MD018"), { timeoutMs: 40_000 });
                await app.session.executeCommand("workbench.action.focusActiveEditorGroup");
                await app.session.key("Ctrl+Home");
                await app.session.key("ArrowDown");
                await app.session.key("ArrowDown");
                await app.session.key("Ctrl+.");
                await app.session.waitForText((text) => text.includes("Fix this violation of MD018"), {
                    timeoutMs: 20_000,
                });
                await app.session.key("Enter");
                await app.session.waitForText((text) => text.includes("# bad heading") && !text.includes("MD018"), {
                    timeoutMs: 20_000,
                });
                await app.session.executeCommand("markdownlint.openConfigFile");
                await app.session.waitForText((text) => text.includes(".markdownlint.json") && text.includes("MD013"), {
                    timeoutMs: 20_000,
                });
                await app.session.executeCommand("workbench.action.previousEditor");
                await app.session.waitForText((text) => text.includes("# Title") && !text.includes("MD013"), {
                    timeoutMs: 20_000,
                });
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx": the stock Markdown All in One binds enter, tab and ctrl+b in Markdown and falls back
        // to the core `type` and `tab`. The code lens is read from the frame, `a.txt` holds the keys outside Markdown.
        id: "yzhang.markdown-all-in-one",
        expectFiles: ["package.json", "dist/node/main.js"],
        run: async (ctx) => {
            const projectRoot = join(ctx.root, "project");
            mkdirSync(projectRoot);
            const file = join(projectRoot, "doc.md");
            writeFileSync(file, "# Title\n\nplain\n\n- item\n\nword\n\n| a | bbbb |\n|---|---|\n| ccccc | d |\n");
            const other = join(projectRoot, "a.txt");
            writeFileSync(other, "hello\n");
            const app = await startHeadlessApp({ root: ctx.root, keepRoot: true, open: [projectRoot, other, file] });
            const { session } = app;
            const frameHas = (needle: string) =>
                session.waitForText((text) => text.includes(needle), { timeoutMs: 20_000 });
            const goToLine = async (line: number): Promise<void> => {
                await session.key("Ctrl+Home");
                for (let i = 1; i < line; i++) await session.key("ArrowDown");
                await session.key("End");
            };
            try {
                await session.waitForText((text) => text.includes("# Title"), { timeoutMs: 40_000 });
                // Waits for the activation; without a table of contents the command changes nothing.
                await session.executeCommand("markdown.extension.toc.update");

                await goToLine(3);
                await session.key("Enter");
                await frameHas("Ln 4, Col 1");
                await session.executeCommand("undo");

                await goToLine(5);
                await session.key("Enter");
                await frameHas("Ln 6, Col 3");
                await session.key("Enter");
                await frameHas("Ln 6, Col 1");
                await session.executeCommand("undo");
                await session.executeCommand("undo");

                // The `when` of the Tab binding reads a context the extension sets after the caret moves.
                await goToLine(5);
                await waitUntil(
                    () => session.getContextKey("markdown.extension.editor.cursor.inList"),
                    (inList) => inList === true,
                    { timeoutMs: 20_000 },
                );
                // Past the marker the extension falls back to the core `tab`.
                await session.key("Tab");
                await frameHas("Ln 5, Col 9");
                await session.executeCommand("undo");
                // On the marker it changes the level of the list item.
                await session.key("Home");
                await session.key("Tab");
                await frameHas("    - item");
                await session.key("Shift+Tab");
                await session.waitForText((text) => !text.includes("    - item"), { timeoutMs: 20_000 });

                await goToLine(7);
                await session.key("Ctrl+b");
                await frameHas("**word**");
                await session.executeCommand("undo");

                await session.key("Ctrl+Home");
                await session.executeCommand("markdown.extension.toc.create");
                await frameHas("[Title](#title)");
                await frameHas("Table of Contents (up to date)");
                await session.key("Ctrl+End");
                await session.key("Enter");
                await session.text("## Later");
                await frameHas("Table of Contents (out of date)");
                await session.executeCommand("markdown.extension.toc.update");
                await frameHas("[Later](#later)");
                await frameHas("Table of Contents (up to date)");

                await session.executeCommand("editor.action.formatDocument");
                await frameHas("| ccccc | d    |");

                await session.executeCommand("workbench.action.files.save");
                await session.executeCommand("markdown.extension.printToHtml");
                await waitUntil(
                    () => existsSync(join(projectRoot, "doc.html")),
                    (written) => written,
                    { timeoutMs: 20_000 },
                );

                await session.executeCommand("workbench.action.previousEditor");
                await frameHas("Plain Text");
                await session.key("End");
                await session.key("Enter");
                await frameHas("Ln 2, Col 1");
                await frameHas("PROJECT");
                await session.key("Ctrl+b");
                await session.waitForText((text) => !text.includes("PROJECT"), { timeoutMs: 20_000 });
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx": the stock npm Intellisense reads the manifest next to the file. The builtin
        // TS client offers package.json dependencies too, so `left-pad` alone stays green without the
        // extension: TS strips the `@types/` prefix, and only this extension offers the full name.
        id: "christian-kohler.npm-intellisense",
        expectFiles: ["package.json", "out/src/extension.js"],
        run: async (ctx) => {
            // The extension registers nothing without `workspace.rootPath`, and the root holds user-data-dir.
            const projectRoot = join(ctx.root, "project");
            mkdirSync(projectRoot);
            writeFileSync(
                join(projectRoot, "package.json"),
                JSON.stringify({
                    name: "sample",
                    dependencies: { "left-pad": "1.3.0", "@types/only-npm-intellisense": "1.0.0" },
                    devDependencies: { "dev-only-mod": "1.0.0" },
                }),
            );
            const file = join(projectRoot, "a.js");
            writeFileSync(file, "");
            const app = await startHeadlessApp({
                root: ctx.root,
                keepRoot: true,
                open: [projectRoot, file],
                settings: { "npm-intellisense.scanDevDependencies": true },
            });
            try {
                // `executeCommand` rejects an id that is not registered yet, and the typing below needs the provider.
                await app.session.waitForReady();
                await app.session.executeCommand("npm-intellisense.import");
                await app.session.waitForText((text) => text.includes("npm module") && text.includes("dev-only-mod"), {
                    timeoutMs: 40_000,
                });
                await app.session.key("Escape");
                await app.session.waitForText((text) => !text.includes("npm module") && !text.includes("import {}"), {
                    timeoutMs: 20_000,
                });
                // A paste opens no completion popup, the typed quote does.
                await app.session.sendText("const x = require(");
                await app.session.key('"');
                await app.session.waitForText(
                    (text) => text.includes("left-pad") && text.includes("@types/only-npm-intellisense"),
                    { timeoutMs: 60_000 },
                );
                // Typed, not pasted: `@` is a tsserver trigger character, and its retrigger keeps npm-intellisense's items.
                for (const char of "@types") await app.session.key(char);
                await app.session.waitForText(
                    (text) => !text.includes("left-pad") && text.includes("@types/only-npm-intellisense"),
                    { timeoutMs: 20_000 },
                );
                await app.session.key("Enter");
                // The pasted `(` has no auto-closed pair; the quote does.
                await app.session.waitForText((text) => text.includes('require("@types/only-npm-intellisense"'), {
                    timeoutMs: 20_000,
                });
                await app.session.key("Ctrl+Home");
                await app.session.executeCommand("npm-intellisense.import");
                await app.session.waitForText((text) => text.includes("npm module") && text.includes("dev-only-mod"), {
                    timeoutMs: 20_000,
                });
                await app.session.key("Enter");
                await app.session.waitForText((text) => text.includes("import {} from 'left-pad';"), {
                    timeoutMs: 20_000,
                });
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx": the stock Path Intellisense registers one provider for `javascript` and the same one
        // for `*`. Like upstream `provideSuggestionItems`, the `*` group is asked only when the language group has
        // nothing, so each file is offered once; `js/ts.suggest.paths: false` (the extension's readme) drops the
        // built-in TypeScript's own path items. A mapping is the extension's alone: TypeScript doesn't know it.
        id: "christian-kohler.path-intellisense",
        expectFiles: ["package.json", "out/extension.js"],
        run: async (ctx) => {
            const projectRoot = join(ctx.root, "project");
            mkdirSync(join(projectRoot, "src", "lib"), { recursive: true });
            mkdirSync(join(projectRoot, "shared", "theme"), { recursive: true });
            writeFileSync(join(projectRoot, "src", "util.js"), "export const a = 1;\n");
            writeFileSync(join(projectRoot, "src", "lib", "helper.js"), "export const h = 1;\n");
            writeFileSync(join(projectRoot, "shared", "colors.js"), "export const red = 1;\n");
            const file = join(projectRoot, "src", "main.js");
            writeFileSync(file, "");
            const app = await startHeadlessApp({
                root: ctx.root,
                keepRoot: true,
                open: [projectRoot, file],
                settings: {
                    "js/ts.suggest.paths": false,
                    "path-intellisense.mappings": { "@shared": "${workspaceFolder}/shared" },
                },
            });
            const popupAfter = async (describe: string, done: (popup: string) => boolean): Promise<void> => {
                await waitUntil(
                    async () => {
                        const widget = await app.session.node("#suggestWidget");
                        return widget === null ? "" : textInBox(await app.session.captureFrame(), widget.box);
                    },
                    done,
                    { describe, timeoutMs: 40_000, intervalMs: 500 },
                );
            };
            try {
                await app.session.waitForReady();
                // A paste opens no popup; the typed quote and slash are the extension's trigger characters.
                await app.session.sendText("import x from ");
                for (const char of '"./') await app.session.key(char);
                await popupAfter(
                    "the folders and files next to main.js, each once",
                    (popup) =>
                        popup.includes("util.js") && popup.match(/\blib\b/gu)?.length === 1 && !popup.includes("lib/"),
                );
                // Folders sort first: Enter takes `lib`, and the slash goes on into it.
                await app.session.key("Enter");
                // Accept waits up to 300 ms for the item's resolve: a key typed sooner lands before the insertion.
                await app.session.waitForText((text) => text.includes('import x from "./lib"'), { timeoutMs: 20_000 });
                await app.session.key("/");
                await popupAfter("helper.js inside lib", (popup) => popup.includes("helper.js"));
                await app.session.key("Enter");
                await app.session.waitForText((text) => text.includes('import x from "./lib/helper"'), {
                    timeoutMs: 20_000,
                });

                await app.session.key("End");
                await app.session.key("Enter");
                await app.session.sendText("import y from ");
                await app.session.key('"');
                await app.session.sendText("@shared");
                await app.session.key("/");
                await popupAfter(
                    "the mapped folder",
                    (popup) => popup.includes("theme") && popup.includes("colors.js"),
                );
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx": the stock Trailing Spaces edits through `registerTextEditorCommand` and a
        // will-save `waitUntil`. Blanks don't show in a frame, so the status bar column at the line end
        // stands for them: 9 with the spaces, 6 without. The highlight is the cells' background: its default
        // `rgba(255,0,0,0.3)` over the editor background, off the caret line (`highlightCurrentLine`).
        id: "shardulm94.trailing-spaces",
        expectFiles: ["package.json", "dist/extension.js"],
        run: async (ctx) => {
            const source = "alpha   \nbeta  \n";
            const trimmed = "alpha\nbeta\n";
            const waitForContent = (file: string, content: string) =>
                waitUntil(
                    () => readFileSync(file, "utf8"),
                    (text) => text === content,
                    { describe: `${file} holding ${JSON.stringify(content)}`, timeoutMs: 20_000, intervalMs: 100 },
                );

            const byCommand = join(ctx.root, "command.txt");
            writeFileSync(byCommand, source);
            const commandApp = await startHeadlessApp({ root: ctx.root, keepRoot: true, open: [byCommand] });
            try {
                await commandApp.session.executeCommand("trailing-spaces.highlightTrailingSpaces");
                await commandApp.session.key("Ctrl+Home");
                await commandApp.session.key("End");
                await commandApp.session.waitForText((text) => text.includes("Ln 1, Col 9"), { timeoutMs: 20_000 });
                const trailingBgs = async () => {
                    const frame = await commandApp.session.captureFrame();
                    const beta = findTextCell(frame, "beta");
                    if (beta === null) throw new Error("beta is not on screen");
                    const at = (dx: number) => frame.cells[beta.y * frame.cols + beta.x + dx].bg;
                    return { spaces: [at(4), at(5)], editorBg: at(12) };
                };
                const highlighted = compositeOver(packRgba(255, 0, 0, 77), packRgb(0x1f, 0x1f, 0x1f));
                await waitUntil(
                    trailingBgs,
                    ({ spaces, editorBg }) =>
                        editorBg === packRgb(0x1f, 0x1f, 0x1f) && spaces.every((bg) => bg === highlighted),
                    { describe: "the trailing spaces of beta highlighted", timeoutMs: 20_000, intervalMs: 100 },
                );
                await commandApp.session.executeCommand("trailing-spaces.deleteTrailingSpaces");
                await commandApp.session.waitForText((text) => text.includes("Ln 1, Col 6"), { timeoutMs: 20_000 });
                await waitUntil(trailingBgs, ({ spaces, editorBg }) => spaces.every((bg) => bg === editorBg), {
                    describe: "no highlight after Delete",
                    timeoutMs: 20_000,
                    intervalMs: 100,
                });
                await commandApp.session.key("Ctrl+S");
                await waitForContent(byCommand, trimmed);
            } finally {
                await commandApp.dispose();
            }

            const onSave = join(ctx.root, "save.txt");
            writeFileSync(onSave, source);
            const saveApp = await startHeadlessApp({
                root: ctx.root,
                keepRoot: true,
                open: [onSave],
                settings: { "trailing-spaces.trimOnSave": true },
            });
            try {
                await saveApp.session.executeCommand("trailing-spaces.highlightTrailingSpaces");
                await saveApp.session.key("Ctrl+Home");
                await saveApp.session.key("End");
                await saveApp.session.waitForText((text) => text.includes("Ln 1, Col 9"), { timeoutMs: 20_000 });
                await saveApp.session.key("Ctrl+S");
                await waitForContent(onSave, trimmed);
                await saveApp.session.waitForText((text) => text.includes("Ln 1, Col 6"), { timeoutMs: 20_000 });
                // Undo brings the spaces and the caret back, and the next save trims them again.
                await saveApp.session.key("Ctrl+Z");
                await saveApp.session.waitForText((text) => text.includes("Ln 1, Col 9"), { timeoutMs: 20_000 });
                await saveApp.session.key("Ctrl+S");
                await saveApp.session.waitForText((text) => text.includes("Ln 1, Col 6"), { timeoutMs: 20_000 });
                await waitForContent(onSave, trimmed);
            } finally {
                await saveApp.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx", universal: Enter goes through `pythonIndent.newlineAndIndent`. The text is typed key
        // by key, as bracket auto-close is what sends `foo(` down the `insertSnippet` path of the extension.
        id: "KevinRose.vsc-python-indent",
        expectFiles: ["package.json", "out/extension.js", "out/parse-wasm/pythonindent_bg.wasm"],
        run: async (ctx) => {
            const file = join(ctx.root, "indent.py");
            writeFileSync(file, "\n");
            const app = await startHeadlessApp({
                root: ctx.root,
                keepRoot: true,
                open: [file],
                // The snippet of a hanging indent gets a tab stop after the bracket (#1032).
                settings: { "pythonIndent.useTabOnHangingIndent": true },
            });
            const waitForFile = (expected: string): Promise<void> =>
                waitUntil(
                    () => readFileSync(file, "utf8"),
                    (text) => text === expected,
                    {
                        describe: `indent.py holding ${JSON.stringify(expected)}`,
                        timeoutMs: 20_000,
                        intervalMs: 100,
                        diagnose: () => `on disk: ${JSON.stringify(readFileSync(file, "utf8"))}`,
                    },
                ).then(() => undefined);
            // Key by key: `sendText` is a paste, and a paste does not auto-close the bracket.
            const typeKeys = async (text: string): Promise<void> => {
                for (const char of text) await app.session.sendKey(char === " " ? "Space" : char);
            };
            // The command runs in the extension host: the next key must not overtake its edit.
            const waitForCaret = (position: string): Promise<unknown> =>
                app.session.waitForText((text) => text.includes(position), { timeoutMs: 20_000 });
            try {
                await app.session.waitForReady();
                await typeKeys("def f(x):");
                await app.session.key("Enter");
                await typeKeys("y");
                // The second row of the frame, with the indent guide in the first column of the indent; the group
                // frame's right line closes the row.
                await app.session.waitForText(
                    (text) => /\b2\s+\S\s{3}y\s*│?$/m.test(text) && text.includes("Ln 2, Col 6"),
                    {
                        timeoutMs: 20_000,
                    },
                );
                await app.session.key("Ctrl+S");
                await waitForFile("def f(x):\n    y\n");

                await app.session.key("Enter");
                await waitForCaret("Ln 3, Col 5");
                await typeKeys("foo(");
                await waitForCaret("Ln 3, Col 9");
                await app.session.key("Enter");
                await waitForCaret("Ln 4, Col 9");
                await typeKeys("z");
                await waitForCaret("Ln 4, Col 10");
                // The snippet session: Tab leaves the hanging indent for the closing bracket, the snippet's end.
                await app.session.key("Tab");
                await waitForCaret("Ln 5, Col 5");
                await app.session.key("Ctrl+S");
                await waitForFile("def f(x):\n    y\n    foo(\n        z\n    )\n");
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx": the stock Maven for Java. The MAVEN section lists the module from pom.xml, a goal
        // runs in the terminal, and the goals that throw without a tree node stay out of the palette (`when: never`).
        id: "vscjava.vscode-maven",
        expectFiles: ["package.json", "dist/extension.js"],
        requires: mavenMissing,
        timeoutMs: 300_000,
        run: async (ctx) => {
            const project = join(ctx.root, "maven-project");
            const pom = writeMavenProject(project);
            const app = await startHeadlessApp({ root: ctx.root, keepRoot: true, open: [project, pom] });
            try {
                await app.session.waitForText((t) => t.includes("MAVEN"), { timeoutMs: 60_000 });
                // Not earlier: the section's collapsed state is restored during startup and would undo the expand.
                await app.session.waitForReady();
                await app.session.executeCommand("mavenProjects.focus");
                await app.session.waitForText((t) => t.includes("a:b"), { timeoutMs: 60_000 });

                await app.session.key("F1");
                await app.session.waitForNode("#quickInput");
                await app.session.sendText("Maven: ");
                await app.session.waitForText(
                    (t) => t.includes("Maven: New Project...") && !t.includes("Maven: clean"),
                    {
                        timeoutMs: 20_000,
                    },
                );
                await app.session.key("Escape");

                // `maven.goal.custom` with a pom path and a goal: what the Custom... input box ends up calling.
                await app.session.executeCommand("maven.goal.custom", pom, "validate");
                await app.session.waitForText((t) => t.includes("BUILD SUCCESS"), { timeoutMs: 180_000 });
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx", universal: the stock Gradle for Java. Its Gradle server (a jar on the machine's JDK)
        // configures the fixture through the real wrapper: the Gradle Projects view lists the root project with its
        // Tasks, and a task the extension provides runs in its own terminal.
        id: GRADLE_ID,
        expectFiles: ["package.json", "dist/index.js", "lib/gradle-server.jar", "lib/gradle-language-server.jar"],
        requires: gradleJdkMissing,
        // A cold CI runner downloads the Gradle distribution and starts the daemon.
        timeoutMs: 420_000,
        run: async (ctx) => {
            const project = join(ctx.root, "gradle-project");
            const buildFile = writeGradleProject(project);
            const app = await startHeadlessApp({ root: ctx.root, keepRoot: true, open: [project, buildFile] });
            const { session } = app;
            try {
                await session.waitForReady();
                await session.executeCommand("workbench.view.extension.gradleContainerView");
                await session.waitForText((t) => t.includes(GRADLE_PROJECT_NAME) && t.includes("Tasks"), {
                    timeoutMs: 300_000,
                });
                await session.executeCommand("workbench.action.tasks.runTask", "gradle: hello");
                await session.waitForText((t) => t.includes(GRADLE_HELLO_OUTPUT) && t.includes("BUILD SUCCESSFUL"), {
                    timeoutMs: 60_000,
                });
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx", universal, no tool: the stock Bookmarks. Toggle draws its SVG gutter icon on two lines,
        // Jump to Previous walks back to the first, and a row of the Bookmarks tree jumps to its line in the same tab
        // (the extension's `/ws//sum.js` is the open document, upstream `asCanonicalUri`).
        id: BOOKMARKS_ID,
        expectFiles: ["package.json", "dist/extension-node.js"],
        timeoutMs: 120_000,
        run: async (ctx) => {
            const file = writeBookmarksProject(join(ctx.root, "bookmarks-project"));
            const app = await startHeadlessApp({
                root: ctx.root,
                keepRoot: true,
                open: [dirname(file), file],
                settings: { "bookmarks.sideBar.expanded": true },
            });
            const { session } = app;
            try {
                await session.waitForText((t) => t.includes(BOOKMARKS_FIRST_LINE), { timeoutMs: 40_000 });
                await session.executeCommand("bookmarks.toggle");
                // The file ends with a newline: the last line is one above the bottom.
                await session.executeCommand("cursorBottom");
                await session.executeCommand("cursorUp");
                await session.executeCommand("bookmarks.toggle");
                await waitForBookmarkIcons(session, [BOOKMARKS_FIRST_LINE, BOOKMARKS_LAST_LINE]);
                await session.executeCommand("bookmarks.jumpToPrevious");
                await session.waitForText((t) => t.includes("Ln 1, Col 1"), { timeoutMs: 10_000 });

                await session.executeCommand("workbench.view.extension.bookmarks");
                await clickBookmarksTreeRow(session, BOOKMARKS_LAST_LINE, BOOKMARKS_LAST_LINE_NUMBER);
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx", universal: the stock CMake Tools on the machine's cmake and g++. On open it asks for a
        // kit in a quick pick, the picked kit configures the fixture: the Project Outline lists its target, and F7
        // builds it with the output in the panel.
        id: CMAKE_TOOLS_ID,
        expectFiles: ["package.json", "dist/main.js"],
        requires: cmakeToolsMissing,
        timeoutMs: 300_000,
        run: async (ctx) => {
            const project = join(ctx.root, "cmake-project");
            const listFile = writeCMakeProject(project);
            const app = await startHeadlessApp({ root: ctx.root, keepRoot: true, open: [project, listFile] });
            const { session } = app;
            try {
                await session.waitForText((t) => t.includes("Select a Kit for") && t.includes("[Scan for kits]"), {
                    timeoutMs: 120_000,
                });
                await session.text("GCC");
                await session.waitForText((t) => t.includes("Using compilers:"), { timeoutMs: 20_000 });
                await session.key("Enter");
                await session.executeCommand("workbench.view.extension.cmake-view");
                await session.waitForText((t) => t.includes("hello (Executable)"), { timeoutMs: 120_000 });
                await session.key("F7");
                await session.waitForText((t) => t.includes("Build finished with exit code 0"), { timeoutMs: 120_000 });
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx": the stock Code Spell Checker, the CSpell server and dictionaries are inside the
        // vsix. The undercurl on a misspelled word, the Spelling Issues tree of its panel (opened while the panel is
        // hidden) listing it, and Disable Spell Checking For Workspace clearing both.
        id: CSPELL_ID,
        expectFiles: ["package.json", "packages/client/dist/extension.cjs", "packages/_server/dist/main.cjs"],
        timeoutMs: 180_000,
        run: async (ctx) => {
            const projectRoot = join(ctx.root, "project");
            const { markdown } = writeCSpellProject(projectRoot);
            const app = await startHeadlessApp({ root: ctx.root, keepRoot: true, open: [projectRoot, markdown] });
            const { session } = app;
            const hasUndercurl = (frame: { cells: readonly { style: number }[] }): boolean =>
                frame.cells.some((cell) => (cell.style & StyleFlags.Undercurl) !== 0);
            try {
                await waitUntil(() => session.captureFrame(), hasUndercurl, {
                    describe: "undercurl squiggle from CSpell",
                    timeoutMs: 120_000,
                    intervalMs: 500,
                });
                await session.executeCommand("cSpell.openIssuesPanel");
                await session.waitForText((t) => t.includes(CSPELL_MD_ISSUE), { timeoutMs: 30_000 });

                // A closed panel stays closed while the cursor walks onto the misspelled word: the extension reveals
                // the word in Words with Issues only while that tree is visible.
                await session.executeCommand("workbench.action.closePanel");
                await session.waitForText((t) => !t.includes("WORDS WITH ISSUES"), { timeoutMs: 10_000 });
                await session.executeCommand("cursorDown");
                await session.executeCommand("cursorDown");
                for (let i = 0; i < 12; i++) await session.executeCommand("cursorRight");
                for (let i = 0; i < 10; i++) {
                    await new Promise((r) => setTimeout(r, 300));
                    if (frameToText(await session.captureFrame()).includes("WORDS WITH ISSUES")) {
                        throw new Error("moving the cursor opened the closed Spell Checker panel again");
                    }
                }
                await session.executeCommand("cSpell.openIssuesPanel");
                await session.waitForText((t) => t.includes(CSPELL_MD_ISSUE), { timeoutMs: 30_000 });

                await session.executeCommand("cSpell.disableForWorkspace");
                await session.waitForText((t) => t.includes("No issues found."), { timeoutMs: 30_000 });
                await waitUntil(
                    () => session.captureFrame(),
                    (frame) => !hasUndercurl(frame),
                    {
                        describe: "no undercurl with spell checking disabled",
                        timeoutMs: 30_000,
                        intervalMs: 500,
                    },
                );
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx": the stock Oxc. It bundles neither tool, `oxlint` and `oxfmt` come from the project's
        // `node_modules`. The default `no-debugger` in Problems with its `help:` line, Fix all (file), Format Document
        // through oxfmt, and Toggle whether oxlint is enabled clearing the diagnostics.
        id: OXC_ID,
        expectFiles: ["package.json", "out/main.js"],
        requires: npmMissing,
        timeoutMs: 300_000,
        run: async (ctx) => {
            const projectRoot = join(ctx.root, "project");
            const file = writeOxcProject(projectRoot);
            const app = await startHeadlessApp({
                root: ctx.root,
                keepRoot: true,
                open: [projectRoot, file],
                settings: OXC_SETTINGS,
            });
            const { session } = app;
            try {
                await waitUntil(
                    () => session.captureFrame(),
                    (frame) => frame.cells.some((cell) => (cell.style & StyleFlags.Undercurl) !== 0),
                    { describe: "undercurl squiggle from oxlint", timeoutMs: 120_000, intervalMs: 500 },
                );
                await session.executeCommand("workbench.actions.view.problems");
                await session.waitForText(
                    (t) =>
                        t.includes("statement is not allowed  help: Remove the debugger") && t.includes("no-debugger"),
                    { timeoutMs: 30_000 },
                );

                await session.executeCommand("oxc.applyAllFixesFile");
                await session.waitForText((t) => t.includes('const greeting = "hi";'), { timeoutMs: 30_000 });
                await session.executeCommand("editor.action.formatDocument");
                await session.waitForText((t) => t.includes("return greeting;"), { timeoutMs: 30_000 });
                await session.key("Ctrl+s");
                await waitUntil(
                    () => Promise.resolve(readFileSync(file, "utf8")),
                    (text) => text === OXC_FIXED_AND_FORMATTED,
                    { describe: "app.js saved fixed and formatted", timeoutMs: 30_000 },
                );

                await session.executeCommand("oxc.toggleEnable");
                await session.waitForText((t) => t.includes("No problems have been detected"), { timeoutMs: 30_000 });
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx": the stock Biome. It has no binary of its own, the server comes from the project's
        // `@biomejs/biome`. The indent of 8 in biome.json tells its formatting from anything else that formats.
        id: "biomejs.biome",
        expectFiles: ["package.json", "out/main.js"],
        requires: npmMissing,
        timeoutMs: 300_000,
        run: async (ctx) => {
            const projectRoot = join(ctx.root, "project");
            const file = writeBiomeProject(projectRoot);
            const app = await startHeadlessApp({
                root: ctx.root,
                keepRoot: true,
                open: [projectRoot, file],
                settings: BIOME_SETTINGS,
            });
            try {
                await waitUntil(
                    () => app.session.captureFrame(),
                    (frame) => frame.cells.some((cell) => (cell.style & 8) !== 0),
                    { describe: "undercurl squiggle from the Biome server", timeoutMs: 60_000, intervalMs: 500 },
                );
                await app.session.executeCommand("editor.action.formatDocument");
                // The frame draws an indent guide in the first column of the indent.
                await app.session.waitForText((text) => text.includes("▏       debugger;"), { timeoutMs: 20_000 });

                await app.session.key("Ctrl+Home");
                await app.session.key("ArrowDown");
                await app.session.key("ArrowDown");
                await app.session.key("ArrowDown");
                await app.session.key("Ctrl+.");
                await app.session.waitForText((text) => text.includes("Suppress rule lint/suspicious/noDebugger"), {
                    timeoutMs: 20_000,
                });
                await app.session.key("Escape");

                // Organize imports on save: `b` goes above `z`.
                await app.session.key("Ctrl+s");
                await waitUntil(
                    () => Promise.resolve(readFileSync(file, "utf8")),
                    (text) => text.indexOf('"./b.js"') < text.indexOf('"./z.js"') && text.includes("        debugger;"),
                    { describe: "the file saved with sorted imports and Biome's indent", timeoutMs: 20_000 },
                );

                await app.session.executeCommand("biome.restart");
                await waitUntil(
                    () => app.session.captureFrame(),
                    (frame) => frame.cells.some((cell) => (cell.style & 8) !== 0),
                    { describe: "the squiggle after biome.restart", timeoutMs: 30_000, intervalMs: 500 },
                );
            } finally {
                await app.dispose();
            }
            // These features are not in the server, not missing here.
            expectNotRegistered("biomejs.biome", [
                "languages.registerInlayHintsProvider",
                "languages.registerCodeLensProvider",
                "languages.registerDefinitionProvider",
                "languages.registerReferenceProvider",
                "languages.registerDocumentSymbolProvider",
            ]);
        },
    },
    {
        // kind: "proxy-openvsx": the stock Stylelint. It does not bundle the linter, the server loads `stylelint` and
        // `stylelint-config-standard` from the project. Undercurl with the rule id, Lint All Files for a file that
        // was never opened, and `source.fixAll.stylelint` on save.
        id: STYLELINT_ID,
        expectFiles: ["package.json", "dist/index.js", "dist/start-server.js"],
        requires: npmMissing,
        timeoutMs: 300_000,
        run: async (ctx) => {
            const projectRoot = join(ctx.root, "project");
            const file = writeStylelintProject(projectRoot);
            const app = await startHeadlessApp({
                root: ctx.root,
                keepRoot: true,
                open: [projectRoot, file],
                settings: { "editor.codeActionsOnSave": { "source.fixAll.stylelint": "explicit" } },
            });
            const { session } = app;
            try {
                await waitUntil(
                    () => session.captureFrame(),
                    (frame) => frame.cells.some((cell) => (cell.style & StyleFlags.Undercurl) !== 0),
                    { describe: "undercurl squiggle from Stylelint", timeoutMs: 120_000, intervalMs: 500 },
                );
                await session.executeCommand("workbench.actions.view.problems");
                await session.waitForText((t) => t.includes(`Stylelint(${STYLELINT_RULE})`), { timeoutMs: 20_000 });

                await session.executeCommand("stylelint.lintAllFiles");
                await session.waitForText((t) => t.includes("unopened.css"), { timeoutMs: 60_000 });

                await session.key("Ctrl+s");
                await waitUntil(
                    () => Promise.resolve(readFileSync(file, "utf8")),
                    (text) => text === STYLELINT_FIXED,
                    { describe: "styles.css saved with Stylelint's fix", timeoutMs: 30_000 },
                );
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx": the stock Even Better TOML, its taplo server is WASM inside the extension. The
        // schema is local: 0.21.2 rejects the `$schema` of today's schemastore catalog, so it is not in the check.
        id: "tamasfe.even-better-toml",
        expectFiles: ["package.json", "dist/extension.js", "dist/server.js"],
        timeoutMs: 180_000,
        run: async (ctx) => {
            const project = join(ctx.root, "project");
            const file = writeTomlProject(project);
            const app = await startHeadlessApp({ root: ctx.root, keepRoot: true, open: [project, file] });
            try {
                await waitUntil(
                    () => app.session.captureFrame(),
                    (frame) => frame.cells.some((cell) => (cell.style & 8) !== 0),
                    { describe: "undercurl on the unclosed table header", timeoutMs: 60_000, intervalMs: 500 },
                );
                await app.session.key("Ctrl+End");
                for (let i = 0; i < TOML_BROKEN_TAIL_LENGTH; i++) await app.session.key("Backspace");
                await waitUntil(
                    () => app.session.captureFrame(),
                    (frame) => frame.cells.every((cell) => (cell.style & 8) === 0),
                    { describe: "the squiggle gone with the broken header", timeoutMs: 30_000, intervalMs: 500 },
                );
                await app.session.executeCommand("editor.action.formatDocument");
                await app.session.waitForText((text) => text.includes('name = "demo"'), { timeoutMs: 20_000 });

                await app.session.executeCommand("workbench.action.gotoSymbol");
                await app.session.waitForText((text) => text.includes("symbols (2)"), { timeoutMs: 20_000 });
                await app.session.key("Escape");

                await app.session.key("Ctrl+a");
                await app.session.executeCommand("evenBetterToml.copyAsJson");
                await app.session.waitForText((text) => text.includes("JSON copied!"), { timeoutMs: 20_000 });
            } finally {
                await app.dispose();
            }
            expectNotRegistered("tamasfe.even-better-toml", [
                "languages.registerInlayHintsProvider",
                "languages.registerCodeLensProvider",
                "languages.registerImplementationProvider",
                "languages.registerCallHierarchyProvider",
                "languages.registerTypeHierarchyProvider",
                "languages.registerLinkedEditingRangeProvider",
                "languages.registerOnTypeFormattingEditProvider",
            ]);
        },
    },
    {
        // kind: "proxy-openvsx": the stock Tailwind CSS IntelliSense. Its server loads `tailwindcss` from the project
        // and starts only when a CSS file imports it.
        id: "bradlc.vscode-tailwindcss",
        expectFiles: ["package.json", "dist/extension.js"],
        requires: npmMissing,
        timeoutMs: 300_000,
        run: async (ctx) => {
            const projectRoot = join(ctx.root, "project");
            const html = writeTailwindProject(projectRoot);
            const app = await startHeadlessApp({ root: ctx.root, keepRoot: true, open: [projectRoot, html] });
            const caretAt = async (line: number, column: number): Promise<void> => {
                await app.session.key("Ctrl+Home");
                for (let i = 0; i < line; i++) await app.session.key("ArrowDown");
                for (let i = 0; i < column; i++) await app.session.key("ArrowRight");
            };
            try {
                await waitUntil(
                    () => app.session.captureFrame(),
                    (frame) => frame.cells.some((cell) => (cell.style & 8) !== 0),
                    { describe: "undercurl of the p-4/p-6 conflict", timeoutMs: 60_000, intervalMs: 500 },
                );
                // The color provider's square before an arbitrary color.
                await app.session.waitForText((text) => text.includes("■ bg-[#ff0000]"), { timeoutMs: 20_000 });
                // A named color: the extension's `before` decoration with the color per range, in that color.
                const named = await app.session.waitForText(
                    (text) => text.includes(`■ ${TAILWIND_NAMED_COLOR_CLASS}`),
                    { timeoutMs: 20_000 },
                );
                const square = findTextCell(named, `■ ${TAILWIND_NAMED_COLOR_CLASS}`);
                // red-500 of the v4 palette, oklch(63.7% 0.237 25.331), as the server converts it.
                if (square === null || named.cells[square.y * named.cols + square.x].fg !== 0xfb2c36) {
                    throw new Error("the square before bg-red-500 is not red-500");
                }
                // The arbitrary color keeps the provider's square only: the extension decorates named colors.
                if (frameToText(named).includes("■ ■")) throw new Error("a color got two squares");

                await caretAt(0, TAILWIND_P4_COLUMN);
                await app.session.executeCommand("editor.action.showHover");
                await app.session.waitForText((text) => text.includes("calc(var(--spacing) * 4)"), {
                    timeoutMs: 20_000,
                });
                await app.session.key("Escape");
                await app.session.key("Ctrl+.");
                await app.session.waitForText((text) => text.includes("Delete 'p-6'"), { timeoutMs: 20_000 });
                await app.session.key("Escape");

                await caretAt(1, TAILWIND_EMPTY_CLASS_COLUMN);
                // Typed, not pasted: a paste opens no suggestions.
                for (const char of "text-amber-") await app.session.key(char);
                const frame = await app.session.waitForText((text) => text.includes("text-amber-500"), {
                    timeoutMs: 20_000,
                });
                // A color item draws a square of its color in place of the kind icon.
                const item = findTextCell(frame, "text-amber-500");
                if (item === null || !frameLine(frame, item.y).slice(0, item.x).includes("■")) {
                    throw new Error("no color square in the completion row");
                }
                await app.session.key("Escape");

                await caretAt(0, TAILWIND_CLASSES_COLUMN);
                for (let i = 0; i < TAILWIND_CLASSES.length; i++) await app.session.key("Shift+ArrowRight");
                await app.session.executeCommand("tailwindCSS.sortSelection");
                await app.session.waitForText((text) => text.includes('"flex ■ bg-[#ff0000] p-4 p-6"'), {
                    timeoutMs: 20_000,
                });

                await app.session.executeCommand("workbench.action.quickOpen", "app.css");
                await app.session.key("Enter");
                await app.session.waitForText((text) => text.includes("Generates 11 classes"), { timeoutMs: 30_000 });
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx": the stock YAML by Red Hat. A workflow file gets its schema from the schemastore.org
        // catalog; `editor.quickSuggestions` with `strings: true` comes from the extension's `[yaml]` defaults, and a
        // plain scalar is a string token, so without them `shell: b` would open nothing.
        id: YAML_ID,
        expectFiles: ["package.json", "dist/extension.js", "dist/languageserver.js"],
        run: async (ctx) => {
            const projectRoot = join(ctx.root, "project");
            const file = join(projectRoot, ".github", "workflows", "ci.yml");
            mkdirSync(dirname(file), { recursive: true });
            writeFileSync(
                file,
                "name: CI\nname: again\non: push\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo\n",
            );
            const app = await startHeadlessApp({
                root: ctx.root,
                keepRoot: true,
                open: [projectRoot, file],
                settings: YAML_SETTINGS,
            });
            try {
                await waitUntil(
                    () => app.session.captureFrame(),
                    (frame) => frame.cells.some((cell) => (cell.style & 8) !== 0),
                    { describe: "undercurl under the duplicate key", timeoutMs: 60_000, intervalMs: 500 },
                );
                await app.session.waitForText((text) => text.trimEnd().endsWith("GitHub Workflow"), {
                    timeoutMs: 30_000,
                });

                await app.session.key("Ctrl+End");
                await app.session.text("        shell: ");
                await app.session.key("b");
                await app.session.waitForText((text) => text.includes("bash"), { timeoutMs: 20_000 });
                await app.session.key("Escape");

                await app.session.key("Enter");
                await app.session.text("        # ");
                await app.session.key("b");
                // The quick suggest delay is 10 ms; a popup in a comment would be up long before this.
                await new Promise((resolve) => setTimeout(resolve, 1_000));
                await app.session.waitForIdle();
                if ((await app.session.node("#suggestWidget")) !== null) {
                    throw new Error("suggestions opened in a YAML comment");
                }
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx": the stock Svelte for VS Code with the bundled server, compiler and TypeScript. An
        // unknown name in the markup is a squiggle; the question about its TypeScript plugin answers Enable, which saves
        // the setting and configures the plugin in the built-in TypeScript: `main.ts`, opened after the answer, completes
        // the props of `Button.svelte`. The plugin works only in a project with `svelte` in its node_modules, so the
        // project borrows the extension's. The built-in TypeScript keeps its own squiggle in the `.ts` file. The project
        // sits in its own folder: the tsconfig's `**/*.ts` must not reach the installed extensions.
        id: SVELTE_ID,
        expectFiles: [
            "package.json",
            "dist/src/extension.js",
            "node_modules/svelte-language-server/package.json",
            "node_modules/typescript-svelte-plugin/package.json",
        ],
        timeoutMs: 300_000,
        run: async (ctx) => {
            const project = join(ctx.root, "svelte-app");
            cpSync(SVELTE_SAMPLE_DIR, project, { recursive: true });
            writeFileSync(join(project, "broken.ts"), 'export const answer: number = "42";\n');
            linkSvelteRuntime(ctx.extensionDir, project);
            // Only the `.svelte` file: a `.ts` file open before the answer would load the project with the plugin off,
            // and tsserver keeps the import of `./Button.svelte` unresolved after it is turned on, as in VS Code.
            const app = await startHeadlessApp({
                root: ctx.root,
                keepRoot: true,
                open: [project, join(project, "App.svelte")],
                // Without the words of the document: `label` in the popup must be TypeScript's.
                settings: { "editor.wordBasedSuggestions": "off" },
            });
            const undercurl = (describe: string): Promise<unknown> =>
                waitUntil(
                    () => app.session.captureFrame(),
                    (frame) => frame.cells.some((cell) => (cell.style & 8) !== 0),
                    { describe, timeoutMs: 120_000, intervalMs: 500 },
                );
            const openFile = async (name: string): Promise<void> => {
                await app.session.executeCommand("workbench.action.quickOpen", name);
                await app.session.key("Enter");
            };
            try {
                await undercurl("undercurl under unknownVar from the Svelte server");
                const frame = await app.session.waitForText((text) => text.includes("[ Enable ]"), {
                    timeoutMs: 60_000,
                });
                const enable = findTextCell(frame, "[ Enable ]");
                if (enable === null) throw new Error("the Enable button is not on screen");
                await app.session.click(enable.x + 2, enable.y);
                const settings = join(app.env.userDataDir, "user-data", "User", "settings.json");
                await waitUntil(
                    () => Promise.resolve(existsSync(settings) ? readFileSync(settings, "utf8") : ""),
                    (text) => text.includes('"svelte.enable-ts-plugin": true'),
                    { describe: "the answer saved in the user settings", timeoutMs: 20_000 },
                );

                await app.session.executeCommand("svelte.showCompiledCodeToSide");
                await app.session.waitForText((text) => text.includes("export default function App"), {
                    timeoutMs: 30_000,
                });
                await app.session.executeCommand("workbench.action.closeActiveEditor");

                await app.session.executeCommand("svelte.restartLanguageServer");
                await undercurl("the squiggle after svelte.restartLanguageServer");

                // `props: { lab|el: "Save" }`: until the server has the project the popup has nothing to show.
                await openFile("main.ts");
                await app.session.waitForText((text) => text.includes("props: { label"), { timeoutMs: 20_000 });
                await app.session.executeCommand("workbench.action.gotoLine");
                await app.session.text("3:71");
                await app.session.key("Enter");
                await waitUntil(
                    async () => {
                        await app.session.key("Escape");
                        await app.session.executeCommand("editor.action.triggerSuggest");
                        const widget = await app.session
                            .waitForNode("#suggestWidget", { timeoutMs: 3_000 })
                            .catch(() => null);
                        if (widget === null) return "";
                        return textInBox(await app.session.captureFrame(), widget.box);
                    },
                    (popup) => popup.includes("label"),
                    { describe: "the props of Button.svelte in main.ts", timeoutMs: 90_000, intervalMs: 1_000 },
                );
                await app.session.key("Escape");

                await openFile("broken.ts");
                await app.session.waitForText((text) => text.includes('answer: number = "42"'), { timeoutMs: 20_000 });
                await undercurl("the built-in TypeScript squiggle in broken.ts after Enable");
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx": the stock Angular Language Service. The server and TypeScript are bundled, Angular is
        // not: the client asks the server whether a file is in an Angular project, and the answer is yes only with
        // `@angular/core` in the project's node_modules, so it comes as a symlink from the fixture's npm cache. The
        // extension forks its server by the DIRECTORY `server`, which our binary in node mode has to resolve as node
        // does. The undercurl is under `missingProp` in the external template: nothing but ngtsc checks an `.html`.
        id: ANGULAR_ID,
        expectFiles: ["package.json", "index.js", "server/package.json"],
        timeoutMs: 420_000,
        requires: npmMissing,
        run: async (ctx) => {
            const project = join(ctx.root, "angular-app");
            cpSync(ANGULAR_SAMPLE_DIR, project, { recursive: true });
            linkAngularLibrary(project, ensureAngularLibrary());
            const template = join(project, "src", "app", "hello.component.html");
            const app = await startHeadlessApp({ root: ctx.root, keepRoot: true, open: [project, template] });
            try {
                await waitUntil(
                    () => app.session.captureFrame(),
                    (frame) => {
                        const at = findTextCell(frame, "missingProp");
                        return (
                            at !== null && (frame.cells[at.y * frame.cols + at.x].style & StyleFlags.Undercurl) !== 0
                        );
                    },
                    { describe: "the ngtsc undercurl under missingProp", timeoutMs: 180_000, intervalMs: 500 },
                );
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx": the stock ShellCheck on its bundled WebAssembly runtime, no external tool. `Apply fix`
        // is offered only when the requested range lies inside the diagnostic, so it needs the exact selection.
        id: "timonwong.shellcheck",
        expectFiles: [
            "package.json",
            "dist/extension.js",
            "node_modules/@vscode-shellcheck/shellcheck-wasm/dist/shellcheck.wasm",
        ],
        run: async (ctx) => {
            const file = join(ctx.root, "script.sh");
            writeFileSync(file, "#!/bin/bash\necho $1\n");
            const app = await startHeadlessApp({
                root: ctx.root,
                keepRoot: true,
                open: [file],
                // The provider's hover is HTML (supportHtml): it reaches the frame as text below the diagnostic.
                settings: { "shellcheck.runtime": "wasm", "shellcheck.markdownDiagnostics": true },
                // Keeps a browser from opening where the run happens to have a display.
                env: { DISPLAY: "", WAYLAND_DISPLAY: "" },
            });
            const { session } = app;
            try {
                await waitUntil(
                    () => session.captureFrame(),
                    (frame) => frame.cells.some((cell) => (cell.style & 8) !== 0),
                    { describe: "undercurl squiggle from ShellCheck", timeoutMs: 60_000, intervalMs: 500 },
                );
                // Toasts come one at a time: the What's New one would hold back the toast of the link below.
                await session.waitForText((t) => t.includes("has new features"), { timeoutMs: 20_000 });
                await session.executeCommand("notifications.clearAll");
                await session.executeCommand("workbench.actions.view.problems");
                await session.waitForText((t) => t.includes("shellcheck(SC2086)"), { timeoutMs: 20_000 });
                await session.executeCommand("workbench.action.focusActiveEditorGroup");

                await session.key("Ctrl+Home");
                await session.key("ArrowDown");
                await session.key("End");
                await session.key("ArrowLeft");
                await session.executeCommand("editor.action.showHover");
                await session.waitForNode("#hoverWidget");
                // ShellCheck rates SC2086 as info: the header of its block is `Information (SC2086)`.
                const tagless = (t: string): boolean => t.includes("Information (SC2086)") && !/<span|codicon/.test(t);
                await session.waitForText(tagless, { timeoutMs: 20_000 });
                await session.key("Escape");

                await session.key("Ctrl+.");
                await session.waitForText((t) => t.includes("Apply fix for SC2086"), { timeoutMs: 20_000 });
                await session.key("Enter");
                await session.waitForText((t) => t.includes('echo "$1"') && !t.includes("shellcheck(SC2086)"), {
                    timeoutMs: 20_000,
                });

                // Linted while typing. The caret ends up past the diagnostic: the quick fix comes from along the line.
                await session.key("Ctrl+End");
                await session.text("rm $2");
                await session.waitForText((t) => t.includes("shellcheck(SC2086)  [Ln 3, Col 4]"), {
                    timeoutMs: 20_000,
                });
                await session.key("End");
                await session.key("Ctrl+.");
                await session.waitForText((t) => t.includes("Disable SC2086 for this line"), { timeoutMs: 20_000 });
                await session.key("ArrowDown");
                await session.key("ArrowDown");
                await session.key("Enter");
                await session.waitForText(
                    (t) => t.includes("# shellcheck disable=SC2086") && !t.includes("shellcheck(SC2086)"),
                    { timeoutMs: 20_000 },
                );

                // Links arrive after the text: Open Link before them finds nothing.
                await waitUntil(
                    () => session.captureFrame(),
                    (frame) => {
                        const at = findTextCell(frame, "SC2086");
                        return (
                            at !== null && (frame.cells[at.y * frame.cols + at.x].style & StyleFlags.Underline) !== 0
                        );
                    },
                    { describe: "the underline of the wiki link", timeoutMs: 20_000, intervalMs: 100 },
                );
                await session.key("ArrowUp");
                await session.key("End");
                await session.key("ArrowLeft");
                await session.executeCommand("editor.action.openLink");
                await session.waitForText((t) => t.includes("https://www.shellcheck.net/wiki/SC2086"), {
                    timeoutMs: 20_000,
                });
                await session.executeCommand("notifications.clearAll");

                await session.key("F1");
                await session.waitForNode("#quickInput");
                await session.text("ShellCheck: Use the Experimental");
                await session.waitForText((t) => t.includes("Use the Experimental WebAssembly Runtime"), {
                    timeoutMs: 20_000,
                });
                await session.key("Enter");
                await session.waitForText((t) => t.includes("Switch ShellCheck to the experimental"), {
                    timeoutMs: 20_000,
                });
                await session.key("Enter");
                await session.waitForText((t) => !t.includes("Switch ShellCheck to the experimental"), {
                    timeoutMs: 20_000,
                });
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx": the stock clangd. The server is the machine's clangd (CI installs it with apt): the
        // extension's own download is ~50 MB and has no linux/arm64 build. The undercurl is clangd's, diode has no C++
        // diagnostics of its own.
        id: CLANGD_ID,
        expectFiles: ["package.json", "out/bundle.js"],
        requires: clangdMissing,
        timeoutMs: 300_000,
        run: async (ctx) => {
            const projectRoot = join(ctx.root, "cppproj");
            cpSync(CPP_SAMPLE_DIR, projectRoot, { recursive: true });
            // clangd marks the `#if 0` branch inactive; the extension fades it with a whole-line `opacity`. Two
            // comments of the same token color tell the faded line from the plain one. The extension creates its
            // decoration type on the first change of the visible editors after the server is up (as in VS Code):
            // shape.h is opened too, to switch away and back.
            writeFileSync(
                join(projectRoot, "main.cpp"),
                `${readFileSync(join(CPP_SAMPLE_DIR, "main.cpp"), "utf8")}\n#if 0\n// inactive line\n#endif\n// active line\n`,
            );
            const app = await startHeadlessApp({
                root: ctx.root,
                keepRoot: true,
                open: [projectRoot, join(projectRoot, "shape.h"), join(projectRoot, "main.cpp")],
            });
            try {
                await waitUntil(
                    () => app.session.captureFrame(),
                    (frame) => frame.cells.some((cell) => (cell.style & 8) !== 0),
                    { describe: 'undercurl under int x = "s" from clangd', timeoutMs: 120_000, intervalMs: 500 },
                );
                await app.session.executeCommand("workbench.action.previousEditor");
                await app.session.executeCommand("workbench.action.nextEditor");
                await waitUntil(
                    () => app.session.captureFrame(),
                    (frame) => {
                        const inactive = findTextCell(frame, "// inactive line");
                        const active = findTextCell(frame, "// active line");
                        if (inactive === null || active === null) return false;
                        const cell = ({ x, y }: { x: number; y: number }) => frame.cells[y * frame.cols + x];
                        // `clangd.inactiveRegions.opacity` defaults to 0.55.
                        return cell(inactive).fg === blendRgb(cell(active).fg, cell(inactive).bg, 0.55);
                    },
                    { describe: "the #if 0 branch faded by clangd to 0.55", timeoutMs: 60_000, intervalMs: 500 },
                );
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx", platform-specific vsix (~130 MB): the stock Claude Code. Its job here is
        // the ide server: the "✻ Claude Code" item and the lock file are written at the end of activate(),
        // MCP `initialize` answers with `ideName` from `env.appName`. Context, diagnostics and terminal are
        // covered by the e2e claudeCode.test.ts.
        id: CLAUDE_CODE_ID,
        expectFiles: ["package.json", "extension.js"],
        run: async (ctx) => {
            const file = join(ctx.root, "notes.md");
            writeFileSync(file, "# notes\n");
            const app = await startHeadlessApp({
                root: ctx.root,
                keepRoot: true,
                open: [file],
                env: claudeCodeSessionEnv(),
            });
            try {
                await app.session.waitForText((text) => text.includes("✻ Claude Code"), { timeoutMs: 60_000 });
                const lock = await waitForIdeLock(app.env.home);
                const { probe, serverInfo } = await IdeProbe.connect(lock);
                probe.close();
                if (lock.ideName !== "Diode" || serverInfo.name !== "Claude Code Diode MCP") {
                    throw new Error(`IDE server is not Diode's: lock ${lock.ideName}, server ${serverInfo.name}`);
                }
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx": the stock Makefile Tools runs the machine's make and gcc. Configure on open
        // (`makefile.configureOnOpen` defaults to null, and only null asks), the build target picked in the quick pick
        // and shown in Project Outline, then Build the current target in the terminal.
        id: MAKEFILE_TOOLS_ID,
        expectFiles: ["package.json", "dist/main.js"],
        requires: makefileToolsMissing,
        timeoutMs: 180_000,
        run: async (ctx) => {
            const project = join(ctx.root, "make-project");
            const makefile = writeMakefileProject(project);
            const app = await startHeadlessApp({ root: ctx.root, keepRoot: true, open: [project, makefile] });
            const { session } = app;
            try {
                const question = await session.waitForText((t) => t.includes(MAKEFILE_CONFIGURE_QUESTION), {
                    timeoutMs: 120_000,
                });
                const yes = findTextCell(question, "[ Yes ]");
                if (yes === null) throw new Error("the configure-on-open question has no Yes button");
                await session.click(yes.x + 2, yes.y);
                await session.executeCommand("notifications.clearAll");
                await session.executeCommand("workbench.view.extension.makefile__viewContainer");
                await session.waitForText((t) => t.includes("Build target: [Unset]"), { timeoutMs: 30_000 });

                // The command resolves once the quick pick is answered.
                const picked = session.executeCommand("makefile.setBuildTarget");
                await session.waitForText((t) => t.includes("clean") && t.includes("hello"), { timeoutMs: 30_000 });
                await session.text("hello");
                await session.key("Enter");
                await picked;
                await session.waitForText((t) => t.includes("Build target: [hello]"), { timeoutMs: 30_000 });

                await session.executeCommand("makefile.buildTarget");
                await session.waitForText((t) => t.includes(MAKEFILE_HELLO_RECIPE), { timeoutMs: 60_000 });
                await waitUntil(
                    () => existsSync(join(project, "hello")),
                    (built) => built,
                    { describe: "make built the hello binary", timeoutMs: 30_000, intervalMs: 500 },
                );
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx", universal: the stock Auto Rename Tag, its language server is a node script inside the
        // vsix. Two nested `div`s: an edit in the inner opening tag renames only the inner closing tag.
        id: AUTO_RENAME_TAG_ID,
        expectFiles: ["package.json", "packages/extension/dist/extensionMain.js", "packages/server/dist/serverMain.js"],
        timeoutMs: 120_000,
        run: async (ctx) => {
            const file = writeAutoRenameTagProject(join(ctx.root, "auto-rename-tag-project"));
            const app = await startHeadlessApp({ root: ctx.root, keepRoot: true, open: [file] });
            const { session } = app;
            try {
                await session.waitForText((t) => t.includes("<span>x</span>"), { timeoutMs: 40_000 });
                await waitForAutoRenameTagServer(session);
                // The caret before `>` of the inner `<div>` (line 3).
                await session.key("Ctrl+Home");
                await session.key("ArrowDown");
                await session.key("ArrowDown");
                await session.key("End");
                await session.key("ArrowLeft");
                // The inner pair is renamed, the outer one keeps its name.
                await session.key("x");
                await session.waitForText((t) => showsEachOnce(t, ["<div>", "</div>", "<divx>", "</divx>"]), {
                    timeoutMs: 10_000,
                });
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx", universal: the stock Rainbow CSV, pure JS. Its grammars color each column in its own
        // color; CSV Lint, which it runs on open (`rainbow_csv.enable_auto_csv_lint`), paints its status bar item red
        // on a record with a different number of fields; its tooltip, shown on hover, says why.
        id: RAINBOW_CSV_ID,
        expectFiles: ["package.json", "extension.js", "syntaxes/csv.tmLanguage.json"],
        timeoutMs: 120_000,
        run: async (ctx) => {
            const file = writeRainbowCsvProject(join(ctx.root, "rainbow-csv-project"));
            const app = await startHeadlessApp({ root: ctx.root, keepRoot: true, open: [file] });
            const { session } = app;
            try {
                await session.waitForText((t) => t.includes("2,Bob,London,extra") && t.includes("CSVLint"), {
                    timeoutMs: 40_000,
                });
                await waitUntil(() => session.captureFrame(), showsRainbowColumns, {
                    describe: "the columns of data.csv in rainbow colors",
                    timeoutMs: 20_000,
                    intervalMs: 200,
                });
                await waitUntil(
                    () => session.captureFrame(),
                    (frame) => csvLintColor(frame) === CSV_LINT_ERROR,
                    {
                        describe: "CSVLint in the status bar painted red",
                        timeoutMs: 20_000,
                        intervalMs: 200,
                    },
                );
                await hoverCsvLint(session);
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx", universal: the stock Vim, pure JS. It starts in Normal mode (`-- NORMAL --`, a block
        // caret) and takes printable keys through its override of the `type` command: `jdd` deletes line 2, `:w`
        // writes the file, `/foo` + `n` finds the second match. Its search highlight (`after` with only a background)
        // draws no swatch.
        id: VIM_ID,
        expectFiles: ["package.json", "out/extension.js"],
        timeoutMs: 120_000,
        run: async (ctx) => {
            const file = writeVimProject(join(ctx.root, "vim-project"));
            const app = await startHeadlessApp({ root: ctx.root, keepRoot: true, open: [file] });
            const { session } = app;
            try {
                await session.waitForText((t) => t.includes(VIM_LINES[0]), { timeoutMs: 40_000 });
                await waitForVimMode(session, "NORMAL");

                await typeVimKeys(session, "jdd");
                await session.waitForText((t) => !t.includes(VIM_LINES[1]) && t.includes(VIM_LINES[2]));
                await typeVimKeys(session, ":w");
                await session.key("Enter");
                const saved = `${VIM_LINES.filter((_, i) => i !== 1).join("\n")}\n`;
                await waitUntil(
                    () => readFileSync(file, "utf8"),
                    (text) => text === saved,
                    {
                        describe: "notes.txt written without line 2",
                        timeoutMs: 20_000,
                    },
                );

                await searchFooWithoutSwatch(session);
                await session.key("Enter");
                await typeVimKeys(session, "n");
                await session.waitForText((t) => t.includes("match 2 of 2"));
            } finally {
                await app.dispose();
            }
        },
    },
    {
        // kind: "proxy-openvsx": stock GitLens. "Open File at Revision..." opens the file at a commit as a read-only
        // tab of its `gitlens:` file system provider, named by its `contributes.resourceLabelFormatters`.
        id: GITLENS_ID,
        expectFiles: ["package.json", "dist/gitlens.js"],
        timeoutMs: 180_000,
        run: async (ctx) => {
            const repo = join(ctx.root, "gitlens-repo");
            const firstSha = writeGitlensRepo(repo);
            const app = await startHeadlessApp({
                root: ctx.root,
                keepRoot: true,
                open: [repo, join(repo, "a.ts")],
                cols: 120,
            });
            const { session } = app;
            try {
                await session.waitForText((t) => t.includes(SECOND_TEXT), { timeoutMs: 40_000 });
                await session.waitForReady();
                await openFirstRevision(session, firstSha);
                // The working copy keeps its own tab and name.
                await session.waitForText((t) => /\ba\.ts ×/.test(t));
                await expectRevisionReadOnly(session);
            } finally {
                await app.dispose();
            }
        },
    },
];
