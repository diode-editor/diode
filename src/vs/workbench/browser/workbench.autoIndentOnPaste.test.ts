import { TUIPasteEvent } from "@tuidom/core/dom/events/tuiPasteEvent";
import { describe, expect, it } from "vitest";

import type { IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { useBuiltinLanguageEditor } from "../../../TestUtils/builtinLanguageEditor.ts";
import { settle } from "../../../TestUtils/timing.ts";
import { LanguageFeaturesServiceDIToken } from "../../editor/common/services/languageFeatures.ts";
import { ClipboardDIToken } from "../../platform/clipboard/common/iClipboard.ts";

/** Both ways a paste comes in, with the real grammars and language configurations, down to the frame. */
describe("editor.autoIndentOnPaste in the builtin languages", () => {
    const editor = useBuiltinLanguageEditor(["lua", "typescript"]);
    const ON = { "editor.autoIndentOnPaste": true };

    /** The document, checked to be in the frame as it is. */
    function shownText(h: IAppHarness): string {
        h.testApp.render();
        const text = h.activeEditor().getText();
        // An indent guide may stand in the leading whitespace.
        const shown = h.testApp.backend.screenToString().replaceAll("▏", " ");
        text.split("\n").forEach((line, i) => {
            expect(shown).toContain(` ${String(i + 1)}   ${line}`);
        });
        return text;
    }

    async function bracketedPaste(h: IAppHarness, text: string): Promise<void> {
        h.testApp.focusedElement?.dispatchEvent(new TUIPasteEvent(text));
        await settle();
    }

    async function ctrlV(h: IAppHarness, text: string): Promise<void> {
        await h.container.get(ClipboardDIToken).writeText(text);
        h.testApp.sendKey("Ctrl+V");
        await settle();
    }

    const LUA = "if x then\n|\nend";
    const LOOP = "for i = 1, 2 do\n    print(i)\nend";
    const INDENTED = "if x then\n    for i = 1, 2 do\n        print(i)\n    end\nend";
    const AS_IS = `if x then\n${LOOP}\nend`;

    it.each([
        ["bracketed paste", bracketedPaste],
        ["Ctrl+V", ctrlV],
    ])(
        "%s: a Lua block goes under its `if`; one undo takes the indentation, the next the text",
        async (_name, paste) => {
            const h = editor.open("a.lua", LUA, ON);
            await paste(h, LOOP);
            expect(shownText(h)).toBe(INDENTED);
            h.testApp.sendKey("Ctrl+Z");
            expect(shownText(h)).toBe(AS_IS);
            h.testApp.sendKey("Ctrl+Z");
            expect(shownText(h)).toBe("if x then\n\nend");
        },
    );

    it("a paste the providers leave to the editor is indented too", async () => {
        const h = editor.open("a.lua", LUA, ON);
        h.container.get(LanguageFeaturesServiceDIToken).documentPasteEditProvider.register("*", {
            copyMimeTypes: [],
            pasteMimeTypes: ["text/plain"],
            providedPasteEditKinds: [],
            provideDocumentPasteEdits: () => Promise.resolve(null),
        });
        await bracketedPaste(h, LOOP);
        expect(shownText(h)).toBe(INDENTED);
    });

    it("off by default; the setting of the language beats the plain one", async () => {
        const plain = editor.open("a.lua", LUA);
        await bracketedPaste(plain, LOOP);
        expect(shownText(plain)).toBe(AS_IS);
        const lua = editor.open("a.lua", LUA, { "[lua]": ON });
        await bracketedPaste(lua, LOOP);
        expect(shownText(lua)).toBe(INDENTED);
    });

    it("editor.autoIndentOnPasteWithinString: false leaves a multi-line string alone", async () => {
        const text = "function f() {\n    return `\n|\n`;\n}";
        const pasteInto = async (settings: Record<string, unknown>) => {
            const h = editor.open("a.ts", text, settings);
            await bracketedPaste(h, "some text");
            return shownText(h).split("\n")[2];
        };
        expect(await pasteInto({ ...ON, "editor.autoIndentOnPasteWithinString": false })).toBe("some text");
        expect(await pasteInto(ON)).toBe("    some text");
    });
});
