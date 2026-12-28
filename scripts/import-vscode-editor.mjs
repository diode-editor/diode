#!/usr/bin/env node
/**
 * Vendored copies of editor code from upstream `microsoft/vscode` (FILES) and the diff fixture corpus.
 *
 * One script for all imports rather than one per subsystem: the transform, the
 * `--check` guard and the pin are shared, and there is no reason for them to diverge.
 *
 * Same philosophy as `import-vscode-dts.mjs`: the vendored code is a staged
 * copy of upstream, not our source. It is **never edited by hand**; the only
 * way to change it is to change the pin or the declared transform here and
 * regenerate. `--check` re-derives the expected content from upstream and
 * compares byte for byte; an excision anchor upstream lost fails loudly instead
 * of corrupting the vendored copy.
 *
 * Dependencies that upstream pulls from `base/common` (arrays, assert, errors,
 * map, strings, …) are NOT vendored: their full versions drag in
 * `cancellation → event → lifecycle → observableInternal` (~30 files the diff
 * does not need). Narrow hand-written shims live at the same paths instead;
 * the mirrored layout makes the substitution transparent, no import needs
 * editing. Tokenization dependencies from `editor/common` (`languages.ts`,
 * `model.ts`) are covered the same way: their upstream versions are thousands
 * of lines of language feature providers and upstream `TextModel`, of which
 * the vendored code needs dozens.
 *
 * The pin matches `extensions/VSCODE_VERSION` — keep the tags in lockstep.
 *
 * Usage: node scripts/import-vscode-editor.mjs [--check] [--keep-clone]
 */

import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";

const VSCODE_TAG = "1.127.0";
const VSCODE_REPO = "https://github.com/microsoft/vscode.git";

const repoRoot = resolve(import.meta.dirname, "..");

