import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createTestConfigurationService } from "../../../../../TestUtils/testConfigurationService.ts";
import type { ICancellationToken } from "../../../../base/common/cancellation.ts";
import { Uri } from "../../../../base/common/uri.ts";
import { createRange } from "../../../../editor/common/core/iRange.ts";
import { createSelection } from "../../../../editor/common/core/iSelection.ts";
import type { ITextEdit } from "../../../../editor/common/core/iTextEdit.ts";
import type { IFormattingRequest } from "../../../../editor/common/languages/iFormattingSource.ts";
import { LanguageFeaturesServiceDIToken } from "../../../../editor/common/services/languageFeatures.ts";
import { LanguageFeaturesService } from "../../../../editor/common/services/languageFeaturesService.ts";
import { IConfigurationServiceDIToken } from "../../../../platform/configuration/common/iConfigurationServiceDIToken.ts";
import { Container } from "../../../../platform/instantiation/common/diContainer.ts";
import { parseChord, parseKeybinding } from "../../../../platform/keybinding/common/keybindingRegistry.ts";
import type { IEditorService } from "../../../services/editor/common/editorService.ts";
import { EditorServiceDIToken } from "../../../services/editor/common/editorService.ts";
import { type StatusBarService, StatusBarServiceDIToken } from "../../../services/statusbar/common/statusBarService.ts";

import { formatDocumentAction, formatSelectionAction } from "./formatActions.ts";

interface ISelectionLike {
    anchor: { line: number; character: number };
    active: { line: number; character: number };
}

interface ISetup {
    accessor: Container;
    applied: { edits: readonly ITextEdit[]; label: string }[];
    notices: string[];
    requests: IFormattingRequest[];
    selections(): readonly ISelectionLike[];
    setText(next: string): void;
    contentListenerCount(): number;
    dropActiveEditor(): void;
    swapActiveEditor(): void;
}

type FakeFormatter = (request: IFormattingRequest, token: ICancellationToken) => Promise<readonly ITextEdit[]>;

function makeSetup(
    source: FakeFormatter | undefined,
    options: {
        selection?: ISelectionLike;
        selections?: ISelectionLike[];
        noSelections?: boolean;
        selector?: string;
        settings?: Record<string, unknown>;
        extensionId?: string;
    } = {},
): ISetup {
    let text = "const  a=1;\nsecond line\nthird";
    const applied: { edits: readonly ITextEdit[]; label: string }[] = [];
    const requests: IFormattingRequest[] = [];
    const contentListeners = new Set<() => void>();
    // Model version: the request carries it instead of the text; a document edit bumps it.
    const document = { versionId: 1 };
    const editor = {
        uri: Uri.file("/proj/a.py"),
        languageId: "python",
        getText: () => text,
        model: { document },
        onDidChangeContent: (listener: () => void) => {
            contentListeners.add(listener);
            return { dispose: () => contentListeners.delete(listener) };
        },
        viewState: {
            tabSize: 2,
            insertSpaces: true,
            selections: options.noSelections
                ? []
                : (options.selections ?? [
                      options.selection ?? { anchor: { line: 0, character: 0 }, active: { line: 0, character: 0 } },
                  ]),
        },
        applyExternalEdits: (edits: readonly ITextEdit[], label: string) => {
            applied.push({ edits, label });
        },
    };
    let active: unknown = editor;
    const languageFeatures = new LanguageFeaturesService();
    if (source !== undefined) {
        const selector = options.selector ?? "*";
        const format = (request: IFormattingRequest, token: ICancellationToken): Promise<readonly ITextEdit[]> => {
            requests.push(request);
            return source(request, token);
        };
        const { extensionId } = options;
        languageFeatures.documentFormattingEditProvider.register(selector, {
            extensionId,
            provideDocumentFormattingEdits: format,
        });
        languageFeatures.documentRangeFormattingEditProvider.register(selector, {
            extensionId,
            provideDocumentRangeFormattingEdits: format,
        });
    }
    const group = {
        getActiveEditor: () => active,
    } as unknown as IEditorService;
    const notices: string[] = [];
    const statusBar = {
        addEntry: (entry: { id: string; text: string }) => {
            notices.push(`${entry.id}: ${entry.text}`);
            return { dispose: () => undefined };
        },
    } as unknown as StatusBarService;

    const accessor = new Container();
    accessor.bind(EditorServiceDIToken, () => group);
    accessor.bind(StatusBarServiceDIToken, () => statusBar);
    accessor.bind(LanguageFeaturesServiceDIToken, () => languageFeatures);
    accessor.bind(IConfigurationServiceDIToken, () => createTestConfigurationService(options.settings));
    return {
        accessor,
        applied,
        notices,
        requests,
        selections: () => editor.viewState.selections,
        setText: (next) => {
            text = next;
            document.versionId++;
            for (const listener of [...contentListeners]) listener();
        },
        contentListenerCount: () => contentListeners.size,
        dropActiveEditor: () => {
            active = null;
        },
        swapActiveEditor: () => {
            active = { ...editor };
        },
    };
}

