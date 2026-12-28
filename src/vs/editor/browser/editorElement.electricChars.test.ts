import { TUIKeyboardEvent } from "@tuidom/core/dom/events/tuiKeyboardEvent";
import { afterEach, describe, expect, it, vi } from "vitest";

import { encodedResult, tokenMetadata } from "../../../TestUtils/encodedTokens.ts";
import { EditorAutoIndentStrategy } from "../common/config/editorOptions.ts";
import { createCursorSelection, createSelection, type ISelection } from "../common/core/iSelection.ts";
import { StandardTokenType } from "../common/encodedTokenAttributes.ts";
import type { ITokenizationSupport } from "../common/languages.ts";
import { NULL_STATE } from "../common/languages/iState.ts";
import {
    EMPTY_LANGUAGE_CONFIGURATION,
    type IResolvedLanguageConfiguration,
} from "../common/languages/languageConfiguration.ts";
import { TextDocument } from "../common/model/textDocument.ts";
import { DocumentTokenStore } from "../common/tokens/documentTokenStore.ts";
import { EditorViewState } from "../common/viewModel/editorViewState.ts";

import { EditorElement } from "./editorElement.ts";

const LANGUAGE: IResolvedLanguageConfiguration = {
    ...EMPTY_LANGUAGE_CONFIGURATION,
    brackets: [
        ["{", "}"],
        ["(", ")"],
        ["begin", "end"],
        ["if", "end if"],
    ],
};

interface IOptions {
    readonly selections?: ISelection[];
    readonly language?: Partial<IResolvedLanguageConfiguration>;
    readonly tokenizer?: ITokenizationSupport;
    /** `false`: the background tokenizer has not reached the last line yet. */
    readonly tokenized?: boolean;
    readonly insertSpaces?: boolean;
    readonly autoIndent?: EditorAutoIndentStrategy;
}

let store: DocumentTokenStore | undefined;

afterEach(() => {
    vi.restoreAllMocks();
    store?.dispose();
    store = undefined;
});

/** By default the cursor is at the end of the last line. */
function makeEditor(text: readonly string[], options: IOptions = {}) {
    const document = new TextDocument(text.join("\n"));
    const last = text.length - 1;
    const viewState = new EditorViewState(
        document,
        options.selections ?? [createCursorSelection(last, text[last].length)],
    );
    viewState.viewportWidth = 80;
    viewState.viewportHeight = 20;
    viewState.detectIndentation = false;
    viewState.insertSpaces = options.insertSpaces ?? true;
    viewState.tabSize = 4;
    viewState.autoIndent = options.autoIndent ?? EditorAutoIndentStrategy.Full;
    if (options.tokenizer !== undefined) {
        store = new DocumentTokenStore(document, options.tokenizer);
        viewState.tokenStore = store;
        if (options.tokenized !== false) store.forceTokenization(last);
    }
    const editor = new EditorElement(viewState);
    editor.viewState.languageConfigurationSource = () => ({ ...LANGUAGE, ...options.language });
    return {
        editor,
        viewState,
        lines: () => document.getText().split("\n"),
        cursors: () => viewState.selections.map(({ active }) => [active.line, active.character]),
        type: (keys: string) => {
            for (const key of keys) editor.dispatchEvent(new TUIKeyboardEvent("keypress", { key }));
        },
    };
}

/** The last line after `keys` typed at its end. */
function lastLine(text: readonly string[], keys: string, options?: IOptions): string {
    const made = makeEditor(text, options);
    made.type(keys);
    return made.lines()[text.length - 1];
}

/** `"…"` is a string, `#…` a comment, `/…/` a regex; the rest is code. */
const tokenizer: ITokenizationSupport = {
    getInitialState: () => NULL_STATE,
    tokenizeEncoded: (line, _hasEOL, state) => {
        const tokens: [number, number][] = [[0, tokenMetadata()]];
        for (const match of line.matchAll(/"[^"]*"|\/[^/]*\/|#.*/g)) {
            const tokenType = match[0].startsWith('"')
                ? StandardTokenType.String
                : match[0].startsWith("#")
                  ? StandardTokenType.Comment
                  : StandardTokenType.RegEx;
            tokens.push([match.index, tokenMetadata({ tokenType })]);
            tokens.push([match.index + match[0].length, tokenMetadata()]);
        }
        return encodedResult(tokens, state);
    },
};