/** Files vendored verbatim. Upstream path == our path (mirrored layout). */
const FILES = [
    // Diff algorithm. Skips legacyLinesDiffComputer / externalLinesDiffComputer /
    // documentDiffProvider / linesDiffComputers (the legacy+advanced registry).
    "src/vs/editor/common/diff/linesDiffComputer.ts",
    "src/vs/editor/common/diff/rangeMapping.ts",
    "src/vs/editor/common/diff/defaultLinesDiffComputer/defaultLinesDiffComputer.ts",
    "src/vs/editor/common/diff/defaultLinesDiffComputer/computeMovedLines.ts",
    "src/vs/editor/common/diff/defaultLinesDiffComputer/heuristicSequenceOptimizations.ts",
    "src/vs/editor/common/diff/defaultLinesDiffComputer/lineSequence.ts",
    "src/vs/editor/common/diff/defaultLinesDiffComputer/linesSliceCharSequence.ts",
    "src/vs/editor/common/diff/defaultLinesDiffComputer/utils.ts",
    "src/vs/editor/common/diff/defaultLinesDiffComputer/algorithms/diffAlgorithm.ts",
    "src/vs/editor/common/diff/defaultLinesDiffComputer/algorithms/dynamicProgrammingDiffing.ts",
    "src/vs/editor/common/diff/defaultLinesDiffComputer/algorithms/myersDiffAlgorithm.ts",

    "src/vs/editor/common/core/position.ts",
    "src/vs/editor/common/core/range.ts",
    "src/vs/editor/common/core/editOperation.ts",
    "src/vs/editor/common/core/ranges/lineRange.ts",
    "src/vs/editor/common/core/ranges/offsetRange.ts",
    "src/vs/editor/common/core/text/textLength.ts",
    "src/vs/editor/common/core/text/abstractText.ts",
    "src/vs/editor/common/core/text/positionToOffsetImpl.ts",
    "src/vs/editor/common/core/edits/edit.ts",
    "src/vs/editor/common/core/edits/stringEdit.ts",
    "src/vs/editor/common/core/edits/textEdit.ts",

    // A plain enum with no dependencies — cheaper to vendor whole than to shim.
    "src/vs/base/common/charCode.ts",

    "src/vs/editor/common/model/textModelTokens.ts",
    "src/vs/editor/common/model/fixedArray.ts",
    "src/vs/editor/common/core/misc/eolCounter.ts",
    "src/vs/base/common/stopwatch.ts",
    "src/vs/editor/common/encodedTokenAttributes.ts",
    "src/vs/editor/common/tokens/lineTokens.ts",
    "src/vs/editor/common/tokens/contiguousMultilineTokens.ts",
    "src/vs/editor/common/tokens/contiguousMultilineTokensBuilder.ts",
    "src/vs/editor/common/tokens/contiguousTokensEditing.ts",
    "src/vs/editor/common/languages/nullTokenize.ts",

    // Auto-indent on Enter: `onEnterRules`, brackets and `indentationRules`, with brackets inside strings, comments and
    // regexes cut out by tokens; electric brackets while typing. The adapters are ours: `cursor/cursorTypeEditOperations.ts` and
    // `model/textModelAdapter.ts`; `languageConfigurationRegistry.ts`, `cursorCommon.ts` and `config/editorOptions.ts`
    // are shims.
    "src/vs/editor/common/languages/autoIndent.ts",
    "src/vs/editor/common/languages/enterAction.ts",
    "src/vs/editor/common/languages/supports.ts",
    "src/vs/editor/common/languages/supports/electricCharacter.ts",
    "src/vs/editor/common/languages/supports/indentRules.ts",
    "src/vs/editor/common/languages/supports/indentationLineProcessor.ts",
    "src/vs/editor/common/languages/supports/onEnter.ts",
    "src/vs/editor/common/languages/supports/richEditBrackets.ts",
    "src/vs/editor/test/common/modes/supports/electricCharacter.test.ts",
    "src/vs/editor/test/common/modes/supports/onEnter.test.ts",
    "src/vs/editor/test/common/modes/supports/onEnterRules.ts",
    "src/vs/editor/test/common/modes/supports/richEditBrackets.test.ts",

    // The Debug Adapter Protocol declarations, verbatim like vscode.d.ts.
    "src/vs/workbench/contrib/debug/common/debugProtocol.d.ts",

    "src/vs/editor/common/model/pieceTreeTextBuffer/pieceTreeBase.ts",
    "src/vs/editor/common/model/pieceTreeTextBuffer/rbTreeBase.ts",
    "src/vs/editor/common/model/pieceTreeTextBuffer/pieceTreeTextBuffer.ts",
    "src/vs/editor/common/model/pieceTreeTextBuffer/pieceTreeTextBufferBuilder.ts",
    "src/vs/editor/common/core/textChange.ts",
    "src/vs/editor/common/model/textModelSearch.ts",
    "src/vs/editor/common/core/wordCharacterClassifier.ts",
    "src/vs/editor/common/core/characterClassifier.ts",
    "src/vs/base/common/uint.ts",

    // Upstream PieceTree tests (fuzzing with random edits) — the main gate for
    // the vendored tree. The path is upstream's (`editor/test/...`), not
    // colocated: the mirrored layout keeps relative imports verbatim.
    "src/vs/editor/test/common/model/pieceTreeTextBuffer/pieceTreeTextBuffer.test.ts",

    // Snippet grammar (`snippet.md`): depends on `CharCode` alone. The session and the controller are ported
    // (`snippetSession.ts` next to it), they need upstream's `ICodeEditor`/`ITextModel`.
    "src/vs/editor/contrib/snippet/browser/snippetParser.ts",
    "src/vs/editor/contrib/snippet/test/browser/snippetParser.test.ts",

    // Completion filter (`fuzzyScore` and friends) that `CompletionModel` scores suggest items with, plus its upstream
    // test. `normalization.ts` and `naturalLanguage/korean.ts` are its own dependencies, small and self-contained.
    "src/vs/base/common/filters.ts",
    "src/vs/base/common/normalization.ts",
    "src/vs/base/common/naturalLanguage/korean.ts",
    "src/vs/base/test/common/filters.test.ts",

    // Built-in Merge Conflict: the code of upstream's `vscode.merge-conflict` (its manifest is in MANIFESTS).
    // `extensions/merge-conflict/main.ts` is the entry `build-extensions.mjs` compiles.
    ...[
        "codelensProvider",
        "commandHandler",
        "contentProvider",
        "delayer",
        "documentMergeConflict",
        "documentTracker",
        "interfaces",
        "mergeConflictMain",
        "mergeConflictParser",
        "mergeDecorator",
        "services",
    ].map((name) => `extensions/merge-conflict/src/${name}.ts`),

    // Built-in HTML language features: upstream's `vscode.html-language-features`, client and server (its manifest
    // is in MANIFESTS). `extensions/html-language-features/main.ts` replaces upstream's `client/src/node/htmlClientMain.ts`
    // (it reads its own package.json from disk and finds the server next to itself; a builtin has no files on disk);
    // `build-extensions.mjs` bundles the server from `server/src/node/htmlServerNodeMain.ts`.
    ...["autoInsertion", "customData", "htmlClient", "languageParticipants", "requests", "node/nodeFs"].map(
        (name) => `extensions/html-language-features/client/src/${name}.ts`,
    ),
    ...[
        "customData",
        "htmlServer",
        "languageModelCache",
        "requests",
        "modes/cssMode",
        "modes/embeddedSupport",
        "modes/formatting",
        "modes/htmlFolding",
        "modes/htmlMode",
        "modes/javascriptLibs",
        "modes/javascriptMode",
        "modes/javascriptSemanticTokens",
        "modes/languageModes",
        "modes/selectionRanges",
        "modes/semanticTokens",
        "node/htmlServerMain",
        "node/htmlServerNodeMain",
        "node/nodeFs",
        "utils/arrays",
        "utils/documentContext",
        "utils/positions",
        "utils/runner",
        "utils/strings",
        "utils/validation",
    ].map((name) => `extensions/html-language-features/server/src/${name}.ts`),
    // Built-in JSON language features: upstream's `vscode.json-language-features`, client and server (its manifest is
    // in MANIFESTS). `extensions/json-language-features/main.ts` replaces upstream's `client/src/node/jsonClientMain.ts`
    // for the same reason as HTML's; `build-extensions.mjs` bundles the server from `server/src/node/jsonServerNodeMain.ts`.
    ...["jsonClient", "languageParticipants", "languageStatus", "node/schemaCache", "utils/hash", "utils/urlMatch"].map(
        (name) => `extensions/json-language-features/client/src/${name}.ts`,
    ),
    ...[
        "jsonServer",
        "languageModelCache",
        "node/jsonServerMain",
        "node/jsonServerNodeMain",
        "utils/runner",
        "utils/strings",
        "utils/validation",
    ].map((name) => `extensions/json-language-features/server/src/${name}.ts`),
    // Built-in Node Debug Auto-attach: upstream's `vscode.debug-auto-launch`, the status bar item and the toggle of
    // js-debug's auto attach (its manifest is in MANIFESTS; `extensions/debug-auto-launch/main.ts` is the entry).
    "extensions/debug-auto-launch/src/extension.ts",
    // Built-in GitHub Authentication: upstream's `vscode.github-authentication`, the `github` and `github-enterprise`
    // sign-in providers (its manifest is in MANIFESTS; `extensions/github-authentication/main.ts` is the entry). Only the
    // node half: `src/browser/` is the web build's, `src/test/` runs under mocha in upstream's harness. Upstream's own
    // flow filter leaves device code and PAT here (no client secret, `diode://` is not a supported client).
    ...[
        "config",
        "extension",
        "flows",
        "github",
        "githubServer",
        "common/env",
        "common/errors",
        "common/experimentationService",
        "common/keychain",
        "common/logger",
        "common/utils",
        "node/authServer",
        "node/buffer",
        "node/crypto",
        "node/fetch",
    ].map((name) => `extensions/github-authentication/src/${name}.ts`),

    // The proposed `extensions.allAcrossExtensionHosts` the HTML client reads (`enabledApiProposals` of its manifest).
    "src/vscode-dts/vscode.proposed.extensionsAny.d.ts",
];

