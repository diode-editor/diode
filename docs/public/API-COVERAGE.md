# Readiness matrix: VS Code extension API

**Diode's end goal is full support for the VS Code extension API wherever it makes sense in a
terminal.** What inherently needs a browser (webview and the surfaces built on it) will never be
supported, and the matrix says so instead of staying silent. The ecosystem's language support (LSP,
grammars, themes, snippets, formatters) does not go through webview: it lives in the regular
extension API, which is what this page is about.

API version: **1.127.0**. The matrix is maintained by hand and updated in the same pull request
that changes the API surface, so every status here matches the build. A separate table covers
[activation events](#activation-events-activationevents): they are declared in `package.json`,
not in `vscode.d.ts`, yet they decide whether an extension starts at all.

## Legend

| status | meaning |
| --- | --- |
| ✅ | supported: declared in Diode's `vscode.d.ts`, covered by tests |
| 🟡 | partial: declared, the members or options named in the comment are stubs |
| 🕐 | planned: not declared yet; a call fails at compile time, at runtime it is accepted as a no-op where noted |
| ⛔ | not supported by design: requires a browser or a GUI |

## Summary

The **N/M** counter is how many members of a namespace are *declared and callable* out of those in
upstream 1.127.0 (overloads count as one). It counts the surface, not what works: `vscode.lm` is
7/7 while Diode has no language models at all. The status and the comment of each row say what really
works. The ⛔ surfaces live inside `window`, see [the ceiling](#not-supported-by-design).

| surface | status | members |
| --- | :-: | --- |
| [`vscode.languages`](#vscodelanguages) | 🟡 | 37/40 |
| [`vscode.workspace`](#vscodeworkspace) | 🟡 | 34/45 |
| [`vscode.window`](#vscodewindow) | 🟡 | 44/57 |
| [`vscode.commands`](#vscodecommands) | 🟡 | 4/4 |
| [`vscode.extensions`](#vscodeextensions) | ✅ | 3/3 |
| [`vscode.l10n`](#vscodel10n) | 🟡 | 3/3 |
| [`vscode.env`](#vscodeenv) | 🟡 | 19/21 |
| [`vscode.tasks`](#vscodetasks) | 🟡 | 8/8 |
| [`vscode.authentication`](#vscodeauthentication) | ✅ | 4/4 |
| [`vscode.comments`](#vscodecomments) | 🟡 | 1/1 |
| [`vscode.debug`](#vscodedebug) | ✅ | 18/18 |
| [`vscode.tests`](#vscodetests) | 🟡 | 1/1 |
| [`vscode.lm`](#vscodelm) | 🟡 | 7/7 |
| [`vscode.scm`](#namespaces-not-yet-exposed) | 🕐 | 0/2 |
| [`vscode.notebooks`](#namespaces-not-yet-exposed) | 🕐 | 0/3 |
| [`vscode.chat`](#namespaces-not-yet-exposed) | 🕐 | 0/1 |
| [types and classes](#types-with-a-partial-surface) | — | 412/508 |
| [activation events](#activation-events-activationevents) | 🟡 | 14/32 |

## vscode.languages

🟡 **37/40.** The LSP-level language stack is in place, every declared provider is called by the
editor; drag-and-drop and paste edits are not declared, and some providers are partial (see the rows).

| member | status | comment |
| --- | :-: | --- |
| `createDiagnosticCollection` | 🟡 | squiggles and the Problems panel; `relatedInformation` is not shown; markers of a dead extension host stay until it restarts |
| `getDiagnostics`, `onDidChangeDiagnostics` | ✅ | all collections of the extension host plus the editor's own markers (settings, tasks); the event coalesces changes over 50 ms. Deviations: editor markers that existed before the extension host started arrive as an initial batch; removal of an editor marker is reported even when the resource still has markers of its own |
| `registerCompletionItemProvider` | 🟡 | trigger characters, resolve (documentation, auto-import); a deprecated item is struck through, a `preselect` item is selected on open; a `Color` item whose label, detail or documentation edge is a color shows a square of it in place of the icon; an item without a `range` replaces the language's word at the cursor (`os.pa` filters by `pa`), as in VS Code. An item whose `insertText` is a `SnippetString` goes in as a snippet, as `TextEditor.insertSnippet` does: tab stops, mirrors, choices and variables, at every caret, with the item's `additionalTextEdits` in the same undo step (`$CLIPBOARD` stays empty when a commit character accepts the item); accepted inside a tab stop of a snippet session, it nests into that session, as in VS Code: Tab walks its tab stops and its `$0`, then the outer ones, Shift+Tab goes back across, and undo takes it back with the session on that tab stop again; `editor.suggest.snippetsPreventQuickSuggestions`; an item of kind `Snippet` is hidden by `editor.snippetSuggestions: "none"` and `editor.suggest.showSnippets: false`, and sorted above or below the rest by `top`/`bottom`, as the snippets of `contributes.snippets` are |
| `registerDefinitionProvider` | ✅ | |
| `registerImplementationProvider` | ✅ | Go to Implementations (Ctrl+F12): one target is a jump, several go to the References panel per `editor.gotoLocation.multipleImplementations` |
| `registerTypeDefinitionProvider` | ✅ | Go to Type Definition (Command Palette, editor context menu, no default key): one target is a jump, several go to the References panel per `editor.gotoLocation.multipleTypeDefinitions` |
| `registerDeclarationProvider` | ✅ | Go to Declaration (Command Palette, editor context menu, no default key): one target is a jump, several go to the References panel per `editor.gotoLocation.multipleDeclarations` |
| `registerDocumentSymbolProvider` | ✅ | Go to Symbol in Editor (Ctrl+Shift+O, `@` and `@:` in Quick Open) with live preview; the first provider with a non-empty answer wins, `metaData` is accepted and ignored; no Outline view or breadcrumbs yet |
| `registerHoverProvider` | ✅ | multiple providers are concatenated, below the diagnostics under the caret; `supportHtml` is not rendered |
| `registerReferenceProvider` | ✅ | |
| `registerRenameProvider` | ✅ | `prepareRename` (both response forms), edits across all affected files as one undo step; the new name is asked for in an input box, there is no inline rename widget |
| `registerSignatureHelpProvider` | ✅ | both registration overloads |
| `registerDocumentFormattingEditProvider` | ✅ | `editor.defaultFormatter` picks the provider; without it the first one formats instead of asking, and there is no Format Document With picker |
| `registerDocumentRangeFormattingEditProvider` | ✅ | the multi-range `provideDocumentRangesFormattingEdits` is not active |
| `registerCodeActionsProvider` | ✅ | quickfix, organize imports, fix all; `CodeAction.disabled` as in VS Code (hidden from Quick Fix, auto-apply names the reason); Quick Fix asks with the exact selection and, with no quick fix there, at the nearest diagnostic on the line; there is no lightbulb indicator |
| `registerFoldingRangeProvider` | ✅ | |
| `registerSelectionRangeProvider` | ✅ | Expand/Shrink Selection; provider steps are merged with the built-in ones (word, subword, line, document); `vscode.executeSelectionRangeProvider` is not exposed |
| `registerColorProvider` | ✅ | a square of the color before every range the provider returns, as for the built-in color detector; `editor.defaultColorDecorators`: in `auto` an answer with colors silences the built-in detector, an empty answer or a failure leaves the document to it (VS Code silences it by the mere registration); `always` shows both. A channel outside 0..1 is clamped, a NaN color is dropped. No color picker; `provideColorPresentations` is not called |
| `registerDocumentSemanticTokensProvider` | ✅ | semantic highlighting on top of TextMate: deltas, `onDidChangeSemanticTokens`, theme `semanticTokenColors` with fallback to TextMate scopes, `contributes.semanticToken*`, `editor.semanticHighlighting.enabled`; `editor.semanticTokenColorCustomizations` is not supported |
| `registerDocumentRangeSemanticTokensProvider` | ✅ | used for the visible range while full document tokens are not yet available |
| `createLanguageStatusItem` | 🟡 | items matching the active editor show as one Language Status segment left of the language in the status bar (the glyph follows the highest severity, a spinner while any item is busy); clicking it opens a quick pick of the items instead of VS Code's hover, choosing one runs its `command`. Not supported: pinning items as their own segments, `accessibilityInformation` |
| `match` | ✅ | works at runtime (selector scoring); not declared in `vscode.d.ts` yet |
| `registerInlayHintsProvider` | 🟡 | hints are drawn inline, answers of several providers are merged, `onDidChangeInlayHints` asks again, `editor.inlayHints.*` and a toggle command apply. Without resolve: `resolveInlayHint` is not called, and `tooltip`, `textEdits` and the `location` and `command` of label parts have no effect, as a hint has no hover or click yet |
| `registerDocumentHighlightProvider` | ✅ | occurrences of the symbol under the cursor, read and write in their own colors, textual fallback without a provider or when it declines; `multiFile` behaves like `singleFile`; highlight borders are not drawn |
| `registerCodeLensProvider` | 🟡 | lenses are drawn as rows above their lines, answers of several providers are merged, `resolveCodeLens` runs for visible lenses, `onDidChangeCodeLenses` asks again, `editor.codeLens` and `codelens.showLensesInCurrentLine` apply. A click runs the command with the extension's original arguments. `editor.action.showReferences` opens the References view instead of a peek. `command.tooltip` is not shown |
| `registerCallHierarchyProvider` | ✅ | Show Call Hierarchy (Shift+Alt+H, editor context menu): a tree in the References panel with lazy expansion, a direction toggle and go to location |
| `registerEvaluatableExpressionProvider` | ✅ | the debug hover (**Debug: Show Hover**, Ctrl+K Ctrl+I while debugging) evaluates the provider's expression, or the text of its range, in the focused frame; the first provider with an answer wins, and with no answer there is no debug hover. The range is not highlighted |
| `registerLinkedEditingRangeProvider` | ✅ | a change in one range is mirrored into the others, in one undo step, and the ranges are highlighted while `editor.linkedEditing` is on or after `editor.action.linkedEditing`; `LinkedEditingRanges.wordPattern` and the language's `wordPattern` end the link on text they do not match |
| `registerTypeHierarchyProvider` | ✅ | Show Type Hierarchy (editor context menu, palette): a tree in the References panel with lazy expansion, a direction toggle and go to the type's declaration |
| `registerOnTypeFormattingEditProvider` | ✅ | with `editor.formatOnType` on, a trigger character of the first provider (Enter included) formats after typing, as a separate undo step; skipped with several cursors or a selection, dropped when the text at or above the caret's line changes first |
| `registerWorkspaceSymbolProvider` | ✅ | Go to Symbol in Workspace (Ctrl+T, `#` in Quick Open), `resolveWorkspaceSymbol` on open; symbols join Quick Open results with `search.quickOpen.includeSymbols`; no Open to Side |
| `registerDocumentLinkProvider` | ✅ | links are underlined with those of the built-in `http(s)`/`file` detector (where they meet, the provider's win); Ctrl+click and **Open Link** open them: `http(s)` and `mailto` outside, `file:` with `#L10` in the editor, `command:` runs the command. `resolveDocumentLink` is called when a link without a target is opened. `DocumentLink.tooltip` is kept but not shown (no mouse hover); `editor.links` turns everything off |
| `registerInlineValuesProvider` | ✅ | while the debugger is stopped in a file of the provider's language, the provider is asked for the visible lines and a screen above and below (again after a step, a scroll or an edit); `InlineValueText` is shown as is, `InlineValueVariableLookup` and `InlineValueEvaluatableExpression` as `name = value` from the focused frame, the values of a line joined by their columns after the line's end, as with `debug.inlineValues` (`auto`: only with a provider). Several providers are merged, a failing one costs only its own values. `onDidChangeInlineValues` is accepted and, as in VS Code, asks nothing again. No hover over a value |
| `registerInlineCompletionItemProvider` | 🟡 | ghost text in gray italics after the caret and inside the line (multi-line ones push the lines below), asked again on an edit after `editor.inlineSuggest.delay`, Tab accepts, Escape dismisses, **Trigger Inline Suggestion** (Alt+\\) asks by hand; an item whose `insertText` is a `SnippetString` shows its text without the placeholder syntax and goes in as a snippet with tab stops, as `TextEditor.insertSnippet` does; while a snippet session lasts no inline suggestion is asked for (`editor.inlineSuggest.suppressInSnippetMode`); a stale request is cancelled through its token, `editor.inlineSuggest.requestTimeout` bounds the wait. Not supported: `InlineCompletionItem.command` (not run after accepting), `InlineCompletionContext.selectedCompletionInfo` (always `undefined`) |
| `setLanguageConfiguration` | 🟡 | `wordPattern` (for `TextDocument.getWordRangeAtPosition` and linked editing; not passed to the editor's word selection and completion boundaries), `comments`, `brackets`, `autoClosingPairs`, `onEnterRules` (layered over `language-configuration.json`: a set section replaces the file's, the latest layer wins, dispose removes it). Not applied: `indentationRules`, `LineCommentRule.noIndent`, `notIn: RegEx/Other`, the deprecated `__electricCharacterSupport`/`__characterPairSupport` |
| `getLanguages`, `setTextDocumentLanguage` | ✅ | The language set on a document without a tab is applied when it gets one. |
| `registerDocumentDropEditProvider`, `registerDocumentPasteEditProvider` | 🕐 | not declared. The `DocumentDropOrPasteEditKind` class is: extensions build kinds at load time. Both register functions are accepted at runtime as a no-op (nothing can be dropped into the editor yet, a paste goes in as plain text): Volar's clients (MDX) and Tinymist call them without checking |

## vscode.workspace

🟡 **34/45.** Documents, configuration, saving and its events, file watchers, disk access, file
search by glob and bulk `applyEdit` (including closed files and file operations) work; the notebook
surface does not.

| member | status | comment |
| --- | :-: | --- |
| `workspaceFolders`, `name` | ✅ | |
| `textDocuments`, `openTextDocument` | ✅ | a file opens as a live model without a tab, under its normalized path as in VS Code (`/ws//a.ts` and `/ws/./a.ts` are the document `/ws/a.ts`; `showTextDocument` and `vscode.open` of such a uri show its tab), listed in `textDocuments`: an edit makes it dirty and leaves the disk alone, `save` writes it, and it stays dirty until saved or reverted; a clean one is released after 3 minutes or beyond 50 documents / 80 MB, as in VS Code. `{ encoding }` rereads the live model in that encoding, as VS Code does: the same document, its `encoding` is the name given (`cp1252` stays `cp1252`, an unknown one is UTF-8), the editor's status bar shows it, a later reload from disk keeps it, and a dirty document refuses with VS Code's message. Deviation: a document above the sync limit is a one-off decoded read. `openTextDocument({ content, language })` creates an untitled buffer; `openTextDocument(untitled:-uri)` opens a dirty buffer under exactly that uri (absolute, relative, with a host), an existing file is refused as upstream, and an explicit encoding changes an open untitled document. A save writes to the path of an absolute uri and closes the untitled document. Deviation: a relative uri or one with a host has no path to write to, so Ctrl+S and `TextDocument.save` ask through Save As, where upstream writes to `/new.txt`. A file that appeared after the open is not overwritten without asking: `TextDocument.save` gives `false` instead of showing upstream's question |
| `onDidOpen/onDidClose/onDidChangeTextDocument` | ✅ | `reason`: `Undo`/`Redo` for edits from the undo stack |
| `onWillSaveTextDocument`, `onDidSaveTextDocument` | ✅ | composed with `codeActionsOnSave` and `formatOnSave` |
| `getConfiguration`, `onDidChangeConfiguration` | ✅ | layers default → user → workspace → folder; workspace settings live in `.diode/settings.json` (VS Code: `.vscode/settings.json`), a `.code-workspace` file's `settings` block is the workspace layer with `.diode/settings.json` of the folder on top; `inspect()` reports the layers. `update()` as in VS Code: targets, `undefined` removes the key, the new value is visible to `get()` when the promise resolves; refusals (unregistered key, empty window, `application`/`machine` scope into the workspace) reject with VS Code's messages. The returned object is frozen, as in VS Code: assigning a field throws in strict code. The `tasks` section is the folder's `.diode/tasks.json`, as VS Code's `.vscode/tasks.json`: `get('tasks')` reads it, `update('tasks.<x>', …)` writes it (`Global` writes the profile's `tasks.json`), an edit on disk fires `onDidChangeConfiguration`. `get('[lang]')` is the language section merged across layers, keyed by setting ids (`{ "editor.tabSize": 2 }`), `configurationDefaults` of extensions included. Deviations: `overrideInLanguage` (writing a language section) is rejected; in `get('[lang]')` a key no setting is registered for and whose object value has name-like keys comes out split into its fields, and a combined `[a][b]` section is read only through each of its languages; in a `.code-workspace` window `Workspace` writes `tasks` and `launch` to the folder's `.diode/tasks.json` and `.diode/launch.json`, not to the workspace file; `mcp` is not a standalone section. The `launch` section is the folder's `.diode/launch.json` (VS Code: `.vscode/launch.json`) and the `launch` block of a `.code-workspace` file |
| `asRelativePath` | ✅ | |
| `applyEdit` | 🟡 | by the time it resolves the document already reflects the edit and `isDirty`. A document in the large-file mode (read-only, not synced) refuses the edit with `false`. Deleting a file drops its unsaved edits, so no later save brings it back. Text edits go through the model and leave it dirty, with or without a tab; `metadata.isRefactoring` across more than one resource saves per `files.refactoring.autoSave`. `TextEdit.setEndOfLine` works. A `SnippetTextEdit` for the file of the active editor starts a snippet session there, as in VS Code: all edits of that file go in as one snippet (plain ones literally), Tab walks the tab stops, `keepWhitespace` turns off the indentation fix; the same goes for the edits of a code action. In any other file (a background tab, a closed file) the snippet goes in as its text. Of the snippet variables only the file ones resolve there, and a snippet session already running ends and the new one starts, as in VS Code. `createFile`/`deleteFile`/`renameFile` with `overwrite`/`ignoreIfExists`/`ignoreIfNotExists` and binary `contents` run in insertion order; a file operation ends a batch of text edits, and later edits see the text after it; unsaved edits travel with a rename. One undo step per affected open file; all-or-nothing (a read-only resource, an unreadable file, a name collision or overlapping edits reject the whole edit with `false`). Deviations: file operations on virtual files are refused; `recursive` on `deleteFile` is ignored (deletion is always recursive, to the trash); `WorkspaceEditEntryMetadata` is dropped (no preview mode); `contents` given as `DataTransferFile` is ignored |
| `createFileSystemWatcher` | ✅ | `RelativePattern`, `ignore*Events`, excludes from `files.watcherExclude`. A `RelativePattern` on the scheme of a `registerFileSystemProvider` provider calls its `watch` (recursive for a pattern with `**` or `/`, which then gets `files.watcherExclude` as `excludes`) and delivers its `onDidChangeFile` events that match the pattern; `dispose` releases the provider's watch |
| `fs` | 🟡 | the whole `FileSystem` surface on the `file` scheme and on the scheme of any `registerFileSystemProvider` provider, as in VS Code: `createDirectory` and `writeFile` create missing parent folders, writes to one resource reach the provider in call order, `readDirectory` returns a copy, `copy` uses the provider's `copy` or walks the folder when it has none, `rename`/`copy` across schemes (`file` ↔ a provider, one provider ↔ another) copy and then delete the source; writes into a read-only scheme give `NoPermissions`, copying out of one works. Errors are `FileSystemError` with VS Code's codes (`FileNotFound`, `FileExists`, `FileNotADirectory`, `FileIsADirectory`, `NoPermissions`, `Unavailable`; a provider's other errors are `Unknown`). Deviations: `useTrash` on `delete` is ignored on `file` and refused on a provider scheme (as in VS Code, extension providers have no trash); a scheme whose provider is not registered yet is `Unavailable` at once, without activating `onFileSystem:<scheme>`; paths are compared case-sensitively whatever `isCaseSensitive` says; `isWritableFileSystem` is `true` for `file`, the provider's `isReadonly` for its scheme, `undefined` for an unknown scheme |
| `registerFileSystemProvider` | 🟡 | `watch`/`stat`/`readFile`/`writeFile`/`onDidChangeFile` and `isReadonly`. A writable provider's resource as a side of a diff (`vscode.diff`) is a live document: editable, saved through the provider (with save events), re-read on `onDidChangeFile`. Deviations: such a resource opens only as a side of a diff, not as a regular tab; `openTextDocument` on a provider scheme returns the document without opening it; the editor itself never calls `watch`, `readDirectory`, `createDirectory`, `delete`, `rename`, `copy` (they serve `workspace.fs`, see `fs`; `WorkspaceEdit` file operations on a provider scheme are refused); `isCaseSensitive` is ignored; a provider without `writeFile` is treated as read-only |
| `findFiles` | 🟡 | both forms of `GlobPattern`, the three meanings of `exclude` (`undefined`: `files.exclude`, `null`: none, a pattern), `maxResults`, cancellation; `[tj]` and `[0-9]` sets in globs. Deviation: the walk is capped at 5000 directories per request |
| `registerTextDocumentContentProvider` | ✅ | non-disk resources open in a read-only tab; `onDidChange` re-reads an open one; `openTextDocument` on such a scheme asks the provider |
| `isTrusted`, `onDidGrantWorkspaceTrust` | 🟡 | no trust model: always `true`, the event never fires; `requestWorkspaceTrust` of the proposed `workspaceTrust` API (js-debug asks it before attaching in its JavaScript Debug Terminal) is there at runtime and answers `true` without a prompt |
| `registerPortAttributesProvider` (proposed `portsAttributes`) | 🟡 | not declared; at runtime a no-op returning a `Disposable`: Diode forwards no ports, so the provider is never asked. debugpy registers one when it activates |
| `getWorkspaceFolder` | ✅ | matches on a path segment boundary, a file outside the workspace gives `undefined` |
| `onDidChangeWorkspaceFolders` | ✅ | never fires, as in VS Code outside a multi-root workspace: the event is for folders changing in place in a multi-root workspace, while Diode opens one folder at a time and every folder change (File: Open Folder, `updateWorkspaceFolders`) restarts extensions, which read the new `workspaceFolders` in `activate()` |
| `onWill/onDid{Create,Delete,Rename}Files` | ✅ | fired by `applyEdit` and the explorer, for files and folders; a run of one kind is one event with all its files; a copy is a create. `waitUntil(WorkspaceEdit)` is applied before the operation and joins its undo step; `did` also fires on undo and redo with the reverse operation. `files.participants.timeout` bounds the wait (`0` disables). Deviations: no "wants to make refactoring changes" prompt (there is no preview mode, so the edit is applied as with "OK"); the wait shows in the status bar and can't be cancelled by hand; operations on virtual files are refused, so they fire nothing |
| notebook surface (8 members: `notebookDocuments`, `openNotebookDocument`, `registerNotebookSerializer`, events) | 🕐 | |
| `registerTaskProvider` | ✅ | the deprecated twin of `tasks.registerTaskProvider` |
| `workspaceFile` | ✅ | the `Uri` of the `.code-workspace` file the window was opened with (single-folder files only), otherwise `undefined`; such a window is named `<file> (Workspace)` |
| `saveAll` | ✅ | saves all unsaved files in all groups and documents without a tab (VS Code leaves the latter alone); a file changed on disk is not overwritten and a write failure gives `false` while the others are still saved. With `includeUntitled`, then each unsaved untitled tab in turn becomes active and is written to its path or asks Save As, as in VS Code; Escape stops the rest and gives `false`. An untitled document without a tab is not touched. Two calls at once ask one dialog at a time |
| `save` | ✅ | saves the open document (a clean one too), with or without a tab, and returns its `Uri`; an untitled buffer without a path asks Save As and returns the new file's `Uri`. Not open, a cancelled dialog, a disk conflict or a write failure give `undefined`. Deviation: an untitled document without a tab asks Save As too, where VS Code gives `undefined` |
| `rootPath` | ✅ | deprecated upstream: the first workspace folder |
| `decode`, `encode` | ✅ | the encoding is picked as VS Code does: an explicit one, then the BOM or UTF-16 without one (by zero bytes), a guess with `files.autoGuessEncoding`, then `files.encoding` (its language section by the `uri`); any name iconv-lite knows, an unknown one is UTF-8; settings files (`.vscode/`, `.diode/`, the user data folder, `*.code-workspace`) are always UTF-8. Binary content makes `decode` throw; `encode` returns a Node `Buffer` |
| `saveAs` | 🕐 | |
| `updateWorkspaceFolders` | 🟡 | VS Code's checks (duplicates, bounds, "nothing changes" gives `false`). There is no multi-root: an outcome of exactly one folder is carried out like File: Open Folder and restarts extensions (VS Code reloads the window); two or more folders, or none, give `false` and an error toast; the folder `name` is ignored |

## vscode.window

🟡 **42/57.** Editors (including the selection event), the active theme, messages, progress,
output channels, decorations, status bar items, quick input (text line, list, file dialogs) and
extension terminals and tree views work; webview is the ceiling.

| member | status | comment |
| --- | :-: | --- |
| `activeTextEditor`, `visibleTextEditors` | ✅ | both sides of a visible diff tab are visible editors. Deviation: a snapshot side (a git revision, the clipboard, "on disk") has no document of its own and is not in `visibleTextEditors` |
| `onDidChangeActiveTextEditor`, `onDidChangeVisibleTextEditors`, `onDidChangeTextEditorViewColumn` | ✅ | |
| `state`, `onDidChangeWindowState` | ✅ | focus comes from the terminal's focus reporting (DECSET 1004); without it the window always reads as focused. `active` goes false after a minute or so without keys or clicks, as in VS Code |
| `showTextDocument` | ✅ | returns the editor it showed, in its own column; after it resolves `activeTextEditor` is that editor (unless `preserveFocus`) and `document` is the object from `openTextDocument`. Calls made at once each answer for their own document, the last one stays active. A failed open or a missing file rejects and opens no tab. After `vscode.diff` `activeTextEditor` is the modified side. Deviation: a column that does not fit the terminal width opens in the last group that does, so `viewColumn` is always defined but can be smaller than requested |
| `showInformation/Warning/ErrorMessage` | ✅ | all four overloads, `MessageOptions` (`modal` + `detail`). Non-modal: a toast above the status bar; without buttons it closes on its own (info 10 s, warning 12 s, error 15 s), with buttons it waits about a minute without taking focus; at most three toasts at once; no notification center yet. Modal: a dialog in the center, Escape returns the `isCloseAffordance` button. Links `[label](https://…)`, `[label](command:id?<JSON args>)` and `[label](file:…)` in a non-modal message show as the underlined label; a click (or Enter/Space on a link reached with Tab from a focused toast) opens the URL, runs the command or opens the file, and the toast stays unanswered. A modal message shows the text as written, as in VS Code. Deviation: a message without buttons resolves when shown, not when the toast closes |
| `createOutputChannel` | 🟡 | a channel in the Output panel with log levels; every channel is a `LogOutputChannel` (`{ log: true }` changes nothing, `logLevel` is `Info`); `clear`/`replace` are no-ops; `hide` does nothing. The `trace`…`error` methods log only their message: the extra `...args` are dropped, and an `Error` passed to `error` is logged as `{}` |
| `withProgress` | 🟡 | `Notification`: a sticky toast with `title: message`, the percent as text and **Cancel** (fires the token); `[label](https://…)` and `[label](command:…)` links in the title and the message are clickable labels, as in messages; hidden with "Clear All", it goes on in the status bar, links shown as their labels. `Window`: a spinner in the status bar. `SourceControl` and `{ viewId }` (a view or a view container): a spinner on the view's header, only the indicator — no message, percent or Cancel, as upstream; an unknown id shows nothing and logs "Bad progress location", the task still runs |
| `tabGroups` | 🟡 | `Tab` objects are snapshots taken at the call (no identity across calls); `onDidChangeTabs` is live, `close` works |
| `createTextEditorDecorationType` | 🟡 | `backgroundColor` and `color` (CSS strings: hex, `rgb()`, `rgba()`, named colors, `transparent`; or a `ThemeColor`, alpha composited over the text), `isWholeLine`, `light`/`dark` branches. `overviewRulerColor` (a CSS string or a `ThemeColor`) is a mark on the scrollbar only, as in VS Code; `gutterIconPath` (a file or a `data:` URI) is one colored glyph in the gutter's glyph lane, under a breakpoint on the same line. `before`/`after`, also per range in `renderOptions` (merged over the type's, field by field): a non-blank `contentText` is drawn inline (first line) with its `color`, `backgroundColor`, `fontStyle` (italic), `fontWeight` (bold from 600) and `textDecoration` (`underline`, `wavy` as an undercurl, `line-through`), exactly `width` cells wide when given (padded with spaces in its background, cut when longer); a blank one with a color is a `■` swatch of `backgroundColor`, `borderColor` or `color`; without `contentText` nothing is drawn, as in VS Code. Their horizontal `margin` is blank cells outside, in the line's own background (Error Lens's `4ch` gap). The range's text takes `fontStyle` (italic), `fontWeight` (bold from 600), `textDecoration` (`underline`, `wavy` as an undercurl, `line-through`) and `opacity` (the text color blended toward the background under it). Ranges follow edits by `rangeBehavior` until the next `setDecorations`. `hoverMessage` (a string, a `MarkdownString` or an array) is shown by **Show Hover** (`Ctrl+K Ctrl+U`) with the caret in the range or on its edge — at the line end for an `after` text there (Git Blame), or anywhere on the line of an `isWholeLine` range; one block per range, after the diagnostics and before the hover providers' answers, markdown as plain text like theirs. There is no mouse hover yet. Not drawn: borders, outlines, overline, `contentIconPath`; `gutterIconSize`, `padding`, `height`, `letterSpacing`, `fontFamily`, `fontSize`, `verticalAlign`, `cursor`, `borderRadius` are ignored. Lengths become cells approximately, see [Semantic deviations](#semantic-deviations) |
| `registerFileDecorationProvider` | 🟡 | decorations in the explorer and in the tree views of extensions, as upstream: they ask the providers about what they show (in batches, cached until the provider's `onDidChangeFileDecorations`), a provider without the event works too, firing `undefined` asks again about everything; `propagate` bubbles up to folders (color and "●"), two providers on one file join their badges. A tree row is asked about by its `TreeItem.resourceUri` as a whole (with its `query`, as Maven for Java marks conflicts), a row that expands counts as a folder; `explorer.decorations.colors`/`badges` apply to both. Not yet: editor tabs, Open Editors; `tooltip` is not drawn; codicon badges (proposed API) are dropped |
| `showQuickPick` | 🟡 | strings and `QuickPickItem`s: filtering by `label`, `canPickMany` with `picked`, `placeHolder`, `title`, cancellation, `onDidSelectItem`, a label and description derived from `resourceUri`, a promise of items (the picker opens at once and can be cancelled before they arrive). A multi-select opens with no active row. Separators (`QuickPickItemKind.Separator`) draw a line above their group and their label on the right of its first item; a non-empty query hides them, as in VS Code. Not supported: `iconPath`, `buttons`, `alwaysShow`, `matchOnDescription`/`matchOnDetail`, `ignoreFocusOut`; `detail` is drawn only when `description` is empty (one line per row) |
| `showInputBox` | 🟡 | `title`, `prompt`, `placeHolder`, `value`, `valueSelection`, `password`, `validateInput` (string and object forms, async, an error blocks Enter), cancellation. Not supported: `ignoreFocusOut` |
| `createQuickPick` | 🟡 | a live picker with all the events (`onDidChangeValue`/`onDidAccept`/`onDidChangeActive`/`onDidChangeSelection`/`onDidHide`); `items`/`activeItems`/`selectedItems` can change while open; Enter does not close the picker, Enter on an empty list gives `onDidAccept` without a selection; `title` with `step`/`totalSteps`, `placeholder`, `prompt`, `value`, `canSelectMany`, `matchOnDescription`/`matchOnDetail`, `alwaysShow`, `keepScrollPosition`, a label and description derived from `resourceUri`; `activeItems` and `selectedItems` set by the extension come back as events, and a single selection also accepts, as in VS Code. `buttons`: `QuickInputButtons.Back` is drawn in the title and fires `onDidTriggerButton` on a click, `Alt+Left` or `quickInputBack`. Separators as in `showQuickPick` (they stay under a query when every `matchOn*` is off). Not drawn: `busy`, `enabled: false`, other buttons and item buttons (`onDidTriggerItemButton` exists and stays silent); not supported: `iconPath`, `ignoreFocusOut`; `detail` as in `showQuickPick` |
| `QuickPickItemKind` | ✅ | |
| `showOpenDialog`, `showSaveDialog` | 🟡 | VS Code's simple (text-based) file dialog: a path line with the directory listing below, `..` and `~`, completion by arrow key, overwrite and create-directory prompts, filters, the first filter's extension on save. Local file system only; `canSelectMany` is not supported; `openLabel`/`saveLabel` are not drawn (Enter confirms) |
| `showWorkspaceFolderPick` | ✅ | A single folder is still offered, as in VS Code; no folder gives `undefined`. `ignoreFocusOut` has no effect. |
| `createInputBox` | 🟡 | a live input box: `value`, `valueSelection` (unset selects the pre-filled value), `placeholder`, `prompt`, `password`, `validationMessage` with severity, `title` with `step`/`totalSteps`, `onDidChangeValue`/`onDidAccept`/`onDidHide`, `buttons` as in `createQuickPick`. Enter with an error message on screen does not fire `onDidAccept`. Not drawn: `busy`, `enabled: false`; not supported: `ignoreFocusOut` |
| quick input commands (`workbench.action.acceptSelectedQuickOpenItem`, `closeQuickOpen`, `quickOpenSelectNext`/`Previous`, `quickOpenNavigateNext`/`Previous`, `quickPickManyToggle`, `focusQuickOpen`, `alternativeAcceptSelectedQuickOpenItem`, `quickInputBack`, `quickOpenWithModes`) | 🟡 | work on every form of quick input from extensions and user keybindings, and do nothing when none is open. `alternativeAccept` is a plain accept, `quickInputBack` fires the Back button when there is one, `quickOpenNavigate*` has no accept on releasing the modifier |
| `createStatusBarItem` | 🟡 | `text` with `$(name)` icons, `name`, `alignment`, `priority`, `command`, `color` (a CSS string or a `ThemeColor`; a theme color id the theme lacks is the bar's own foreground, as in VS Code), `show`/`hide`/`dispose`; `id` is the explicit id or else the extension id, as in VS Code. `tooltip` pops up above the item when the mouse rests on it for `workbench.hover.delay`: a string as is, a `MarkdownString` as the editor hover shows it — plain text, `$(name)` icons with `supportThemeIcons` — except its `[label](target)` links: drawn as links and clickable (`http(s):`/`mailto:` open outside, `file:` in the editor, `command:` only with `isTrusted` or the command in `enabledCommands`); with a link the mouse can move onto the popup. Stubs: `backgroundColor`, `accessibilityInformation`. Text longer than 24 characters is truncated |
| `setStatusBarMessage` | ✅ | all three overloads; one shared "Extension Status" item for all extensions, messages form a stack |
| `createTerminal`, `terminals`, `activeTerminal`, `onDidOpenTerminal`, `onDidCloseTerminal`, `onDidChangeActiveTerminal`, `onDidChangeTerminalState` | 🟡 | a real shell of the integrated terminal, in the panel or in the editor area (`location`: `TerminalLocation.Editor`, `{ viewColumn, preserveFocus }`, `{ parentTerminal }`, else `terminal.integrated.defaultLocation`). `TerminalOptions`: `name`, `shellPath`, `shellArgs`, `cwd`, `env` (`null` unsets), `strictEnv`, `hideFromUser`, `message`, `shellIntegrationNonce` (the shell gets it as `VSCODE_NONCE`; on `ExtensionTerminalOptions` it makes the pty's own sequences trusted). The process environment is built as in VS Code: VS Code/Electron variables (`VSCODE_*`, `ELECTRON_*`, …) inherited by diode are removed, then `env` and the extension environment collections are applied, then `TERM_PROGRAM=vscode`, `TERM_PROGRAM_VERSION` (= `vscode.version`) and `COLORTERM=truecolor` are set; with `strictEnv` the environment is exactly `env`. `Terminal`: `sendText`, `show`, `hide`, `dispose`, `processId`, `exitStatus` with a reason; methods throw after `dispose()`. `ExtensionTerminalOptions` (`pty`): `onDidWrite` is drawn, `open` (initial size 80×24, the real size follows in `setDimensions`), `handleInput`, `onDidClose`, `close()`, `onDidChangeName` renames the terminal and its tab, over the `name` it was created with. `state`: `isInteractedWith` turns `true` (with `onDidChangeTerminalState`) after the first input — typed keys or `sendText`; `shell` is guessed from the shell executable's name when the terminal is created, as in VS Code, and arrives as a state change right after `onDidOpenTerminal`. `terminals` and the events cover shells opened by a person too. Not supported: `color`, `iconPath`, `isTransient` (accepted, ignored), `onDidOverrideDimensions`; a terminal in the editor area never becomes `activeTerminal`; string `shellArgs` are split on spaces; the name does not follow the process title, and `state.shell` does not follow a sub-shell started inside the terminal |
| `onDidChangeTerminalShellIntegration`, `onDidStartTerminalShellExecution`, `onDidEndTerminalShellExecution`, `Terminal.shellIntegration` | 🟡 | as in VS Code, from the shell integration script injected into bash, zsh, fish and pwsh, or from the sequences an extension pty writes itself. `Terminal.shellIntegration` appears with the first `onDidChangeTerminalShellIntegration` and keeps its identity; `cwd` follows `cd` (with a change event), `env` (runtime, as VS Code's proposal) follows `terminal.integrated.shellIntegration.environmentReporting`. An execution has `commandLine` (`value`, `confidence`, `isTrusted` — the terminal's nonce came back), `cwd`, and `read()`: the raw output from the `\x1b]633;C\x07` sequence on, batched every 50 ms, complete before the end event; a `read()` after the end is empty. The end has the exit code (`undefined` when the shell reports none, when a new command starts first, and when the terminal closes). A terminal opened before the extension host starts gets its integration, cwd and environment then. `executeCommand` (both overloads; an argument with whitespace and no quotes is wrapped in `"…"`) returns the execution its start then carries and throws in a task terminal; as in VS Code, the line waits for the prompt to take input (at most `terminal.integrated.shellIntegration.timeout` from the shell's start: by default 5 s with the injection on, 2 s off — then it is sent anyway, and in a terminal that never gets shell integration the execution never starts), text typed on the prompt is cleared with Ctrl+C first, and a multi-line command is one execution that ends after its last line. A terminal without shell integration (setting off, unsupported shell, a task) keeps `shellIntegration` `undefined` |
| `registerTerminalProfileProvider` | 🟡 | a profile from `contributes.terminal.profiles` (`id`, `title`, `icon` as a codicon; an unknown one is the terminal icon) is listed under "contributed" by **Terminal: Create New Terminal (With Profile)**, next to the default shell; picking it starts the extension (`onTerminalProfile:<id>`) and creates the terminal from the provider's `TerminalProfile` (shell options or a `pty`) in the panel or, with `terminal.integrated.defaultLocation: editor`, in the editor area. No provider for the id, or no profile from it, is an error notification. Not supported: the profile in the "+" dropdown and the tab list's empty-area menu, the command's `profileName` argument, `titleTemplate` and `color`, setting a contributed profile as the default, user profiles (`terminal.integrated.profiles.*`) |
| `registerTerminalLinkProvider`, `TerminalLink` | 🟡 | links an extension finds in the output of any terminal — the panel, editor tabs, tasks, extension ptys — like js-debug's "Debug URL" in the JavaScript Debug Terminal. `provideTerminalLinks` gets the whole wrapped line (up to 2000 characters) and the extension's own `Terminal` object; with Ctrl held, the link under the pointer is underlined, and Ctrl+click hands the very link object back to `handleTerminalLink`. An extension's link wins over a file path on the same cells, and works with `terminal.integrated.enableFileLinks: "off"`. As in VS Code, a newer question for the same terminal cancels the previous one, a failing provider takes the line's extension links away, and the links are not listed by **Terminal: Open Detected Link...**. Deviations: the underline needs Ctrl (VS Code underlines on hover alone), `tooltip` is kept but not drawn, the modifier is always Ctrl (`editor.multiCursorModifier` is ignored) |
| trees (`registerTreeDataProvider`, `createTreeView`) | 🟡 | the tree is drawn in the view's section: `contributes.views` gives it one in Explorer, Source Control, Run and Debug (`debug`), a panel tab or the extension's own `contributes.viewsContainers` container (listed by the view switcher on the sidebar title, Diode's stand-in for the activity bar); the view's `when` is followed live. Until the extension registers its tree, and while its root is empty and there is no `message`, the section shows the view's `contributes.viewsWelcome`: every entry whose `when` holds (`"default"` only when none does), a line that is one link is a button, other links are underlined in the text (Tab, Enter, click); `command:<id>?<JSON args>` runs the command, `http(s):` opens outside, other schemes do nothing; `when` and `enablement` follow context keys and `config.*` live; `group` (proposed) is ignored, `$(icon)` in the text is drawn as written, entries for built-in views (`explorer`, `scm`, …) are not shown. Rows: label (a `TreeItemLabel`'s text; `highlights` are not drawn), dimmed `description` (`true` — the resource's folder relative to the workspace), chevron by `collapsibleState` (`Expanded` opens on first show), a `ThemeIcon` as its codicon in its theme color, a `resourceUri` without an icon gets the file icon as in Explorer; an SVG/PNG `iconPath` is not drawn. The root is read when the section is visible, children on expand; Enter or a click (`workbench.list.openMode`) runs `TreeItem.command` with its arguments, a failure is an error toast; `onDidChangeTreeData` rereads the root or the changed rows (debounced as in VS Code), expansion and the cursor survive by handle. `contributes.menus["view/item/context"]`: a right click, Shift+F10 or the Menu key opens the row's context menu (items whose `when` holds with `view` = the view id and `viewItem` = the row's `contextValue`, groups apart, `navigation` first; no items — no menu), `group: "inline"` items are glyph buttons on the right of the cursor, hovered and selected rows (the command's `$(icon)`, else its title); the command gets the provider's own element, and in a `canSelectMany` selection of several, with the clicked row in it, the selected elements second and only the items every selected row has; a failure is an error toast. `TreeView`: `visible`/`onDidChangeVisibility`, `selection`/`onDidChangeSelection` (`canSelectMany`), `onDidExpandElement`/`onDidCollapseElement`, `reveal` (rejects without `getParent` and when the element itself can't be resolved, as VS Code; an unresolvable parent is only logged; `reveal(undefined)` opens and expands the section, also right after a `setContext` that shows it), `title`, `description`, `message`, `showCollapseAll`, `dispose` work; `badge` is kept but not drawn (no activity bar). Not supported: checkboxes (`TreeItemCheckboxState`, `manageCheckboxStateManually`), drag and drop, `resolveTreeItem`, `tooltip` (no hovers); `visibility: hidden` and view icons are not applied; `type: "webview"` views are not shown. Deviation: a tree for a view nobody contributed is an Output line, not an error |
| `onDidChangeTextEditorSelection` | ✅ | every cursor or selection change; `kind` is `Keyboard`, `Mouse`, `Command` or `undefined` (undo/redo, find, folding, programmatic edits) as VS Code allows; a selection the extension set itself fires with `Command` unless it is unchanged; every visible editor reports, not only the active one; a tab becoming visible with a restored cursor fires with `kind` `undefined`, after `onDidChangeActiveTextEditor` |
| `TextEditor.visibleRanges`, `onDidChangeTextEditorVisibleRanges` | ✅ | the fully visible lines of every visible editor (both sides of a diff, an inactive split too), from the start of the first to the end of the last, split around a collapsed fold; a wrapped line cut by the viewport edge is left out. The event fires on a scroll, a fold, an edit, a change of the editor's size or of wrapping, once per tick and only when the value changed; the getter already holds the new value inside the listener. A hidden editor keeps its last value |
| `onDidChangeTextEditorOptions` | ✅ | fires for the visible editor whose tab size, indentation kind or cursor style changed: a change in the settings (`editor.tabSize`, `editor.insertSpaces`, `editor.cursorStyle`), detection on open, the extension's own assignment once applied. The other editors stay silent, an unchanged value fires nothing. `lineNumbers` in the event is read from `editor.lineNumbers`, and a change of that setting fires nothing: Diode always draws plain line numbers |
| notebook editors (7 members) | 🕐 | no notebooks: `activeNotebookEditor` is `undefined`, `visibleNotebookEditors` is empty and the four events never fire, so an extension that subscribes to them at activation (Code Spell Checker) runs; `showNotebookDocument` is not there |
| `activeColorTheme`, `onDidChangeActiveColorTheme` | ✅ | `ColorThemeKind` is correct already in `activate()`; the event fires on every theme change, including between two themes of the same kind |
| `registerUriHandler` | ✅ | one handler per extension; the address is `diode://<extension id>/…` (`env.uriScheme`). A URL for an extension without a handler is buffered for five minutes and activates it via [`onUri`](#activation-events-activationevents). Before delivery the person is asked "Allow '…' extension to open this URI?", except for ids in `extensions.confirmedUriHandlerExtensionIds`. URLs come from the `Developer: Open URL` command only; the OS protocol handler and `--open-url` are not wired up. Deviations: the dialog has no "Do not ask me again" checkbox; a URL for an extension that is not installed reports it as missing instead of installing it |
| `withScmProgress` | 🕐 | |
| `createWebviewPanel`, `registerWebviewPanelSerializer`, `registerWebviewViewProvider` | ⛔ | webview needs a browser. Not declared; at runtime the members exist as an inert no-op (no panel, one line in Output), so the rest of the extension keeps working |
| `registerCustomEditorProvider` | ⛔ | custom editors are built on webview; the same inert no-op |

## vscode.commands

🟡 **4/4.**

| member | status | comment |
| --- | :-: | --- |
| `registerCommand` | ✅ | A `Uri` in the arguments the editor passes (menu items, the gutter's line menu) arrives as a `vscode.Uri`, as in VS Code. **Deviation:** registering an id the extension host already has does not throw `already exists`: the later registration wins, and disposing it brings the earlier one back. |
| `executeCommand` | ✅ | the editor's built-in commands and `setContext` (settings are readable in when clauses as `config.<key>`, as in VS Code; with the focus in the editor area the `resource*` keys — `resourceLangId`, `resourceExtname`, `resourceFilename`, `resourceScheme`, `resourcePath`, `resourceDirname`, `resource`, `resourceSet` — describe the active editor, `isFileSystemResource` is not set); of the API commands, `vscode.open` (a `Uri` opens a tab with column/options like `showTextDocument`; http(s) opens externally like `env.openExternal`) and `vscode.diff` (two `Uri`s open a diff, the sides may come from a content provider; arguments that are not `Uri`s reject with VS Code's validation error) |
| Commands `editorScroll`, `revealLine` | ✅ | as in VS Code, on the focused text editor (none — nothing happens); arguments that fail VS Code's check reject before scrolling. `editorScroll`: `to` `up`/`down` with `by` `line` (document lines from the line of the top row, a collapsed fold is one), `wrappedLine` (screen rows, the default and for an unknown `by`), `page`, `halfPage`, `editor`, times `value` (default 1); `left`/`right` with `by: "column"`. `revealCursor` brings the cursor into the new viewport (`select` extends the selection), keeping `editor.cursorSurroundingLines` around it. A page is the viewport less one row, as `cursorPageDown`. `revealLine`: 0-based `lineNumber` (a number or a numeric string, clamped) at `top`, `center`, `bottom` or just in view; the cursor stays, a line in a collapsed fold shows its header. `onDidChangeTextEditorVisibleRanges` reports the new window. Scrolling is instant, never smooth |
| Command `cursorMove` | ✅ | as in VS Code, on the focused text editor (none — nothing happens); arguments that fail VS Code's check reject before moving, an unknown `to` does nothing. `to`: `left`/`right` by `character` (default) or `halfLine`; `up`/`down` by `line` (document lines, the default; a cursor that lands in a collapsed fold unfolds it), `wrappedLine` (screen rows) or `foldedLine` (a collapsed fold is one step), keeping the sticky column; `prevBlankLine`/`nextBlankLine`; `wrappedLineStart`, `wrappedLineEnd`, `wrappedLineColumnCenter`, `wrappedLineFirstNonWhitespaceCharacter`, `wrappedLineLastNonWhitespaceCharacter` on the cursor's screen row; `viewPortTop`/`viewPortBottom` (`value` lines from that edge), `viewPortCenter` and `viewPortIfOutside`. `value` (default 1) counts units, `select` extends the selection, every cursor moves (`viewPortTop`, `viewPortCenter` and `viewPortBottom` keep only the primary one). `noHistory` keeps the move out of Go Back. **Deviation:** at the first or last line `up`/`down` leave the cursor where it is instead of moving it to the line's start or end; `viewPortTop`/`viewPortBottom` keep `editor.cursorSurroundingLines` from the edge, so the move does not scroll. |
| Commands `type`, `default:type` | 🟡 | `{ text }` goes to the focused editor as if typed: every cursor, selection replaced, auto-close, indent, `onEnterRules`, suggest triggers; without a focused editor or `text`, nothing happens. An extension can override `type` with `registerCommand`, and `executeCommand("type")` reaches it. Typed keys (printable keys without Ctrl/Alt/Meta, and Enter as `{ text: "\n" }`) go through an overridden `type` one at a time, in the editor and both diff sides, read-only ones included — vim-style extensions intercept typing; paste does not. A selection change it causes in an extension's call reads as `Command`, not `Keyboard`. |
| `registerTextEditorCommand` | ✅ | a real edit builder: edits apply after the callback, as one undo step, and an async result does not delay them; without an active editor: a warning and no-op, as in VS Code |
| `getCommands` | ✅ | Commands of the editor and of extensions; API commands (`vscode.open`…) are not listed, as in VS Code. |
| API commands `vscode.executeCompletionItemProvider`, `vscode.executeCodeActionProvider` | ✅ | Ask the providers of extensions; the results are the provider's own objects. |
| API commands `vscode.executeHoverProvider`, `vscode.experimental.executeHoverProvider_recursive` | ✅ | Ask the hover providers of extensions, also on a document nobody opened or one from a content provider; the result is new `Hover`s with `MarkdownString` contents and a range (the word at the position when the provider gave none), as in VS Code. |
| API command `vscode.executeLinkProvider` | ✅ | The links of a loaded document from the extensions' providers and the built-in `http(s)`/`file` detector, merged as in VS Code; the first `linkResolveCount` links without a target are resolved by their provider. A document not loaded in the editor gives an empty list, as in VS Code. **Deviation:** a link that cannot be resolved stays without a target instead of failing the command. |
| API command `vscode.revealTestInExplorer` | ✅ | Opens the **Testing** view with the cursor on the given `TestItem` and its ancestors expanded; anything but a `TestItem` rejects with VS Code's validation error. |
| API command `vscode.executeDocumentSymbolProvider` | ✅ | The top-level symbols of every matching provider, by range start, as in VS Code; each is a `SymbolInformation` that is also a `DocumentSymbol` (`range`, `selectionRange`, `detail`, `children`). No symbols gives `undefined`. |

The editor gutter's line menu works as in VS Code: `contributes.menus["editor/lineNumber/context"]` items open on a
right click on a line number or the glyph margin (an extension's gutter icon included), their `when` sees
`editorLineNumber` (1-based; `in`/`not in` an array set by `setContext` works), and the command gets one argument
`{ lineNumber, uri }` — `uri` is the editor's document as a `vscode.Uri`. A click on a line number selects the line
unless a selection touches it; the test items of the line come first, as in VS Code.

## vscode.extensions

✅ **3/3.** Reports the real set of extensions.

| member | status | comment |
| --- | :-: | --- |
| `getExtension` | ✅ | the real catalog entry (id, `extensionUri`/`extensionPath`, `packageJSON`, a live `isActive`, the `exports` of an active extension); ids are compared case-insensitively; correct already in `activate()`. `vscode.typescript-language-features` answers with Diode's built-in TypeScript extension (`id` stays `diode.diode-lsp-typescript`, `all` has no second entry), unless the real one is installed |
| `all` | ✅ | every installed extension, declarative ones (language packs without `main`) included; the proposed `allAcrossExtensionHosts` is the same list (one extension host), `isFromDifferentExtensionHost` is `false` |
| `onDidChange` | ✅ | fires when the set changes, not on activation |

## vscode.tasks

🟡 **8/8.** The namespace and the task types (`Task`, `TaskScope`, `TaskGroup`, `ShellExecution`,
`ProcessExecution`, `CustomExecution`, `TaskDefinition`, `TaskProvider`, `TaskExecution`, events)
are declared. Tasks are run by the editor: Run Task, the task terminal, Rerun / Restart / Terminate
/ Show Running Tasks, the same as for tasks from `.diode/tasks.json` (VS Code: `.vscode/tasks.json`).
Problem matchers run for tasks that are not background ones: the built-in ones (`$msCompile`,
`$eslint-stylish`, `$eslint-compact`, `$go`, `$tsc`, …), those contributed by extensions
(`contributes.problemMatchers`, `contributes.problemPatterns`) and inline ones from `tasks.json` turn
the task output into Problems. A background task (a watcher) ignores its matcher with a warning and
runs until the process exits, so a debug session whose `preLaunchTask` starts a watcher waits for
the watcher's process to end (an already running one is taken as ready).

| member | status | comment |
| --- | :-: | --- |
| `registerTaskProvider` | ✅ | provider tasks show up in Run Task (the type from `contributes.taskDefinitions` is the picker's second level); the provider is waited for up to 5 s; `task.autoDetect: off` skips it. A `tasks.json` entry with the provider's type is merged with the provider task by the definition key; `resolveTask` is not called, so an entry with no matching provider task is an error in the `Tasks` log |
| `fetchTasks` | ✅ | tasks from `tasks.json` (including tasks an extension wrote through `getConfiguration('tasks')`) and all providers; `{ type }` limits to providers of that type |
| `executeTask` | ✅ | the extension's own task comes back in events as the same object; `task.saveBeforeRun` and `instancePolicy` apply |
| `taskExecutions` | ✅ | all running tasks, including those started from the palette or by another extension |
| `onDidStartTask`, `onDidEndTask` | ✅ | for all tasks, including those started from the palette |
| `onDidStartTaskProcess` | 🟡 | the shell process pid; `-1` for a `CustomExecution` task, as in VS Code |
| `onDidEndTaskProcess` | ✅ | the exit code; `undefined` when the task terminal was closed |

The task types follow the contract, with differences:

| symbol | difference |
| --- | --- |
| `Task.group`, `TaskGroup` | stored, but there are no build/test groups yet (Run Build Task); does not affect running |
| `Task.problemMatchers` | built-in and contributed matchers run for tasks that are not background ones; a background task ignores its matchers |
| `TaskScope.Global` | a task without a folder; runs as is |
| `RunOptions` | `reevaluateOnRerun` works; `instancePolicy` for `tasks.json` tasks as well; an `instanceLimit` above 1 behaves as 1; `runOn: folderOpen` does not start on its own |
| `TaskPresentationOptions` | `reveal`, `focus`, `echo`, `panel` (dedicated/shared/new), `showReuseMessage`, `clear`, `group`, `close` |
| `CustomExecution` | the extension's pty is attached to the task terminal; a rerun reuses the terminal with a new pty |

## vscode.l10n

🟡 **3/3.** Declared; there are no translation bundles.

| member | status | comment |
| --- | :-: | --- |
| `t` | 🟡 | substitutes placeholders (`{0}`, `{name}`, the options form); no translations |
| `bundle`, `uri` | 🟡 | `undefined` |

## vscode.env

🟡 **19/21.** The clipboard, opening external links and the environment constants that extensions
read in `activate()` (language clients, telemetry reporters). As in VS Code, `env` is frozen: assigning any of its
members throws in strict code.

| member | status | comment |
| --- | :-: | --- |
| `appName`, `appHost`, `uriScheme`, `language` | 🟡 | constants (`Diode` / `desktop` / `diode` / `en`); `language` is always `en` |
| `clipboard` | ✅ | the editor's clipboard: writes also go to the system clipboard via OSC 52; reads return what was last copied inside Diode (no OSC 52 read, many terminals forbid it); external text arrives through the terminal's paste gesture |
| `openExternal` | 🟡 | `http`/`https`/`mailto` go to the system handler; without a graphical session (ssh, a container) the URL is copied to the clipboard and shown in a message, which counts as success (`true`); other schemes give `false` |
| `uiKind` | ✅ | always `UIKind.Desktop` |
| `remoteName` | ✅ | `undefined`: there is no remote extension host |
| `sessionId` | 🟡 | a random id per extension host run. Deviation: it changes when the extension host restarts (in VS Code it survives) |
| `isTelemetryEnabled`, `onDidChangeTelemetryEnabled` | ✅ | Diode has no telemetry: always `false`, the event never fires |
| `createTelemetryLogger` | ✅ | VS Code's logger with telemetry off: `isUsageEnabled`/`isErrorsEnabled` are `false`, nothing reaches the sender, the first `dispose` calls the sender's `flush`; `TelemetryTrustedValue` is real |
| `machineId` | ✅ | as in VS Code: sha256 of the first MAC address (a uuid without one), stable between runs |
| `shell` | ✅ | the shell the integrated terminal launches (`$SHELL`, the account's shell, `sh`; `%COMSPEC%` on Windows); there are no terminal profiles to change it |
| `onDidChangeShell` | ✅ | a valid event that never fires (the shell does not change) |
| `appRoot` | 🟡 | an existing directory with two parts of VS Code's layout: ripgrep at `node_modules/@vscode/ripgrep/bin/rg` (`rg.exe` on Windows), which extensions such as Todo Tree run, and Diode's TypeScript at `extensions/node_modules/typescript` (`lib/typescript.js`, `lib/tsserver.js`, the `lib.*.d.ts` and `package.json`), where extensions such as Astro and Vue take their `tsdk` from. Deviation: Diode is a single binary with no install directory, so `appRoot` is a Diode directory in the user cache (`~/.cache/diode/app-root/…`) that holds only this layout; extensions that expect other VS Code files under it (other built-in extensions, `out/vs/…`) won't find them. An empty string when the cache is not writable |
| `isNewAppInstall`, `isAppPortable` | 🕐 | |
| `asExternalUri` | ✅ | as in VS Code on the desktop: the uri comes back unchanged, `diode://` included (no web origin or port tunnel to map it to); an empty scheme is rejected |
| `logLevel`, `onDidChangeLogLevel` | 🟡 | the window's log level: `Info` by default, `--log <level>` or `--verbose` (`Trace`) at startup, **Developer: Set Log Level...** at runtime; the event fires on a real change, with `logLevel` already updated. Deviation: the command offers only the "All" levels, without per-channel sections or "Set as Default Log Level", and the level is not kept between runs |

## vscode.comments

🟡 **1/1.** Declared (controller, thread, comment and their enums), the runtime is inert: no
threads in the gutter or in a Comments panel yet.

| member | status | comment |
| --- | :-: | --- |
| `createCommentController` | 🟡 | a controller with `id`/`label`; `createCommentThread` returns a thread with VS Code's defaults, its fields are writable, `dispose` works. Nothing is drawn; `commentingRangeProvider` and `reactionHandler` are never called; one line per controller in Output. `CommentThreadCollapsibleState`, `CommentMode`, `CommentThreadState` are real |

## vscode.authentication

✅ **4/4.** Declared. Extensions register sign-in providers and ask each other for sessions as in VS Code: the
first request activates the provider's extension (`onAuthenticationRequest:<id>`), a sign-in asks the user
"The extension '…' wants to sign in using …" with **Allow**, and an extension's access to an account is remembered
across restarts. The tokens stay with the provider (`context.secrets`). Not yet: the Accounts menu and its
commands (Sign Out, Manage Trusted Extensions), the badge for passive requests, the built-in GitHub provider.
There is no Microsoft provider. There are no dynamic (MCP) providers and no challenge (`WWW-Authenticate`) requests.

| member | status | comment |
| --- | :-: | --- |
| `getSession` | ✅ | VS Code's algorithm: the remembered account or the only allowed session comes silently; `createIfNone` / `forceNewSession` ask for consent (`detail`, **Learn more**), several accounts are picked in a quick pick, a wrong account asks "Incorrect account detected"; `clearSessionPreference`, `account`, `silent` and the errors for invalid option combinations are as in VS Code. Deviations: a request without flags only answers `undefined` (no Accounts badge yet); a `WWW-Authenticate` request is refused; no extension is trusted by default (VS Code trusts a list from `product.json`) |
| `getAccounts` | ✅ | the accounts of the provider's sessions, unique by label |
| `onDidChangeSessions` | ✅ | fires on the provider's own event and when an extension gains access to an account; every extension gets it |
| `registerAuthenticationProvider` | ✅ | the first provider with an id wins, a second one is an error line in Output → Extensions; a provider not declared in `contributes.authentication` works with VS Code's warning in the log; `supportedAuthorizationServers` and `supportsChallenges` are ignored |

## vscode.debug

✅ **18/18.** Declared. Configuration providers, starting a launch configuration and the debug adapters of
extensions work: a debugger extension's session runs with its own adapter. Extensions see the sessions and their
events, the focused thread or frame, the breakpoints, and write to the Debug Console. Data breakpoints are not in
VS Code's stable API: the ones the core has do not reach extensions. The debug visualizers (the proposed
`registerDebugVisualizationProvider` and `registerDebugVisualizationTreeProvider`, used by debugpy) are not
declared; at runtime they are accepted as no-ops (the providers are never asked), so an extension that registers
one activates. The disassembly and memory views of VS Code are not planned.
Checked end to end with the stock CodeLLDB (`vadimcn.vscode-lldb`) from the store: its platform package installs on
first activation, a C program built by `preLaunchTask` stops on breakpoints, steps, shows variables, watch and the
call stack, evaluates in the Debug Console, reads input in the integrated terminal, attaches with
`${command:pickProcess}`; its Modules and Excluded Callers views sit in Run and Debug.

| member | status | comment |
| --- | :-: | --- |
| `registerDebugConfigurationProvider` | ✅ | as in VS Code: F5 (**Debug: Start Debugging**) and **Debug: Select and Start Debugging** ask `resolveDebugConfiguration` of the type's providers, then of the `*` ones (again when a provider changed the type), substitute the variables (`${command:…}` through the debugger's `variables`, `${input:…}`), run the `preLaunchTask`, then ask `resolveDebugConfigurationWithSubstitutedVariables`; `undefined` aborts, `null` aborts and opens launch.json, a rejection is an error. `provideDebugConfigurations` of the `Initial` providers fills a new launch.json, after the debugger is picked as in VS Code (the one of the active file's language, else the user picks among those with `initialConfigurations` or providers). `Dynamic` providers are offered as in VS Code: a row per debug type in **Debug: Select and Start Debugging** and in the dropdown of the Run and Debug title, asked only when the user opens it; a picked configuration is selected and remembered among the recent ones |
| `registerDebugAdapterDescriptorFactory` | ✅ | as in VS Code: only the extension whose `contributes.debuggers` defines the type (with a `label`) registers its factory, once per type. A session asks it for the adapter, passing the executable of `contributes.debuggers` (`program`/`runtime`, `args`/`runtimeArgs`, the platform's `linux`/`osx`/`windows`/`win`/`winx86`); without a factory that executable is the adapter, a `debugServer` port in the configuration wins over both. `DebugAdapterExecutable` (`command`, `args`, `options.env`/`cwd`; `node` runs as Node), `DebugAdapterServer`, `DebugAdapterNamedPipeServer` and `DebugAdapterInlineImplementation` run in the extension host, the DAP messages go between it and the core. An adapter that dies ends its session with "Debug adapter process has terminated unexpectedly (…)" in the Debug Console. The adapter's `handshake` request is refused (no signing). The `DebugSession` the factory gets is the one of the session events |
| `registerDebugAdapterTrackerFactory` | ✅ | as in VS Code: the trackers of the session's type and of `*` see `onWillStartSession`, every message both ways (`onWillReceiveMessage`, `onDidSendMessage`), `onWillStopSession`, `onError`, `onExit`; a factory that throws, or all of them taking over a second, leave the session without trackers |
| `startDebugging` / `stopDebugging` | ✅ | a configuration of the folder by name, or an object, starts as F5 would and resolves to whether it started (a refusal is an error); a `parentSession` makes a child session / stops the session, or every session without one. `DebugSessionOptions` as in VS Code: `lifecycleManagedByParent`, `consoleMode`, `noDebug`, `compact`, `suppressSaveBeforeStart`, `suppressDebugToolbar`, `suppressDebugStatusbar`, `suppressDebugView`; a `testRun` ties the session to the extension's `TestRun`: the first Stop cancels the run, the end of the run stops the session, Restart cancels the run and runs its tests again |
| `activeDebugSession`, `onDidChangeActiveDebugSession` | ✅ | as in VS Code: the session focused in the core |
| `onDidStartDebugSession`, `onDidTerminateDebugSession` | ✅ | as in VS Code: a session starts once it answered `launch`/`attach`, terminates when it ends; a restart is an end and a new start of a new session object. A `DebugSession` lives from the first event about it to its end: `id`, `type`, `name` (setting it renames the session in Run and Debug), `workspaceFolder`, `configuration`, `parentSession`; `customRequest(command, args)` sends the request to the session's adapter and resolves to the response's `body` (a failed response rejects with its message); `getDebugProtocolBreakpoint(bp)` is the adapter's breakpoint for it in that session |
| `onDidReceiveDebugSessionCustomEvent` | ✅ | as in VS Code: the DAP events the core does not handle itself, from the session's launch on |
| `activeStackItem`, `onDidChangeActiveStackItem` | ✅ | as in VS Code: a `DebugStackFrame` when a frame is focused (a stop, a click in CALL STACK), a `DebugThread` when only a thread is, `undefined` without one |
| `breakpoints`, `onDidChangeBreakpoints` | ✅ | as in VS Code: the source and function breakpoints of the core, under its ids; a change updates the extension's object in place. Data breakpoints are left out (see above) |
| `addBreakpoints`, `removeBreakpoints` | ✅ | as in VS Code: `SourceBreakpoint` and `FunctionBreakpoint` join the core's breakpoints (the BREAKPOINTS view, the sessions) under their ids and leave them; `onDidChangeBreakpoints` fires at once |
| `activeDebugConsole` | ✅ | as in VS Code: `append`/`appendLine` write into the Debug Console of the focused session, in the warning color; without a session the output is dropped |
| `asDebugSourceUri` | ✅ | a `debug:` uri for `sourceReference`, `file:` for a path |

The value types are VS Code's: `DebugAdapterExecutable`, `DebugAdapterServer`,
`DebugAdapterNamedPipeServer`, `DebugAdapterInlineImplementation`, `Breakpoint`,
`SourceBreakpoint`, `FunctionBreakpoint`, `DebugThread`, `DebugStackFrame`, the enums
`DebugConsoleMode`, `DebugConfigurationProviderTriggerKind`. `contributes.debuggers` is read (`type`,
`label`, `languages`, `variables`, `initialConfigurations`, `when`, `hiddenWhen`; contributions of one type merge
as in VS Code, `*` merges into every type) and makes the debug keys available.

The debug points of `contributes.menus` work as in VS Code: `debug/callstack/context`, `debug/variables/context`
and `debug/watch/context` items are in the right-click (Shift+F10) menu of the rows, their `when` sees the row's keys
(`callStackItemType`, `debugProtocolVariableMenuContext`, `variableEvaluateNamePresent`, `watchItemType`, …), and the
command gets VS Code's arguments: a frame's source URI and `{ sessionId, threadId, frameId, frameName,
frameLocation }`, a thread's id, a session's id; `{ sessionId, container, variable }` for a variable; the watched
expression or variable. `inline` items are not drawn yet. `debug/toolBar` items are buttons of the debug toolbar, and
of the Run and Debug title with `debug.toolBarLocation: docked`. `debug/createConfiguration` (proposed) is read; its
items are not shown yet (Diode has no debugger choice when it creates launch.json).

## vscode.lm

🟡 **7/7.** Declared, the runtime is a null object: Diode has no language models and no chat.
Extensions that register language model tools in `activate()` (CodeLLDB) keep working.

| member | status | comment |
| --- | :-: | --- |
| `registerTool`, `registerMcpServerDefinitionProvider`, `registerLanguageModelChatProvider` | 🟡 | a `Disposable`; the tool or provider is never called; one line per extension in Output → Extensions |
| `tools` | 🟡 | empty, registered tools are not listed |
| `selectChatModels` | 🟡 | an empty list |
| `invokeTool` | 🟡 | a rejection saying there are no language model tools in Diode |
| `onDidChangeChatModels` | 🟡 | a valid event that never fires |

The value types are VS Code's: `LanguageModelChatMessage`, `LanguageModelError`,
`LanguageModelToolResult`, `LanguageModelTextPart`, `LanguageModelPromptTsxPart`,
`LanguageModelDataPart`, `LanguageModelToolCallPart`, `LanguageModelToolResultPart`,
`McpStdioServerDefinition`, `McpHttpServerDefinition`, the enums `LanguageModelChatMessageRole`,
`LanguageModelChatToolMode`. The `onLanguageModelTool:<id>` and `onLanguageModelChatProvider:<id>`
activation events do not fire (see the table below).

## vscode.tests

🟡 **1/1.** Controllers reach the editor core, the **Testing** view in the sidebar shows their tests and runs them, the **Test Results** panel shows the runs, their output and the failures' messages, the editor shows the failures after their lines.

| member | status | comment |
| --- | :-: | --- |
| `createTestController` | 🟡 | the **Testing** container (sidebar switcher, **View: Show Testing**) appears with the first controller: the Test Explorer tree with the state icon (no runs yet: "not run"), `label`, `description`, `error` as a row under the test, a busy test and a resolving one spin; filter (`text`, `!exclude`, `@ctrlId:tag`), Go to Test (Enter, `Alt+Enter`, inline on the row), Refresh / Cancel Refresh and Collapse All in the title; `testing/item/context` items get the extension's own `TestItem`. The controller and its whole `TestItem` tree (adds, field edits, deletes, batched over 200 ms as in VS Code) are mirrored in the core; `resolveHandler` is called when the core expands a test (the root as `undefined`), a failure is a line in Output → Extensions; `refreshHandler` is called by **Test: Refresh Tests** (`Ctrl+; Ctrl+R`) and cancelled by **Test: Cancel Test Refresh**; run profiles of all three kinds are kept, `testing.hasRunnableTests` counts Run ones, `testing.hasDebuggableTests` Debug ones (Coverage is not offered: it comes later). The default Run profile's `runHandler` is called by **Run Tests** in the view's title, **Run Test** on a row, **Test: Run All Tests** (`Ctrl+; A`), **Rerun Failed Tests** (`Ctrl+; E`), **Rerun Last Run** (`Ctrl+; L`) and **Rerun Failed Tests from Last Run**, after Save All (`testing.saveBeforeTest`); a rejection is an error notification. The default Debug profile's `runHandler` (which starts its own session with `vscode.debug.startDebugging`, as vitest's does) is called by **Debug Tests** in the title, **Debug Test** on a row whose test it can run, **Test: Debug All Tests** (`Ctrl+; Ctrl+A`), **Debug Failed Tests** (`Ctrl+; Ctrl+E`), **Debug Last Run** (`Ctrl+; Ctrl+L`, also Alt+click on the summary's Rerun), **Debug Failed Tests from Last Run**, **Debug Test at Cursor** (`Ctrl+; Ctrl+C`), **Debug Tests in Current File** (`Ctrl+; Ctrl+F`) and the Debug entries of the Test Results rows and of the glyph's menu. `createTestRun` inside it reports into that run, outside it starts a run of the extension's own; `enqueued`/`started`/`passed`/`failed`/`errored`/`skipped` with durations are icons, colors and durations in the tree and the summary above it (`passed/total`, time, Rerun Last Run); the **Test Results** panel (opens on a run per `testing.automaticallyOpenTestResults`, **Test: Show Output** `Ctrl+; Ctrl+O`) shows the runs' tree with the messages' first lines and, in a terminal surface with ANSI colors, the `appendOutput` of the chosen task or test (live while it runs); a chosen `TestMessage` shows as VS Code chooses: with `expectedOutput` and `actualOutput` a read-only side-by-side diff of "Expected result" against "Actual result" (line numbers stay on a one-line side: the editor cannot hide them), else a `MarkdownString` drawn as the hover draws markdown (no links), else the plain text without its ANSI codes, wrapped by words; `stackTrace` frames are listed under it (Enter or a click on a frame with a `uri` opens the file at its `position`, one without is dimmed; **Test: Collapse Stack Frames** folds the message); a message with a `location` has **Go to Error** on its row; `testing/message/context` items are in its row's menu and `testing/message/content` items are buttons over it, their `when` sees `testMessage` (`contextValue`), `testResultOutdated` (always false), `controllerId`, `testId` and the resource keys of the message's place, their command gets `{ test, message }` (the `TestItem`, `undefined` once gone, and the `TestMessage` without its stack); **Test: Cancel Test Run** (`Ctrl+; Ctrl+X`, in Run's place in the title) cancels the handler's and the run's tokens, a run not ended 10 s later is ended. In the editor of a test's file, the start line of its `range` has a glyph left of the line numbers (`testing.gutterEnabled`): run, or run-all for a suite or several tests on a line, before a result, the state's icon after one, a spinner while it runs; it rides its line through edits until the extension sends a new range. A left click runs the test (`testing.defaultGutterClickAction`: `debug` debugs it, `runWithCoverage` runs it, `contextMenu` opens the menu; Alt+click takes Debug for Run and Run for Debug), a right click opens Run Test, Debug Test, Cancel Test Run, Reveal in Test Explorer and the `testing/item/gutter` items with the extension's `TestItem` (several tests on a line: Run All Tests, Debug All Tests and a submenu per test). A failed test's `TestMessage` with a `location` (or a stack frame) in the file is a badge after that line: the failed icon and `actual != expected` (both set) or the message's first line, the latest run's only (`testing.showAllMessages`: every run's), one per line; a click shows it in the Test Results panel, the keyboard stays in the editor. **Test: Toggle Inline Test Output** (`Ctrl+; Ctrl+I`) adds the `appendOutput` that has a location, dimmed. From the editor: **Test: Run Test at Cursor** (`Ctrl+; C`) and **Test: Run Tests in Current File** (`Ctrl+; F`), also in the editor's context menu; **Test: Go to Next/Previous Test Failure** (`Alt+F8`/`Shift+Alt+F8`) move the cursor between the file's failures; **Test: Peek Output** (`Ctrl+; Ctrl+M`) and the glyph's **Peek Error** show the failure in the Test Results panel (there is no peek widget). Several Run profiles: the default one runs, there is no profile picker. `addCoverage` is dropped, `onDidChangeDefault` never fires, `invalidateTestResults` does nothing, results do not survive a restart |

The value types are VS Code's: `TestRunProfileKind`, `TestTag`, `TestRunRequest`, `TestMessage`
(with `diff`), `TestMessageStackFrame`, `TestCoverageCount`, `FileCoverage` (with `fromDetails`),
`StatementCoverage`, `BranchCoverage`, `DeclarationCoverage`.

## Activation events (`activationEvents`)

The part of the contract that lives in `package.json` and decides whether the extension starts at
all. An extension whose events are not supported installs, shows up in the catalog, and stays
silent forever.

**15 of 32** kinds of upstream 1.127.0 events are active (`*` plus 31 named kinds). The
unsupported ones are grouped by the surface they wait for.

| event | status | comment |
| --- | :-: | --- |
| `*` | ✅ | eager. Deviation: an empty or missing list also means `*` (in VS Code it means never); extensions already in the store rely on this |
| `onStartupFinished` | ✅ | after the files from the launch arguments are opened |
| `onLanguage:<id>` | ✅ | when a language first needs its features, for any document (a new file, a language change, a background tab, a diff side); the bare `onLanguage` too |
| `onCommand:<id>` | ✅ | plus the implicit events from `contributes.commands`, as in VS Code: the command is in the palette before activation and waits for `activate()`; `contributes.languages` produces implicit `onLanguage:<id>` |
| `workspaceContains:<pattern>` | 🟡 | both forms (a path that exists, a glob search). Deviation: globs are anchored to the workspace-relative path, so `workspaceContains:*.py` matches the root only (in VS Code a pattern without `/` matches at any depth); `**/pyproject.toml` works |
| `onUri` | ✅ | a URL for the extension starts it before delivery; a bare `onUri` becomes `onUri:<id>` |
| `onOpenExternalUri` | 🕐 | serves `ExternalUriOpener`, a proposed API |
| `onView:<id>` | ✅ | when the view's container is shown (the view switcher on the sidebar title, `workbench.view.extension.<id>`, `<view>.focus`, or restored with the layout); plus the implicit `onView:<id>` from `contributes.views` |
| `onWalkthrough:<id>` | 🕐 | waits for walkthroughs |
| `onWebviewPanel:<id>`, `onCustomEditor:<id>`, `onRenderer:<id>` | ⛔ | webview surfaces, see [the ceiling](#not-supported-by-design) |
| `onDebug`, `onDebugResolve:<type>`, `onDebugInitialConfigurations` | ✅ | as in VS Code: a start fires `onDebug` and `onDebugResolve:<type>` before the providers of the type are asked; a new launch.json fires `onDebugInitialConfigurations` |
| `onDebugAdapterProtocolTracker:<type>` | ✅ | as in VS Code: fired before a session's adapter is created, so a tracker factory is in place for its first message |
| `onDebugDynamicConfigurations` | ✅ | as in VS Code: the event (with or without `:<type>`) names the debug types with dynamic configurations without activating anything; the extension is activated when the user opens the type in **Debug: Select and Start Debugging** or in the Run and Debug title |
| `onTaskType:<type>` | ✅ | Run Task starts the providers before asking for tasks (without a type, all types from `contributes.taskDefinitions`); plus the implicit `onTaskType:<type>` from `contributes.taskDefinitions` |
| `onNotebook:<type>` | 🕐 | together with `vscode.notebooks` |
| `onAuthenticationRequest:<id>` | ✅ | the first `getSession` / `getAccounts` for a provider that is not registered starts its extension and waits for the registration (5 s after the activation, as VS Code); plus the implicit `onAuthenticationRequest:<id>` from `contributes.authentication` |
| `onChatParticipant:<id>`, `onChatContextProvider:<id>`, `onLanguageModelChatProvider:<id>`, `onLanguageModelTool:<id>` | 🕐 | together with `vscode.chat` / `vscode.lm` |
| `onTerminalProfile:<id>` | ✅ | picking the contributed profile in **Terminal: Create New Terminal (With Profile)** starts the extension before its provider is asked; plus the implicit `onTerminalProfile:<id>` from `contributes.terminal.profiles` |
| `onTerminalShellIntegration:*`, `onTerminalShellIntegration:<shell type>` | ✅ | as in VS Code: when shell integration comes alive in a terminal (its first command sequence), with the shell type guessed from the executable (`bash`, `zsh`, `fish`, `pwsh`, …) |
| `onTerminal`, `onTerminalQuickFixRequest:<id>` | 🕐 | together with the corresponding terminal contributions |
| `onFileSystem:<scheme>` | ✅ | as in VS Code: the first use of the scheme (a file read, a folder listing); `file` fires at startup, with the first opened file or folder |
| `onSearch:<scheme>`, `onEditSession:<scheme>`, `onIssueReporterOpened` | 🕐 | |

## Namespaces not yet exposed

| namespace | status | comment |
| --- | :-: | --- |
| `vscode.scm` | 🕐 | source control |
| `vscode.notebooks` | 🕐 | serialization is possible; cell renderers are webview and will not be supported |
| `vscode.chat` | 🕐 | text-based by nature, nothing stops it from working in a terminal |

## Not supported by design

The ceiling is everything that inherently requires a browser:

- `window.createWebviewPanel`, `window.registerWebviewPanelSerializer`,
  `window.registerWebviewViewProvider`: webview;
- `window.registerCustomEditorProvider`: custom editors are built on webview;
- notebook cell renderers (the Notebook API itself is 🕐).

"Not supported" refers to the panel, not to the extension. These members are not declared in
Diode's `vscode.d.ts`, but at runtime they exist as inert no-ops: the call returns a dead panel or a
`Disposable`, no panel opens, one line in Output says that webview is not supported, and the rest
of the extension (commands, providers, language server) keeps working. The runtime stub does not
change the ⛔ status.

## Types with a partial surface

412 of 508 upstream classes, interfaces and enums are declared (type aliases are not counted). The declared ones are complete, except those
listed below, where only a subset of members is declared. `TextDocument` is listed for a different
reason: everything is declared and implemented, but `save` is a 🟡 stub.

| type | active | not active |
| --- | :-: | --- |
| `TextEditor` | 10/12 | `show`, `hide` |
| `TextDocument` | 19/19 | — (the class is checked by the compiler against `vscode.TextDocument`). `save` goes through the editor with save participants and the scheme's provider; an untitled document without a path asks Save As (with or without a tab) and gives `false` when cancelled; a document not open in the editor gives `false`, a closed one rejects. `getWordRangeAtPosition` uses VS Code's default word definition or the extension's regex (no language `wordPattern`; a regex matching the empty string throws). `offsetAt`/`positionAt`/`validateRange`/`validatePosition` work |
| `TerminalOptions` | 12/13 | `iconPath` |
| `TreeViewOptions` | 4/5 | `dragAndDropController` (no drag-and-drop in a terminal) |
| `ExtensionTerminalOptions` | 6/7 | `iconPath` |
| `ExtensionContext` | 16/17 | `languageModelAccessInformation`. Among the active ones: `environmentVariableCollection`, see [semantic deviations](#semantic-deviations); `extension` is the extension's own catalog entry; `globalState`/`workspaceState` survive a restart and keep an object as its JSON round trip, as in VS Code (a `Date` reads back as a string, a cycle throws in `update`); `globalState.setKeysForSync` is a no-op (there is no Settings Sync) |
| `WorkspaceEdit` | 11/11 | — |
| `WorkspaceEditEntryMetadata` | 3/4 | `iconPath` |
| `FileStat` | 4/5 | `permissions` |
| `FileSystemProvider` | 10/10 | — |
| `DocumentFilter` | 3/4 | `notebookType` |
| `CompletionItem` | 16/16 | — (everything is declared). A `range` of `{ inserting, replacing }` follows `editor.suggest.insertMode` (`insert` by default keeps the text right of the cursor); Shift+Enter / Shift+Tab accept with the other mode. Lines 2+ of a multi-line insert text get the indentation of the current line, unless `keepWhitespace`. A commit character of the selected item accepts it and is typed after it, unless `editor.acceptSuggestionOnCommitCharacter` is off. A `Deprecated` tag strikes the label through; `preselect` selects the item among the best matches; the old `textEdit` inserts its text on its range. `additionalTextEdits` works both in the list and when loaded by resolve |
| `QuickPickItem` | 8/9 | `iconPath`. `buttons` is declared but not drawn: `onDidTriggerItemButton` never fires |
| `QuickPickOptions` | 4/8 | `matchOnDescription`, `matchOnDetail`, `prompt`, `ignoreFocusOut` |
| `InputBoxOptions` | 7/8 | `ignoreFocusOut` |
| `DocumentRangeFormattingEditProvider` | 1/2 | `provideDocumentRangesFormattingEdits` |
| `LanguageStatusItem` | 9/10 | `accessibilityInformation` |
| `DataTransferFile` | 3/3 | — (declared for `createFile({ contents })`; there is no drag-and-drop, so such `contents` is ignored) |

## Semantic deviations

The type matches VS Code, the meaning differs:

| symbol | deviation |
| --- | --- |
| `vscode.version` | the version of **Diode**, not of VS Code |
| `contributes.colors` | colors an extension contributes resolve through `ThemeColor` (decorations, tree icons, file decorations), a theme that sets the id wins; the `highContrast`/`highContrastLight` defaults are accepted and ignored: high-contrast themes take `dark`, high-contrast light themes take `light`. An entry with an empty or malformed value is skipped (VS Code paints it red); a reference that never resolves (a cycle, an unknown id) leaves the color unset with a warning in the log. A newly installed extension's colors appear after Reload Window, as its themes do |
| `contributes.snippets` | the snippet files of every installed extension (`language` + `path`; without `language` only a `.code-snippets` file, each snippet's `scope` names its languages) are offered in the suggest widget, as in VS Code: on Ctrl+Space and in quick suggestions, a snippet whose prefix matches the text before the caret (also from a non-word character, as `#region`), every snippet after whitespace, its name and description beside the prefix and its body in the details; accepting it starts a snippet session. `include`/`exclude`, `isFileTemplate` and JSON with comments are read; a file is read on the first request for its language. `editor.snippetSuggestions` and `editor.suggest.showSnippets` apply. With `editor.tabCompletion: "onlySnippets"` a snippet whose prefix ends the text before the caret (back to whitespace) or equals the selection expands on Tab without the popup, several such snippets show the popup with just them; with `"on"` Tab at the end of a word inserts the best suggestion, as in VS Code. The language is the document's, not the embedded language at the caret; the recently used snippets are not sorted first. A newly installed extension's snippets appear after Reload Window |
| `contributes.typescriptServerPlugins` | the built-in TypeScript loads the plugins of every installed extension into tsserver (`name`, probed as `<extension>/node_modules/<name>`; `languages` join the languages whose documents go to the server); with a workspace TypeScript only those with `enableForWorkspaceTypeScriptVersions: true`. Installing or removing an extension that changes the list restarts the server, other installs do not. `configNamespace` is ignored. A plugin is configured as in VS Code, with the `_typescript.configurePlugin(pluginName, configuration)` command or `getAPI(0).configurePlugin` of the extension's `exports` (`getAPI` of another version is `undefined`, `onCompletionAccepted` is not there): the last configuration per plugin wins, reaches a running server at once and every restarted one again. With `diode.lsp.typescript.enabled: false` both accept the call and send nothing |
| `Event<T>` | subscriptions are wrapped in the extension host's own emitter |
| `TextEditorOptions.tabSize`, `insertSpaces` | the getter gives the editor's resolved values, detection included, and an assignment applies to the editor it was made on, whichever is active; `options` is live, as in VS Code: a member written in place (`editor.options.tabSize = 2`) applies, and a `tabSize` that is not a number is no change (`"auto"` does not re-detect and reads as the current number; `insertSpaces: "auto"` is `true`); a value the extension assigned wins over a later change by the user. An editor showing one side of a diff has none until assigned or changed |
| `TextEditorOptions.indentSize` | aliased to `tabSize`; Diode does not distinguish them yet |
| `TextEditor.insertSnippet` | a `SnippetString` from the builders (`appendText`, `appendTabstop`, `appendPlaceholder`, `appendChoice`, `appendVariable`) is the same template as in VS Code, with `$`, `}` and `\` escaped in plain text. The template is parsed with VS Code's snippet grammar (nested placeholders, choices, variables with defaults and transforms, escapes); the text goes in with VS Code's indentation and the caret lands on the first tab stop, a placeholder's text selected, as one undo step. Then the editor is in snippet mode, as in VS Code: Tab and Shift+Tab move between the tab stops, typing goes into every mirror of the current one, reaching `$0` or pressing Escape ends it; the tab stops are highlighted with `editor.snippetTabstopHighlightBackground` (no borders in a terminal, so the final tab stop is not marked). A choice offers its options in a popup, and a placeholder's transform applies on leaving it. Every variable of VS Code's snippet grammar resolves, with defaults and transforms: the file (`TM_FILENAME`, `TM_FILENAME_BASE`, `TM_DIRECTORY`, `TM_DIRECTORY_BASE`, `TM_FILEPATH`, `RELATIVE_FILEPATH`), the selection and the line (`TM_SELECTED_TEXT`, `SELECTION`, `TM_CURRENT_LINE`, `TM_CURRENT_WORD`, `TM_LINE_INDEX`, `TM_LINE_NUMBER`, `CURSOR_INDEX`, `CURSOR_NUMBER`), `CLIPBOARD` (Diode's clipboard, the one `env.clipboard` and copy and paste use; a line per cursor when the counts match), the language's comment tokens (`LINE_COMMENT`, `BLOCK_COMMENT_START`, `BLOCK_COMMENT_END`), date and time (`CURRENT_YEAR` … `CURRENT_TIMEZONE_NAME`, English day and month names), the workspace (`WORKSPACE_NAME`, `WORKSPACE_FOLDER`) and random values (`RANDOM`, `RANDOM_HEX`, `UUID`). Paths are plain file system paths, without `~` for the home directory. If the document or the selection changes while the clipboard is being read, the promise resolves to `false` and nothing is inserted, as in VS Code. The `editor.action.insertSnippet` command takes an inline `snippet` the same way; with `name` (and `langId`, else the file's language) it inserts that snippet of `contributes.snippets`, without arguments it opens the Insert Snippet picker |
| `createTextEditorDecorationType` | a cell has no border: `border*` and `outline*` of a range and of `before`/`after` are not drawn (not faked with an underline either). Lengths of `margin` and `width` become whole cells: `Nch` is N, `Nem`/`Nrem` 2·N, `Npx` N/8, rounded; a `calc()` counts its `ch` addends only; other units and negative lengths are 0. A `width` that rounds to no cell is ignored. A text longer than its `width` is cut, where VS Code lets it spill out of the box. A `width` of a blank swatch is ignored. A gutter icon is reduced to one colored glyph: a single tall `<rect>` is a `▎` bar, a single triangle a `▸`, any other SVG a `●` in its most saturated `fill`/`stroke` color; a PNG, an unreadable file or an SVG without a color is a `●` in the line numbers' color |
| `TextEditor.revealRange` | scrolling is immediate, not smooth, and stops at the end of the document: VS Code's `editor.scrollBeyondLastLine` has no counterpart, so `AtTop` near the end leaves the range lower. An editor showing one side of a diff does not scroll |
| `TextEditorOptions.cursorStyle` | a terminal has three cursor shapes: `LineThin` draws as `Line`, `BlockOutline` as `Block`, `UnderlineThin` as `Underline`. While neither the extension nor `editor.cursorStyle` sets a style, the editor keeps the terminal's own cursor shape, yet the getter reads `Line`, VS Code's default |
| `TextEditorOptions.lineNumbers` | the getter follows `editor.lineNumbers` (`On` by default), but Diode always draws plain line numbers: `Off`, `Relative` and `Interval` are only reported, and an assigned style changes nothing and is not read back |
| `environmentVariableCollection` | the whole API (`replace`/`append`/`prepend`, `get`, `forEach`, iteration, `delete`, `clear`, `description`, `persistent`, `getScoped` per folder). Collections of all extensions are merged as in VS Code and applied to every terminal process (a person's shells, extension terminals, tasks), except terminals with `strictEnv`; `persistent` collections survive a restart and are available in `activate()`. With `applyAtShellIntegration` a mutator is applied by the shell integration script after the user's rc files (`VSCODE_ENV_*`, as in VS Code), so `~/.bashrc` or `fish_user_paths` don't override it; `VSCODE_PYTHON_<SHELL>_ACTIVATE` is accepted only from `ms-python.vscode-python-envs`. Deviations: no "environment is stale" indicator and no relaunch on `terminal.integrated.environmentChangesRelaunch`, the next process gets the new values; `${…}` variables in values are not expanded |
| `SecretStorage` | **unencrypted**: there is no OS keychain, secrets are stored in plain text in `<profileDir>/secrets.json` with `0600` permissions. Everything else follows the contract: `get`/`store`/`delete`/`keys`, `onDidChange` on writes and deletes, values survive a restart, one compartment per extension |
| `Extension.extensionKind` | always `ExtensionKind.UI`, as VS Code prescribes when there is no remote extension host |
| `Extension.activate()` | for an already active extension returns its `exports`; for an inactive one rejects with an explanation (activation is driven by activation events only) |
| namespaces / value types | the runtime may be ahead of the declaration (see `languages.match`) |

## How to read "partial"

"Partial" does not mean "works at half strength", but "the surface is declared, and the members
marked in the comment are stubs". A row's comment names exactly which members are not active, so
that an extension author can check their case in a minute without running Diode.