const EDIT: ITextEdit = { range: createRange(0, 5, 0, 7), text: " " };

beforeEach(() => {
    vi.useFakeTimers();
});
afterEach(() => {
    vi.useRealTimers();
});

describe("editor.defaultFormatter in the format commands", () => {
    const BAD =
        "formatting.notice: Extension 'acme.gone' is configured as formatter but not available. " +
        "Select a different default formatter to continue.";

    it("the formatter named for the editor's language formats, in both commands", async () => {
        const setup = makeSetup(() => Promise.resolve([EDIT]), {
            extensionId: "acme.fmt",
            settings: { "editor.defaultFormatter": "acme.gone", "[python]": { "editor.defaultFormatter": "acme.fmt" } },
        });
        await formatDocumentAction.run(setup.accessor);
        await formatSelectionAction.run(setup.accessor);
        expect(setup.applied.map((step) => step.label)).toEqual(["Format Document", "Format Selection"]);
        expect(setup.notices).toEqual([]);
    });

    it("a named formatter that is missing says so and leaves the text alone, in both commands", async () => {
        const setup = makeSetup(() => Promise.resolve([EDIT]), {
            extensionId: "acme.fmt",
            settings: { "editor.defaultFormatter": "acme.gone" },
        });
        await formatDocumentAction.run(setup.accessor);
        await formatSelectionAction.run(setup.accessor);
        expect(setup.applied).toEqual([]);
        expect(setup.requests).toEqual([]);
        expect(setup.notices).toEqual([BAD, BAD]);
    });
});