/**
 * Files copied byte for byte, without the transform: data, not TypeScript under the MIT header. The `jquery.d.ts`
 * the server's JavaScript mode loads as a library, and the JSON schema the manifest's `jsonValidation` points at.
 */
const AS_IS = [
    "extensions/html-language-features/server/lib/jquery.d.ts",
    "extensions/html-language-features/schemas/package.schema.json",
];

/**
 * Manifests of vendored builtin extensions with code. `package.nls.json` is copied as is, `package.json` goes through
 * `builtinManifest`. Upstream path == our path.
 */
const MANIFESTS = [
    "extensions/merge-conflict",
    "extensions/html-language-features",
    "extensions/json-language-features",
    "extensions/debug-auto-launch",
    "extensions/github-authentication",
];

/**
 * Upstream's manifest turned into a builtin one: `main` points at what `build-extensions.mjs` compiles, and the fields
 * of upstream's own build (web bundle, npm scripts and dependencies, telemetry key, marketplace icon) are dropped.
 * `type: module` makes `tsc` read the sources as ESM, like every other builtin.
 *
 * @param {Record<string, unknown>} manifest
 */
export function builtinManifest(manifest) {
    const { browser, scripts, dependencies, devDependencies, aiKey, icon, ...rest } = manifest;
    return { ...rest, type: "module", main: "./out/extension.cjs" };
}

/**
 * Bare specifiers of upstream's npm dependencies, replaced by our files (repo paths). Telemetry: diode has none, the
 * reporter is a null object.
 */
