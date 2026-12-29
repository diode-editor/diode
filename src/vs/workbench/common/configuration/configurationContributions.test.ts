import { describe, expect, it } from "vitest";

import type { ConfigurationScope } from "../../../platform/configuration/common/configurationRegistry.ts";
import { ConfigurationRegistry } from "../../../platform/configuration/common/configurationRegistry.ts";

import { CONFIGURATION_CONTRIBUTIONS } from "./configurationContributions.ts";

/**
 * Nothing reads `scope` yet (docs/TODO/MultiRoot.md, M6): this table is the only place that records
 * whether a key may be set per folder. Scopes match upstream (no `scope` there means `window`);
 * our keys with no upstream counterpart follow their family.
 * - `terminal.tier`, `keyboard.platform`, `terminal.capabilities`, `terminal.modes` —
 *   `machine`: properties of the machine's terminal (`keyboard.platform` is set because of ssh from another OS);
 * - `terminal.customModes` — `window`: it declares modes for `when` clauses, and a project may
 *   reasonably define its own.
 */
const EXPECTED_SCOPES: Readonly<Record<string, ConfigurationScope>> = {
    "workbench.colorTheme": "window",
    "workbench.preferredDarkColorTheme": "window",
    "workbench.preferredLightColorTheme": "window",
    "window.autoDetectColorScheme": "window",
    "window.confirmSaveUntitledWorkspace": "window",
    "workbench.colorCustomizations": "window",
    "workbench.editor.enablePreview": "window",
    "workbench.editor.autoLockGroups": "window",
    "workbench.editor.closeOnFileDelete": "window",
    "workbench.editor.decorations.badges": "window",
    "workbench.editor.decorations.colors": "window",
    "workbench.editor.editorActionsLocation": "window",
    "workbench.tree.expandMode": "window",
    "workbench.tree.renderIndentGuides": "window",
    "workbench.list.openMode": "window",
    "workbench.hover.delay": "window",
    "workbench.sash.hoverDelay": "window",
    "workbench.secondarySideBar.defaultVisibility": "window",

    "editor.tabSize": "language-overridable",
    "editor.insertSpaces": "language-overridable",
    "editor.detectIndentation": "language-overridable",
    "editor.autoIndent": "language-overridable",
    "editor.cursorStyle": "language-overridable",
    "editor.cursorBlinking": "language-overridable",
    "editor.cursorSurroundingLines": "language-overridable",
    "editor.emptySelectionClipboard": "language-overridable",
    "editor.foldingMaximumRegions": "language-overridable",
    "editor.colorDecorators": "language-overridable",
    "editor.defaultColorDecorators": "language-overridable",
    "editor.defaultFormatter": "language-overridable",
    "editor.colorDecoratorsLimit": "language-overridable",
    "editor.codeLens": "language-overridable",
    "editor.inlayHints.enabled": "language-overridable",
    "editor.inlayHints.padding": "language-overridable",
    "editor.inlayHints.maximumLength": "language-overridable",
    "diode.editor.inlayHints.fontStyle": "language-overridable",
    "editor.contextmenu": "language-overridable",
    "editor.wordSeparators": "language-overridable",
    "editor.wordWrap": "language-overridable",
    "editor.wordWrapColumn": "language-overridable",
    "editor.largeFileOptimizations": "language-overridable",
    "editor.largeFileSizeThreshold": "language-overridable",
    "editor.largeFileLineCountThreshold": "language-overridable",
    "editor.formatOnSave": "language-overridable",
    "editor.inlineSuggest.enabled": "language-overridable",
    "editor.inlineSuggest.delay": "language-overridable",
    "editor.inlineSuggest.requestTimeout": "language-overridable",
    "editor.inlineSuggest.suppressSuggestions": "language-overridable",
    "editor.inlineSuggest.suppressInSnippetMode": "language-overridable",
    "editor.quickSuggestions": "language-overridable",
    "editor.quickSuggestionsDelay": "language-overridable",
    "editor.acceptSuggestionOnCommitCharacter": "language-overridable",
    "editor.suggest.insertMode": "language-overridable",
    "editor.suggest.filterGraceful": "language-overridable",
    "editor.suggest.matchOnWordStartOnly": "language-overridable",
    "editor.suggest.snippetsPreventQuickSuggestions": "language-overridable",
    "editor.snippetSuggestions": "language-overridable",
    "editor.snippets.codeActions.enabled": "language-overridable",
    "editor.tabCompletion": "language-overridable",
    "editor.suggest.showSnippets": "language-overridable",
    "editor.suggestOnTriggerCharacters": "language-overridable",
    "editor.wordBasedSuggestions": "language-overridable",
    "editor.occurrencesHighlight": "language-overridable",
    "editor.occurrencesHighlightDelay": "language-overridable",
    "editor.linkedEditing": "language-overridable",
    "editor.pasteAs.enabled": "language-overridable",
    "editor.pasteAs.preferences": "language-overridable",
    "editor.formatOnType": "language-overridable",
    "editor.links": "language-overridable",
    "editor.scrollbarMarkers": "language-overridable",
    "editor.semanticHighlighting.enabled": "language-overridable",
    "editor.smartSelect.selectLeadingAndTrailingWhitespace": "language-overridable",
    "editor.smartSelect.selectSubwords": "language-overridable",
    "editor.codeActionsOnSave": "language-overridable",
    "editor.gotoLocation.multipleDefinitions": "language-overridable",
    "editor.gotoLocation.multipleTypeDefinitions": "language-overridable",
    "editor.gotoLocation.multipleDeclarations": "language-overridable",
    "editor.gotoLocation.multipleImplementations": "language-overridable",
    "editor.gotoLocation.multipleReferences": "language-overridable",
    "editor.gotoLocation.alternativeDefinitionCommand": "language-overridable",
    "editor.gotoLocation.alternativeTypeDefinitionCommand": "language-overridable",
    "editor.gotoLocation.alternativeDeclarationCommand": "language-overridable",
    "editor.gotoLocation.alternativeImplementationCommand": "language-overridable",
    "editor.gotoLocation.alternativeReferenceCommand": "language-overridable",

    "explorer.confirmDelete": "window",
    "explorer.confirmUndo": "window",
    "explorer.openEditors.visible": "window",
    "explorer.openEditors.minVisible": "window",
    "explorer.openEditors.sortOrder": "window",
    "explorer.autoReveal": "window",
    "explorer.compactFolders": "window",
    "explorer.decorations.colors": "window",
    "explorer.decorations.badges": "window",

    "files.autoSave": "language-overridable",
    "files.trimTrailingWhitespace": "language-overridable",
    "files.trimTrailingWhitespaceInRegexAndStrings": "language-overridable",
    "files.insertFinalNewline": "language-overridable",
    "files.trimFinalNewlines": "language-overridable",
    "files.encoding": "language-overridable",
    "files.autoGuessEncoding": "language-overridable",
    "files.candidateGuessEncodings": "language-overridable",
    "files.enableTrash": "window",
    "files.participants.timeout": "window",
    "files.refactoring.autoSave": "window",
    "files.exclude": "resource",
    "files.watcherExclude": "resource",
    "files.watcherInclude": "resource",

    "search.exclude": "resource",
    "search.quickOpen.history.filterSortOrder": "window",
    "search.quickOpen.includeHistory": "window",
    "search.quickOpen.includeSymbols": "window",
    "search.followSymlinks": "resource",
    "search.useIgnoreFiles": "resource",
    "search.useGlobalIgnoreFiles": "resource",
    "search.useParentIgnoreFiles": "resource",

    "scm.graph.pageSize": "resource",

    "terminal.tier": "machine",
    "keyboard.platform": "machine",
    // The font of the terminal Diode runs in, like `terminal.integrated.colorSource`.
    "diode.icons.nerdFont": "application",
    "terminal.capabilities": "machine",
    "terminal.modes": "machine",
    "terminal.customModes": "window",
    "terminal.integrated.tabs.enabled": "window",
    "terminal.integrated.tabs.hideCondition": "window",
    "terminal.integrated.tabs.showActiveTerminal": "window",
    "terminal.integrated.tabs.location": "window",
    "terminal.integrated.tabs.focusMode": "window",
    "terminal.integrated.hideOnLastClosed": "window",
    "terminal.integrated.enableFileLinks": "window",
    "terminal.integrated.copyOnSelection": "window",
    "terminal.integrated.wordSeparators": "window",
    "terminal.integrated.defaultLocation": "window",
    "terminal.integrated.sendKeybindingsToShell": "window",
    "terminal.integrated.commandsToSkipShell": "window",
    "terminal.integrated.allowChords": "window",
    "terminal.integrated.allowMnemonics": "window",
    "terminal.integrated.enableKittyKeyboardProtocol": "window",
    "terminal.integrated.shellIntegration.enabled": "window",
    "terminal.integrated.shellIntegration.environmentReporting": "window",
    "terminal.integrated.shellIntegration.timeout": "window",
    // There is one host terminal per process, not per window or folder.
    "terminal.integrated.colorSource": "application",

    "task.autoDetect": "window",
    "testing.alwaysRevealTestOnStateChange": "window",
    "testing.automaticallyOpenTestResults": "window",
    "testing.defaultGutterClickAction": "window",
    "testing.followRunningTest": "window",
    "debug.internalConsoleOptions": "window",
    "debug.console.closeOnEnd": "window",
    "debug.console.collapseIdenticalLines": "window",
    "debug.console.maximumLines": "window",
    "debug.console.fontSize": "window",
    "debug.console.fontFamily": "window",
    "debug.console.lineHeight": "window",
    "debug.console.wordWrap": "window",
    "debug.console.historySuggestions": "window",
    "debug.console.acceptSuggestionOnEnter": "window",
    launch: "window",
    "debug.onTaskErrors": "window",
    "debug.saveBeforeStart": "language-overridable",
    "debug.confirmOnExit": "window",
    "debug.hideLauncherWhileDebugging": "window",
    "debug.hideSlowPreLaunchWarning": "window",
    "debug.terminal.clearBeforeReusing": "window",
    "debug.showVariableTypes": "window",
    "debug.allowBreakpointsEverywhere": "window",
    "debug.gutterMiddleClickAction": "window",
    "debug.focusEditorOnBreak": "window",
    "debug.showBreakpointsInOverviewRuler": "window",
    "debug.showInlineBreakpointCandidates": "window",
    "debug.inlineValues": "window",
    "debug.breakpointsView.presentation": "window",
    "debug.openDebug": "window",
    "debug.autoExpandLazyVariables": "window",
    "debug.openExplorerOnEnd": "window",
    "debug.closeReadonlyTabsOnEnd": "window",
    "debug.focusWindowOnBreak": "window",
    "debug.disassemblyView.showSourceCode": "window",
    "debug.toolBarLocation": "window",
    "debug.showInStatusBar": "window",
    "debug.showSubSessionsInToolBar": "window",
    "debug.enableStatusBarColor": "window",
    "testing.gutterEnabled": "window",
    "testing.resultsView.layout": "window",
    "testing.saveBeforeTest": "window",
    "testing.showAllMessages": "window",
    "task.slowProviderWarning": "window",
    "task.quickOpen.detail": "window",
    "task.quickOpen.skip": "window",
    "task.saveBeforeRun": "window",
    "task.verboseLogging": "window",
    "extensions.confirmedUriHandlerExtensionIds": "application",
    "extensions.autoUpdate": "application",
    "extensions.autoUpdateDelay": "application",
    "extensions.autoCheckUpdates": "application",
};

const registered = new ConfigurationRegistry(CONFIGURATION_CONTRIBUTIONS).getConfigurationProperties();

describe("CONFIGURATION_CONTRIBUTIONS: scope of every key", () => {
    // A new key without an entry here fails the test, so "can this be set per folder?" is decided when the key is added.
    it("the expectation table covers exactly the registered keys", () => {
        expect([...registered.keys()].sort()).toEqual(Object.keys(EXPECTED_SCOPES).sort());
    });

    it.each(Object.entries(EXPECTED_SCOPES))("%s → %s", (key, scope) => {
        expect(registered.get(key)?.scope).toBe(scope);
    });

    // Catches a typo like "resources" even if the table above is updated together with the registration.
    it("all scopes come from the declared set", () => {
        const allowed: readonly ConfigurationScope[] = [
            "application",
            "machine",
            "window",
            "resource",
            "language-overridable",
        ];
        for (const [key, schema] of registered) {
            expect(allowed, key).toContain(schema.scope);
        }
    });
});