describe("editor.action.formatDocument", () => {
    it("applies provider edits in one batch labeled Format Document", async () => {
        const setup = makeSetup(() => Promise.resolve([EDIT]), {
            selection: { anchor: { line: 0, character: 7 }, active: { line: 0, character: 7 } },
        });
        // An edit before the command bumps the version: the request takes the current one, not the initial.
        setup.setText("const  a=1;\nsecond line\nthird");
        await formatDocumentAction.run(setup.accessor);
        expect(setup.applied).toEqual([{ edits: [EDIT], label: "Format Document" }]);
        expect(setup.notices).toEqual([]);
        expect(setup.contentListenerCount()).toBe(0);
        // After applying the cursor is at its previous place, not a cursor per
        // edit (applyEdits' multi-cursor semantics don't fit a formatter).
        expect(setup.selections()).toEqual([createSelection(0, 7, 0, 7)]);
        // The request carries the model version (not the text) and the active editor's
        // indentation options, WITHOUT range (strict: even `range: undefined` is an extra key).
        expect(setup.requests).toStrictEqual([
            {
                uri: Uri.file("/proj/a.py").toString(),
                languageId: "python",
                versionId: 2,
                tabSize: 2,
                insertSpaces: true,
            },
        ]);
    });

    it("without a formatter for the document shows 'no formatter' and changes nothing", async () => {
        const noSource = makeSetup(undefined);
        await formatDocumentAction.run(noSource.accessor);
        expect(noSource.applied).toEqual([]);
        expect(noSource.notices).toEqual(["formatting.notice: No formatter for 'python' installed"]);

        // There is a formatter, but for another language: it isn't even called.
        const foreign = makeSetup(() => Promise.resolve([EDIT]), { selector: "typescript" });
        await formatDocumentAction.run(foreign.accessor);
        await formatSelectionAction.run(foreign.accessor);
        expect(foreign.requests).toEqual([]);
        expect(foreign.applied).toEqual([]);
        expect(foreign.notices).toEqual([
            "formatting.notice: No formatter for 'python' installed",
            "formatting.notice: No formatter for 'python' installed",
        ]);
    });

    it("an empty response is a silent no-op: no edits, no message", async () => {
        const setup = makeSetup(() => Promise.resolve([]));
        await formatDocumentAction.run(setup.accessor);
        expect(setup.applied).toEqual([]);
        expect(setup.notices).toEqual([]);
    });

    it("a stale response is dropped: the text or the tab changed while waiting", async () => {
        const changedText = makeSetup(() => Promise.resolve([EDIT]));
        const run = formatDocumentAction.run(changedText.accessor);
        changedText.setText("mutated while waiting");
        await run;
        expect(changedText.applied).toEqual([]);

        const swapped = makeSetup(() => Promise.resolve([EDIT]));
        const run2 = formatDocumentAction.run(swapped.accessor);
        swapped.swapActiveEditor();
        await run2;
        expect(swapped.applied).toEqual([]);
    });

    it("an edit during the request also cancels the formatter's work", async () => {
        let seen: ICancellationToken | null = null;
        const setup = makeSetup((_request, token) => {
            seen = token;
            return Promise.resolve([EDIT]);
        });
        const run = formatDocumentAction.run(setup.accessor);
        expect(seen!.isCancellationRequested).toBe(false);

        setup.setText("mutated while waiting");
        expect(seen!.isCancellationRequested).toBe(true);
        await run;
    });

    it("the cursor after formatting is clamped to the new text; without selections it is (0,0)", async () => {
        const outOfRange = makeSetup(() => Promise.resolve([EDIT]), {
            selection: { anchor: { line: 99, character: 50 }, active: { line: 99, character: 50 } },
        });
        await formatDocumentAction.run(outOfRange.accessor);
        // The fake's text doesn't change: 3 lines, the last is "third" (5 chars).
        expect(outOfRange.selections()).toEqual([createSelection(2, 5, 2, 5)]);

        const noSelections = makeSetup(() => Promise.resolve([EDIT]), { noSelections: true });
        await formatDocumentAction.run(noSelections.accessor);
        expect(noSelections.selections()).toEqual([createSelection(0, 0, 0, 0)]);
    });

    it("without an active editor: a silent exit, the source is not queried", async () => {
        const setup = makeSetup(() => Promise.resolve([EDIT]));
        setup.dropActiveEditor();
        await formatDocumentAction.run(setup.accessor);
        expect(setup.requests).toEqual([]);
        expect(setup.applied).toEqual([]);
        expect(setup.notices).toEqual([]);
    });
});

describe("format command metadata", () => {
    it("palette/keybindings/when are pinned: a user contract, not decoration", () => {
        expect(formatDocumentAction.id).toBe("editor.action.formatDocument");
        expect(formatDocumentAction.title).toBe("Format Document");
        expect(formatDocumentAction.when).toBe("textInputFocus && !editorReadonly");
        // Primary is the chord reachable everywhere: it's the one shown in the command palette and
        // menus where Shift+Alt+F doesn't get through. The canonical one is behind the tier gate.
        expect(formatDocumentAction.keybinding).toEqual(parseChord("ctrl+k ctrl+e"));
        expect(formatDocumentAction.keybindings).toEqual([
            { keys: parseKeybinding("shift+alt+f"), when: "tier != 'legacy'" },
        ]);

        expect(formatSelectionAction.id).toBe("editor.action.formatSelection");
        expect(formatSelectionAction.title).toBe("Format Selection");
        expect(formatSelectionAction.when).toBe("textInputFocus && !editorReadonly");
        expect(formatSelectionAction.keybinding).toEqual(parseChord("mod+k mod+f"));
    });
});