const IMPORT_SUBSTITUTES = {
    "@vscode/extension-telemetry": "extensions/merge-conflict/telemetryReporter.ts",
    // GitHub Authentication's experiments (A/B assignments from Microsoft's service): diode has none, the service is a
    // null object.
    "vscode-tas-client": "extensions/github-authentication/tasClient.ts",
};

/** Fixture corpus, copied as is, without the transform. */
const FIXTURES_FROM = "src/vs/editor/test/node/diffing/fixtures";
const FIXTURES_TO = "src/vs/editor/common/diff/__fixtures__";
/** Legacy computer expectations are not needed — we do not vendor legacy. */
const FIXTURE_SKIP = new Set(["legacy.expected.diff.json"]);

/** Sparse-checkout paths (cover FILES + fixtures). */
const SPARSE_PATHS = [
    "src/vs/editor/common/diff",
    "src/vs/editor/common/core",
    // A single file needs a leading slash in non-cone mode, otherwise git
    // treats the path as a name glob and warns (NON-CONE PROBLEMS).
    "/src/vs/base/common/charCode.ts",
    "/src/vs/workbench/contrib/debug/common/debugProtocol.d.ts",
    "/src/vs/base/common/stopwatch.ts",
    "/src/vs/editor/common/model/textModelTokens.ts",
    "/src/vs/editor/common/model/fixedArray.ts",
    "/src/vs/editor/common/encodedTokenAttributes.ts",
    "/src/vs/editor/common/tokens/lineTokens.ts",
    "/src/vs/editor/common/tokens/contiguousMultilineTokens.ts",
    "/src/vs/editor/common/tokens/contiguousMultilineTokensBuilder.ts",
    "/src/vs/editor/common/tokens/contiguousTokensEditing.ts",
    "/src/vs/editor/common/languages/nullTokenize.ts",
    "/src/vs/editor/common/languages/autoIndent.ts",
    "/src/vs/editor/common/languages/enterAction.ts",
    "/src/vs/editor/common/languages/supports.ts",
    "src/vs/editor/common/languages/supports",
    "src/vs/editor/test/common/modes/supports",
    "src/vs/editor/common/model/pieceTreeTextBuffer",
    "/src/vs/editor/common/model/textModelSearch.ts",
    "/src/vs/base/common/uint.ts",
    "/src/vs/editor/test/common/model/pieceTreeTextBuffer/pieceTreeTextBuffer.test.ts",
    "/src/vs/editor/contrib/snippet/browser/snippetParser.ts",
    "/src/vs/editor/contrib/snippet/test/browser/snippetParser.test.ts",
    "/src/vs/base/common/filters.ts",
    "/src/vs/base/common/normalization.ts",
    "/src/vs/base/common/naturalLanguage/korean.ts",
    "/src/vs/base/test/common/filters.test.ts",
    "extensions/merge-conflict",
    "extensions/html-language-features",
    "extensions/json-language-features",
    "/src/vscode-dts/vscode.proposed.extensionsAny.d.ts",
    "extensions/debug-auto-launch",
    "/extensions/github-authentication/package.json",
    "/extensions/github-authentication/package.nls.json",
    "extensions/github-authentication/src",
    FIXTURES_FROM,
];

/**
 * Excisions: cut lines from `from` through `to` inclusive (`to: "EOF"` — to the
 * end of file, `"SELF"` — the `from` line alone; `nth` — up to the `nth` `to` line).
 * Each one carries a justification; the list aims to stay short.
 */