describe("EditorElement — electric brackets", () => {
    it("[api:LanguageConfiguration.brackets] a closing bracket goes under the line with the opening one", () => {
        const { type, lines, cursors } = makeEditor(["  foo(a, {", "      b", "          "]);
        type("}");
        expect(lines()).toEqual(["  foo(a, {", "      b", "  }"]);
        expect(cursors()).toEqual([[2, 3]]);
    });

    it("the line may move deeper as well", () => {
        expect(lastLine(["    {", ""], "}")).toBe("    }");
    });

    it("nested pairs and other brackets in between are skipped", () => {
        expect(lastLine(["{", "  {", "    { } (", "    }", "        "], "}")).toBe("}");
        expect(lastLine(["  {", "    } {", "        "], "}")).toBe("    }");
    });

    it("the last opening bracket of a line is the closest one", () => {
        expect(lastLine([" (", "  ( ) ( (", "      )", "      "], ")")).toBe("  )");
    });

    it("a word bracket works on its last letter, the case of the rest does not matter", () => {
        expect(lastLine(["  begin", "      "], "en")).toBe("      en");
        expect(lastLine(["  begin", "      "], "end")).toBe("  end");
        expect(lastLine(["  Begin", "      "], "ENd")).toBe("  ENd");
        expect(lastLine(["  beginner", "      "], "end")).toBe("      end");
    });

    it("the letters typed before the last one are tokenized first", () => {
        expect(lastLine(["  begin", "      "], "end", { tokenizer })).toBe("  end");
    });

    it("a longer bracket that contains this one is not taken for it", () => {
        expect(lastLine(["  begin", "    if", "    end if", "        "], "end")).toBe("  end");
    });

    it("nothing opens it: the line stays", () => {
        expect(lastLine(["{", "}", "    "], "}")).toBe("    }");
        expect(lastLine(["(", "    "], "}")).toBe("    }");
        expect(lastLine(["    "], "}")).toBe("    }");
    });

    it("other text before the bracket: the line stays", () => {
        expect(lastLine(["{", "    a"], "}")).toBe("    a}");
    });

    it("a character that ends no closing bracket moves nothing", () => {
        expect(lastLine(["{", "    }"], ";")).toBe("    };");
        expect(lastLine(["{", "    "], "{")).toBe("    {");
    });

    it("the opening bracket does not count in a string, a comment or a regex", () => {
        const text = ["{", '  "{"', "    /{/", "      # {", "        "];
        expect(lastLine(text, "}", { tokenizer })).toBe("}");
        expect(lastLine(["{", ' {  "}"', "        "], "}", { tokenizer })).toBe(" }");
    });

    it("a bracket typed inside a comment moves nothing", () => {
        const comment: ITokenizationSupport = {
            getInitialState: () => NULL_STATE,
            tokenizeEncoded: (line, _hasEOL, state) =>
                encodedResult(
                    [[0, tokenMetadata(line === "{" ? {} : { tokenType: StandardTokenType.Comment })]],
                    state,
                ),
        };
        expect(lastLine(["{", "    "], "}", { tokenizer: comment })).toBe("    }");
    });

    it("the text after the cursor stays after it, the whitespace before it goes", () => {
        const { type, lines, cursors } = makeEditor(["{", "        ;"], { selections: [createCursorSelection(1, 4)] });
        type("}");
        expect(lines()).toEqual(["{", "}    ;"]);
        expect(cursors()).toEqual([[1, 1]]);
    });

    it("an opening bracket after the cursor is not the pair", () => {
        const { type, lines } = makeEditor(["{", "    else {"], { selections: [createCursorSelection(1, 4)] });
        type("}");
        expect(lines()).toEqual(["{", "}else {"]);
    });

    it("the indentation follows insertSpaces and tabSize", () => {
        expect(lastLine(["\t{", "            "], "}")).toBe("    }");
        expect(lastLine(["    {", "\t\t\t"], "}", { insertSpaces: false })).toBe("\t}");
    });

    it("editor.autoIndent does not matter", () => {
        expect(lastLine(["{", "    "], "}", { autoIndent: EditorAutoIndentStrategy.None })).toBe("}");
    });

    it("several cursors type the character as it is", () => {
        const { type, lines } = makeEditor(["{", "    ", "    "], {
            selections: [createCursorSelection(1, 4), createCursorSelection(2, 4)],
        });
        type("}");
        expect(lines()).toEqual(["{", "    }", "    }"]);
    });

    it("a selection is replaced or surrounded, its line stays", () => {
        const selections = [createSelection(1, 4, 1, 5)];
        const replaced = makeEditor(["{", "    a"], { selections });
        replaced.type("}");
        expect(replaced.lines()).toEqual(["{", "    }"]);
        const surrounded = makeEditor(["{", "    a"], { selections, language: { surroundingPairs: [["}", "}"]] } });
        surrounded.type("}");
        expect(surrounded.lines()).toEqual(["{", "    }a}"]);
    });

    it("an auto-closed bracket is typed over, its line stays", () => {
        const { type, lines, cursors } = makeEditor(["{", "    }"], {
            selections: [createCursorSelection(1, 4)],
            language: { autoClosingPairs: [{ open: "{", close: "}", notIn: [] }] },
        });
        type("}");
        expect(lines()).toEqual(["{", "    }"]);
        expect(cursors()).toEqual([[1, 5]]);
    });

    it("a language without brackets has no electric characters", () => {
        expect(lastLine(["{", "    "], "}", { language: { brackets: undefined } })).toBe("    }");
    });

    it("the character and the indentation are one undo step", () => {
        const { editor, viewState, type, lines, cursors } = makeEditor(["{", "    "]);
        type("}");
        expect(editor.undoManager.canJoinStep()).toBe(true);
        editor.undoManager.undo(viewState);
        expect(lines()).toEqual(["{", "    "]);
        expect(cursors()).toEqual([[1, 4]]);
        editor.undoManager.redo(viewState);
        expect(lines()).toEqual(["{", "}"]);
    });

    it("onDidType fires once", () => {
        const { editor, type } = makeEditor(["{", "    "]);
        const typed = vi.fn();
        editor.onDidType(typed);
        type("}");
        expect(typed.mock.calls).toEqual([["}"]]);
    });

    it("a read-only editor stays as it is", () => {
        const { viewState, type, lines } = makeEditor(["{", "    "]);
        viewState.readOnly = true;
        type("}");
        expect(lines()).toEqual(["{", "    "]);
    });

    it("a line not cheap to tokenize keeps its indentation", () => {
        expect(lastLine(["{", "", "    "], "}", { tokenizer, tokenized: false })).toBe("    }");
        expect(lastLine(["{", "", "    "], "}", { tokenizer })).toBe("}");
    });

    it("the search for the opening bracket takes half a second at most", () => {
        let now = 0;
        vi.spyOn(Date, "now").mockImplementation(() => (now += 250));
        expect(lastLine(["{", "", "    "], "}")).toBe("}");
        expect(lastLine(["{", "", "", "    "], "}")).toBe("    }");
    });
});