describe("editor.action.formatSelection", () => {
    it("a non-empty selection (including a reversed one) is sent as a normalized range", async () => {
        const forward = makeSetup(() => Promise.resolve([]), {
            selection: { anchor: { line: 1, character: 1 }, active: { line: 2, character: 3 } },
        });
        await formatSelectionAction.run(forward.accessor);
        expect(forward.requests[0].range).toEqual(createRange(1, 1, 2, 3));

        const setup = makeSetup(() => Promise.resolve([EDIT]), {
            // Reversed: cursor ABOVE the anchor, so the bounds swap.
            selection: { anchor: { line: 2, character: 3 }, active: { line: 1, character: 1 } },
        });
        await formatSelectionAction.run(setup.accessor);
        expect(setup.requests[0].range).toEqual(createRange(1, 1, 2, 3));
        expect(setup.applied).toEqual([{ edits: [EDIT], label: "Format Selection" }]);
    });

    it("formats every selection: one request per range in document order, all edits in one step", async () => {
        const second: ITextEdit = { range: createRange(2, 0, 2, 1), text: "T" };
        const setup = makeSetup((request) => Promise.resolve(request.range?.start.line === 2 ? [second] : [EDIT]), {
            selections: [
                { anchor: { line: 2, character: 1 }, active: { line: 2, character: 4 } },
                // Empty: the whole cursor line, "const  a=1;".
                { anchor: { line: 0, character: 3 }, active: { line: 0, character: 3 } },
            ],
        });
        await formatSelectionAction.run(setup.accessor);
        expect(setup.requests.map((request) => request.range)).toEqual([
            createRange(0, 0, 0, 11),
            createRange(2, 1, 2, 4),
        ]);
        expect(setup.applied).toEqual([{ edits: [EDIT, second], label: "Format Selection" }]);
    });

    it("every selection is kept after formatting, each clamped to the new text", async () => {
        const setup = makeSetup(() => Promise.resolve([EDIT]), {
            selections: [
                { anchor: { line: 0, character: 3 }, active: { line: 0, character: 40 } },
                { anchor: { line: 2, character: 1 }, active: { line: 2, character: 1 } },
            ],
        });
        await formatSelectionAction.run(setup.accessor);
        // The fake's text doesn't change: line 0 is "const  a=1;" (11 chars).
        expect(setup.selections()).toEqual([createSelection(0, 3, 0, 11), createSelection(2, 1, 2, 1)]);
    });

    it("an empty selection means the whole cursor line", async () => {
        const setup = makeSetup(() => Promise.resolve([]), {
            selection: { anchor: { line: 1, character: 4 }, active: { line: 1, character: 4 } },
        });
        await formatSelectionAction.run(setup.accessor);
        // Line 1 is "second line" (11 chars).
        expect(setup.requests[0].range).toEqual(createRange(1, 0, 1, 11));
    });

    it("edges: a view without selections gives line 0; a cursor past the text gives an empty range", async () => {
        // Empty selection list (never happens in a live editor, defensive branch):
        // the default empty position (0,0) is line 0 ("const  a=1;", 11 chars).
        const noSelections = makeSetup(() => Promise.resolve([]), { noSelections: true });
        await formatSelectionAction.run(noSelections.accessor);
        expect(noSelections.requests[0].range).toEqual(createRange(0, 0, 0, 11));

        const outOfRange = makeSetup(() => Promise.resolve([]), {
            selection: { anchor: { line: 99, character: 0 }, active: { line: 99, character: 0 } },
        });
        await formatSelectionAction.run(outOfRange.accessor);
        expect(outOfRange.requests[0].range).toEqual(createRange(99, 0, 99, 0));
    });
});