const EXCISIONS = {
    "extensions/github-authentication/src/config.ts": [
        {
            // Upstream's client id is the "Visual Studio Code" OAuth App of Microsoft: on GitHub the user would authorize
            // VS Code, not Diode. Diode has its own OAuth App "Diode" (organization `diode-editor`, Device Flow on, no
            // client secret); the PRELUDE declares `Config` with its client id.
            from: "export const Config: IConfig = {",
            to: "};",
        },
    ],
    "extensions/html-language-features/server/src/modes/javascriptLibs.ts": [
        {
            // TypeScript's `lib.*.d.ts` are looked for in `../../node_modules` of the server folder: VS Code's own
            // `extensions/node_modules`, which diode has no counterpart of. The PRELUDE takes the folder of wherever
            // the `typescript` package resolves from the server bundle instead: the repo's `node_modules` in dev, the
            // unpacked `ts-server.bundle` in the binary (the same TypeScript the bundled tsserver runs).
            from: "const TYPESCRIPT_LIB_SOURCE = join(serverFolder, '../../node_modules/typescript/lib');",
            to: "SELF",
        },
    ],
    "src/vs/editor/common/diff/rangeMapping.ts": [
        {
            // The only consumer of the IChange type from legacyLinesDiffComputer.
            // The function has NO callers anywhere in upstream (checked with
            // grep -rn over src/vs), yet it pulls in legacyLinesDiffComputer.ts
            // (691 LOC) and base/common/diff/{diff,diffChange}.ts (1375 LOC) with LcsDiff.
            from: "export function lineRangeMappingFromChange(change: IChange): LineRangeMapping {",
            to: "EOF",
        },
        { from: "import { IChange } from './legacyLinesDiffComputer.js';", to: "SELF" },
    ],
    "src/vs/editor/common/tokens/lineTokens.ts": [
        {
            // Token type at a model position — reads `model.tokenization`
            // (upstream `TokenizationTextModelPart`), but our model is our own
            // (`ITextDocument` + `DocumentTokenStore`); we do the same in
            // `languages/standardTokenType.ts` on top of `LineTokens`.
            from: "export function getStandardTokenTypeAtPosition(model: ITextModel, position: IPosition): StandardTokenType | undefined {",
            to: "}",
        },
        { from: "import { IPosition } from '../core/position.js';", to: "SELF" },
        { from: "import { ITextModel } from '../model.js';", to: "SELF" },
    ],
    "src/vs/editor/common/core/textChange.ts": [
        {
            // Binary serialization of TextChange (`writeSize`/`write`/`read` and
            // their helpers — six methods in a row) — for saving the upstream
            // undo stack to a Uint8Array. Pulls in base/common/buffer.ts (lazy,
            // stream) and core/stringBuilder.ts (platform, TextDecoder). We only
            // need TextChange itself as the PieceTree reverse edit record.
            from: "\tprivate static _writeStringSize(str: string): number {",
            to: "\t}",
            nth: 6,
        },
        { from: "import * as buffer from '../../../base/common/buffer.js';", to: "SELF" },
        { from: "import { decodeUTF16LE } from './stringBuilder.js';", to: "SELF" },
    ],
    "src/vs/editor/common/model/textModelSearch.ts": [
        {
            // Find widget query parsing (string/regex/case) — pulls in
            // strings.createRegExp and escaping. PieceTree receives a ready
            // SearchData; our find widget is still our own.
            from: "export class SearchParams {",
            to: "}",
        },
        {
            // TextModel search (multiline, next/previous) — pulls in all of
            // textModel.ts (we do not vendor upstream TextModel,
            // docs/TODO/VscodeModel.md, branch C). PieceTree only calls
            // Searcher / createFindMatch / isValidMatch, which stay.
            from: "export class TextModelSearch {",
            to: "}",
        },
        { from: "import { TextModel } from './textModel.js';", to: "SELF" },
    ],
};

/**
 * Lines inserted right after the banner. Currently only the mocha globals
 * import (`suite`/`test`) in upstream tests: upstream has them as globals
 * (mocha), we run vitest without globals. The adapter is src/TestUtils/mochaCompat.ts
 * (it also gives the test `this.timeout()`, which the fuzzing cases call).
 */
const PRELUDES = {
    "extensions/github-authentication/src/config.ts": [
        "// diode: see EXCISIONS in scripts/import-vscode-editor.mjs.",
        "export const Config: IConfig = {",
        "\tgitHubClientId: 'Ov23liiJNcIzSUJPHF4M'",
        "};",
    ],
    "extensions/html-language-features/server/src/modes/javascriptLibs.ts": [
        "// diode: see EXCISIONS in scripts/import-vscode-editor.mjs.",
        "import { createRequire } from 'module';",
        "const TYPESCRIPT_LIB_SOURCE = dirname(createRequire(import.meta.url).resolve('typescript'));",
    ],
    "src/vs/editor/test/common/model/pieceTreeTextBuffer/pieceTreeTextBuffer.test.ts": [
        "import { suite, test } from '../../../../../../TestUtils/mochaCompat.ts';",
    ],
    "src/vs/editor/contrib/snippet/test/browser/snippetParser.test.ts": [
        "import { suite, test } from '../../../../../../TestUtils/mochaCompat.ts';",
    ],
    "src/vs/editor/test/common/modes/supports/electricCharacter.test.ts": [
        "import { suite, test } from '../../../../../../TestUtils/mochaCompat.ts';",
    ],
    "src/vs/editor/test/common/modes/supports/onEnter.test.ts": [
        "import { suite, test } from '../../../../../../TestUtils/mochaCompat.ts';",
    ],
    "src/vs/editor/test/common/modes/supports/richEditBrackets.test.ts": [
        "import { suite, test } from '../../../../../../TestUtils/mochaCompat.ts';",
    ],
    "src/vs/base/test/common/filters.test.ts": ["import { suite, test } from '../../../../TestUtils/mochaCompat.ts';"],
    // Upstream builds the extension against `@types/node` 24, where a socket's `data` chunk is a `Buffer`; ours types
    // it `string | Buffer`, and the file can't be edited. The bundle is esbuild's, which never type-checks anyway; the price
    // is that its calls into `vscode` are not checked against our vscode.d.ts either.
    "extensions/debug-auto-launch/src/extension.ts": ["// @ts-nocheck"],
    // Upstream compiles GitHub Authentication against its full vscode.d.ts and the `authIssuers` proposal; ours keeps
    // the members diode does not implement commented out. `flows.ts` passes `ignoreFocusOut` to `showInputBox` (the PAT
    // flow), `github.ts` passes the `authIssuers` option `supportedAuthorizationServers`. The bundle is esbuild's,
    // which never type-checks anyway; the rest of the folder is checked by its tsconfig.json.
    "extensions/github-authentication/src/flows.ts": ["// @ts-nocheck"],
    "extensions/github-authentication/src/github.ts": ["// @ts-nocheck"],
};

/**
 * Symbols the vendored set exports as `interface`/`type`. Under
 * `verbatimModuleSyntax` they must be imported with `import type`, otherwise TS1484.
 *
 * The list comes from `grep '^export (interface|type)'` over the vendored set
 * plus names from our shims. If upstream adds a new type and we miss it,
 * `npm run typecheck` fails loudly.
 */
const TYPE_ONLY = new Set([
    // from the vendored set
    "AnyEdit",
    "AnyReplacement",
    "IDiffAlgorithm",
    "IEditData",
    "ILinesDiffComputer",
    "ILinesDiffComputerOptions",
    "IOffsetRange",
    "IPosition",
    "IRange",
    "ISequence",
    "ISerializedLineRange",
    "ISerializedStringEdit",
    "ISerializedStringReplacement",
    "ISingleEditOperation",
    "ITimeout",
    "SerializedLineEdit",
    "SerializedLineReplacement",
    "ITokenPresentation",
    "IViewLineTokens",
    // snippetParser
    "VariableResolver",
    // filters
    "FuzzyScorer",
    "IFilter",
    "IMatch",
    // from our shims in base/common
    "Comparator",
    "IEquatable",
    "IdleDeadline",
    // from our tokenization shims in editor/common
    "IBackgroundTokenizationStore",
    "IBackgroundTokenizer",
    "ILanguageIdCodec",
    "IModelContentChange",
    "IState",
    "ITextModel",
    "ITokenizationSupport",
    // auto-indent: from the vendored set, languageConfiguration.ts and the registry and cursorCommon shims
    "CharacterPair",
    "CompleteEnterAction",
    "CursorConfiguration",
    "EnterAction",
    "IElectricAction",
    "ILanguageConfigurationService",
    "IVirtualModel",
    "IndentationRule",
    "OnEnterRule",
    "TokenText",
    // PieceTree: from the model.ts and lifecycle.ts shims
    "IDisposable",
    "IInternalModelContentChange",
    "ISingleEditOperationIdentifier",
    "ITextBuffer",
    "ITextBufferBuilder",
    "ITextBufferFactory",
    "ITextSnapshot",
    "IValidEditOperation",
]);

/** Last line of the upstream MIT header — the banner goes right after it. */
const MIT_HEADER_LAST = " *--------------------------------------------------------------------------------------------*/";

function banner(upstreamPath) {
    return [
        `//@diode:vendored microsoft/vscode@${VSCODE_TAG} ${upstreamPath}`,
        "// DO NOT EDIT BY HAND — regenerated by scripts/import-vscode-editor.mjs (see AGENTS.md).",
    ];
}

function applyExcisions(lines, upstreamPath) {
    const specs = EXCISIONS[upstreamPath];
    if (specs === undefined) return lines;
    let out = lines;
    for (const spec of specs) {
        const start = out.findIndex((l) => l === spec.from);
        if (start === -1) {
            throw new Error(`[vendor] excision did not apply in ${upstreamPath}: anchor not found\n  ${spec.from}`);
        }
        const end = spec.to === "EOF" ? out.length - 1 : spec.to === "SELF" ? start : nthIndex(out, start, spec.to, spec.nth ?? 1);
        if (end === -1) {
            throw new Error(`[vendor] excision did not apply in ${upstreamPath}: end anchor not found\n  ${spec.to}`);
        }
        out = [...out.slice(0, start), ...out.slice(end + 1)];
    }
    return out;
}

/** Index of the `nth` (1-based) line equal to `line`, starting at `from`; -1 if none. */
function nthIndex(lines, from, line, nth) {
    let seen = 0;
    for (let i = from; i < lines.length; i++) {
        if (lines[i] === line && ++seen === nth) return i;
    }
    return -1;
}

/**
 * `from './x.js'` → `from './x.ts'` — only in import/export specifiers. Extension code imports without an extension
 * (`from './x'`), Node16 resolution needs it written out.
 */
export function rewriteImportExtensions(lines) {
    return lines.map((l) =>
        l
            .replace(/(\bfrom\s+')([^']+)\.js(')/g, "$1$2.ts$3")
            .replace(/(\bfrom\s+')(\.{1,2}\/[^']+?)(?<!\.ts)(')/g, "$1$2.ts$3"),
    );
}

/** `from '@vscode/extension-telemetry'` → `from '../telemetryReporter.ts'`, relative to the vendored file. */
export function substituteImports(lines, upstreamPath) {
    return lines.map((l) =>
        l.replace(/(\bfrom\s+')([^'.][^']*)(')/g, (whole, head, specifier, tail) => {
            const target = IMPORT_SUBSTITUTES[specifier];
            if (target === undefined) return whole;
            const rel = relative(dirname(upstreamPath), target);
            return `${head}${rel.startsWith(".") ? rel : `./${rel}`}${tail}`;
        }),
    );
}

/**
 * Splits a mixed import into a value part and a type part. Name order within
 * each group is kept; the value import comes first.
 */
function splitTypeImports(lines) {
    const out = [];
    for (const line of lines) {
        const match = /^import\s+\{([^}]*)\}\s+from\s+('[^']+');$/.exec(line);
        if (match === null) {
            out.push(line);
            continue;
        }
        const names = match[1]
            .split(",")
            .map((n) => n.trim())
            .filter((n) => n !== "");
        const types = names.filter((n) => TYPE_ONLY.has(n));
        if (types.length === 0) {
            out.push(line);
            continue;
        }
        const values = names.filter((n) => !TYPE_ONLY.has(n));
        if (values.length > 0) out.push(`import { ${values.join(", ")} } from ${match[2]};`);
        out.push(`import type { ${types.join(", ")} } from ${match[2]};`);
    }
    return out;
}

function insertBanner(lines, upstreamPath) {
    const idx = lines.indexOf(MIT_HEADER_LAST);
    if (idx === -1) throw new Error(`[vendor] MIT header not found in ${upstreamPath}`);
    return [...lines.slice(0, idx + 1), ...banner(upstreamPath), ...(PRELUDES[upstreamPath] ?? []), ...lines.slice(idx + 1)];
}

function transform(text, upstreamPath) {
    let lines = text.replace(/\r\n/g, "\n").split("\n");
    while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
    lines = applyExcisions(lines, upstreamPath);
    lines = rewriteImportExtensions(lines);
    lines = substituteImports(lines, upstreamPath);
    lines = splitTypeImports(lines);
    lines = insertBanner(lines, upstreamPath);
    while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
    return lines.join("\n") + "\n";
}

function withUpstream(fn) {
    const scratch = mkdtempSync(join(tmpdir(), "vscode-editor-"));
    const cloneDir = join(scratch, "vscode");
    const keepClone = process.argv.includes("--keep-clone");
    try {
        console.error(`[vendor] cloning microsoft/vscode@${VSCODE_TAG} (sparse, blobless)`);
        execFileSync("git", ["clone", "--depth", "1", "--filter=blob:none", "--sparse", "--branch", VSCODE_TAG, VSCODE_REPO, cloneDir], {
            stdio: ["ignore", "ignore", "inherit"],
        });
        execFileSync("git", ["-C", cloneDir, "sparse-checkout", "set", "--no-cone", ...SPARSE_PATHS], {
            stdio: ["ignore", "ignore", "inherit"],
        });
        const sha = execFileSync("git", ["-C", cloneDir, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
        return fn(cloneDir, sha);
    } finally {
        if (!keepClone) rmSync(scratch, { recursive: true, force: true });
    }
}

/** All files of the upstream fixture corpus — relative paths, sorted. */
function fixtureFiles(cloneDir) {
    const root = join(cloneDir, FIXTURES_FROM);
    const out = [];
    const walk = (dir) => {
        for (const entry of readdirSync(dir).sort()) {
            const full = join(dir, entry);
            if (statSync(full).isDirectory()) walk(full);
            else if (!FIXTURE_SKIP.has(entry)) out.push(relative(root, full));
        }
    };
    walk(root);
    return out;
}

/** `[repo path, expected content]` of every vendored manifest file. */
function manifestFiles(cloneDir) {
    return MANIFESTS.flatMap((dir) => {
        const manifest = JSON.parse(readFileSync(join(cloneDir, dir, "package.json"), "utf8"));
        return [
            [`${dir}/package.json`, `${JSON.stringify(builtinManifest(manifest), null, 2)}\n`],
            [`${dir}/package.nls.json`, readFileSync(join(cloneDir, dir, "package.nls.json"), "utf8")],
        ];
    });
}

function regen() {
    withUpstream((cloneDir, sha) => {
        for (const upstreamPath of FILES) {
            const source = readFileSync(join(cloneDir, upstreamPath), "utf8");
            const target = join(repoRoot, upstreamPath);
            mkdirSync(dirname(target), { recursive: true });
            writeFileSync(target, transform(source, upstreamPath));
        }
        console.error(`[vendor] imported files: ${FILES.length}`);

        for (const path of AS_IS) {
            mkdirSync(dirname(join(repoRoot, path)), { recursive: true });
            cpSync(join(cloneDir, path), join(repoRoot, path));
        }

        for (const [path, content] of manifestFiles(cloneDir)) writeFileSync(join(repoRoot, path), content);
        console.error(`[vendor] imported manifests: ${MANIFESTS.length}`);

        const fixtureTarget = join(repoRoot, FIXTURES_TO);
        rmSync(fixtureTarget, { recursive: true, force: true });
        const fixtures = fixtureFiles(cloneDir);
        for (const rel of fixtures) {
            const to = join(fixtureTarget, rel);
            mkdirSync(dirname(to), { recursive: true });
            cpSync(join(cloneDir, FIXTURES_FROM, rel), to);
        }
        console.error(`[vendor] imported fixtures: ${fixtures.length} file(s) → ${FIXTURES_TO}`);
        console.error(`[vendor] upstream ${VSCODE_TAG} ${sha}`);
    });
}

function check() {
    withUpstream((cloneDir, sha) => {
        const problems = [];

        for (const upstreamPath of FILES) {
            const want = transform(readFileSync(join(cloneDir, upstreamPath), "utf8"), upstreamPath);
            const target = join(repoRoot, upstreamPath);
            if (!existsSync(target)) {
                problems.push(`missing: ${upstreamPath}`);
                continue;
            }
            const got = readFileSync(target, "utf8");
            if (got === want) continue;
            const gotLines = got.split("\n");
            const wantLines = want.split("\n");
            const at = gotLines.findIndex((l, i) => l !== wantLines[i]);
            problems.push(
                `drift: ${upstreamPath}:${at + 1}\n    file:     ${JSON.stringify(gotLines[at])}\n    upstream: ${JSON.stringify(wantLines[at])}`,
            );
        }

        for (const path of AS_IS) {
            const target = join(repoRoot, path);
            if (!existsSync(target)) problems.push(`missing: ${path}`);
            else if (!readFileSync(target).equals(readFileSync(join(cloneDir, path)))) problems.push(`drift: ${path}`);
        }

        for (const [path, want] of manifestFiles(cloneDir)) {
            const target = join(repoRoot, path);
            if (!existsSync(target)) problems.push(`missing: ${path}`);
            else if (readFileSync(target, "utf8") !== want) problems.push(`drift: ${path}`);
        }

        const fixtures = fixtureFiles(cloneDir);
        for (const rel of fixtures) {
            const target = join(repoRoot, FIXTURES_TO, rel);
            if (!existsSync(target)) {
                problems.push(`missing fixture: ${FIXTURES_TO}/${rel}`);
                continue;
            }
            if (!readFileSync(target).equals(readFileSync(join(cloneDir, FIXTURES_FROM, rel)))) {
                problems.push(`fixture drift: ${FIXTURES_TO}/${rel}`);
            }
        }

        if (problems.length === 0) {
            console.error(`[vendor] --check OK: ${FILES.length} file(s) + ${fixtures.length} fixture(s) match upstream @ ${VSCODE_TAG} ${sha}`);
            return;
        }
        console.error(`[vendor] --check FAIL (${problems.length}):`);
        for (const p of problems.slice(0, 20)) console.error(`  ${p}`);
        process.exit(1);
    });
}

if (import.meta.url === `file://${process.argv[1]}`) {
    if (process.argv.includes("--check")) check();
    else regen();
}
