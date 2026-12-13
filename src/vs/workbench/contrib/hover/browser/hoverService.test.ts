import { Size } from "@tuidom/core/common/geometryPromitives";
import type { MouseToken } from "@tuidom/core/input/rawTerminalToken";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../../../TestUtils/AppTestHarness.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../../../TestUtils/TempWorkspace.ts";
import { flushMicrotasks } from "../../../../../TestUtils/timing.ts";
import type { ICancellationToken } from "../../../../base/common/cancellation.ts";
import type { IDisposable } from "../../../../base/common/lifecycle.ts";
import { EditorElement } from "../../../../editor/browser/editorElement.ts";
import { createRange } from "../../../../editor/common/core/iRange.ts";
import { createTextEdit } from "../../../../editor/common/core/iTextEdit.ts";
import type { HoverProvider, ICoreHover } from "../../../../editor/common/languages/iHoverSource.ts";
import { TextDocument } from "../../../../editor/common/model/textDocument.ts";
import { LanguageFeaturesServiceDIToken } from "../../../../editor/common/services/languageFeatures.ts";
import { EditorViewState } from "../../../../editor/common/viewModel/editorViewState.ts";
import { ContextKeyService } from "../../../../platform/contextkey/common/contextKeyService.ts";
import { MarkerSeverity } from "../../../../platform/markers/common/iMarker.ts";
import { MarkerServiceDIToken } from "../../../../platform/markers/common/markerService.ts";
import { serializeHoverContents } from "../../../api/common/extHostTypeConverters.ts";
import { MarkdownString } from "../../../api/common/vscodeTypes.ts";
import { EditorServiceDIToken } from "../../../services/editor/common/editorService.ts";
import { FocusTrackerDIToken } from "../../../services/focus/browser/focusTracker.ts";

import { HoverComponentDIToken } from "./hoverComponent.ts";
import { HoverServiceDIToken } from "./hoverService.ts";

/** What ShellCheck 0.48.4 sends with `shellcheck.markdownDiagnostics` (src/markdown-diagnostics.ts). */
const SHELLCHECK_HEADER =
    '<span style="color:var(--vscode-editorWarning-foreground);"><span class="codicon codicon-warning"></span> <strong>Warning</strong></span> <span style="color:var(--vscode-descriptionForeground);">(SC2086)</span> <a href="https://www.shellcheck.net/wiki/SC2086" title="Open ShellCheck rule documentation"><span class="codicon codicon-link-external"></span></a> <span class="codicon codicon-none"></span>';
const SHELLCHECK_HOVER = SHELLCHECK_HEADER + "\n\nDouble quote to prevent globbing and word splitting\\.";

describe("HoverService — showing and closing the popup", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;

    beforeEach(() => {
        ws = createTempWorkspace({
            prefix: "diode-hover-",
            files: {
                "main.ts": "const answer = compute();\nconst other = 1;\n",
                "other.ts": "export const other = 1;\n",
            },
        });
        h = createAppTestHarness({ workspaceFolder: ws.dir, size: new Size(80, 24) });
        h.workbench.openFile(ws.path("main.ts"));
        h.workbench.focusEditor();
    });

    afterEach(() => {
        h.dispose();
        ws.dispose();
    });

    const group = () => h.container.get(EditorServiceDIToken);
    const service = () => h.container.get(HoverServiceDIToken);
    const component = () => h.container.get(HoverComponentDIToken);

    const hoverOf = (contents: string[]): ICoreHover => ({ contents });

    let providers: IDisposable[] = [];
    const useProvider = (provideHover: HoverProvider["provideHover"]): void => {
        for (const provider of providers) provider.dispose();
        providers = [h.container.get(LanguageFeaturesServiceDIToken).hoverProvider.register("*", { provideHover })];
    };
    /** Register in reverse: with equal score the registry puts the later registration first. */
    const useHovers = (...hovers: ICoreHover[]): void => {
        for (const provider of providers) provider.dispose();
        const registry = h.container.get(LanguageFeaturesServiceDIToken).hoverProvider;
        providers = hovers
            .toReversed()
            .map((hover) => registry.register("*", { provideHover: () => Promise.resolve(hover) }));
    };

    it("shows the popup with markdown-stripped content at the cursor", async () => {
        useHovers(hoverOf(["```ts\nconst answer: number\n```", "Documentation for **answer**"]));

        const keys = new ContextKeyService();
        service().updateContextKeys(keys);
        expect(keys.get("editorHoverVisible")).toBe(false);

        await service().showHover();

        expect(service().isOpen()).toBe(true);
        service().updateContextKeys(keys);
        expect(keys.get("editorHoverVisible")).toBe(true);
        const lines = component().view.linesFor(60);
        expect(lines).toContain("const answer: number");
        expect(lines).toContain("Documentation for answer");
        expect(group().getActiveEditor()).not.toBeNull();
    });

    it("closing the popup cancels the request at the provider too", async () => {
        const tokens: ICancellationToken[] = [];
        useProvider((_request, token) => {
            tokens.push(token);
            return new Promise(() => undefined);
        });

        void service().showHover();
        expect(tokens.map((token) => token.isCancellationRequested)).toEqual([false]);

        service().close();
        expect(tokens.map((token) => token.isCancellationRequested)).toEqual([true]);
    });

    describe("diagnostics under the caret (upstream MarkerHoverParticipant)", () => {
        const mark = (startCharacter: number, endCharacter: number, extra = {}): void => {
            const uri = group().getActiveEditor()?.uri.toString() ?? "";
            h.container.get(MarkerServiceDIToken).changeOne("shellcheck", uri, [
                {
                    severity: MarkerSeverity.Info,
                    range: createRange(0, startCharacter, 0, endCharacter),
                    message: "Double quote it.",
                    ...extra,
                },
            ]);
        };

        it("with no provider at all the popup reaches the frame: message and source(code)", async () => {
            mark(0, 5, { source: "shellcheck", code: "SC2086" });

            await service().showHover();
            h.testApp.render();

            expect(h.testApp.backend.screenToString()).toContain("Double quote it. shellcheck(SC2086)");
        });

        describe("in a terminal narrower than the popup", () => {
            // 66 characters: one row at the popup's full width, two rows in a 50-column terminal.
            const message = "Iterating over ls output is fragile. Use globs.";

            beforeEach(() => {
                h.dispose();
                h = createAppTestHarness({ workspaceFolder: ws.dir, size: new Size(50, 20) });
                h.workbench.openFile(ws.path("main.ts"));
                h.workbench.focusEditor();
            });

            it("a diagnostic keeps the end of its message and its code in the frame", async () => {
                mark(0, 5, { message, source: "shellcheck", code: "SC2045" });

                await service().showHover();
                h.testApp.render();

                const frame = h.testApp.backend.screenToString();
                expect(frame).toContain("globs.");
                expect(frame).toContain("shellcheck(SC2045)");
            });

            it("a provider's answer keeps its end in the frame", async () => {
                useHovers(hoverOf(["Iterating over ls output is fragile. Use globs. shellcheck(SC2045)"]));

                await service().showHover();
                h.testApp.render();

                expect(h.testApp.backend.screenToString()).toContain("shellcheck(SC2045)");
            });
        });

        it("ShellCheck's markdownDiagnostics block reaches the frame as text below the diagnostic", async () => {
            mark(0, 5, { source: "shellcheck", code: "SC2086" });
            useHovers(hoverOf([SHELLCHECK_HOVER]));

            await service().showHover();
            h.testApp.render();

            const rows = h.testApp.backend
                .screenToString()
                .split("\n")
                .map((row) => row.trim());
            const header = rows.findIndex((row) => row.includes("Warning (SC2086)"));
            expect(header).toBeGreaterThan(
                rows.findIndex((row) => row.includes("Double quote it. shellcheck(SC2086)")),
            );
            expect(rows[header + 2]).toContain("Double quote to prevent globbing and word splitting.");
            const frame = rows.join("\n");
            for (const raw of ["<", ">", "codicon", "&nbsp;", "\\."]) expect(frame).not.toContain(raw);
        });

        it("a bare message has no trailing origin", async () => {
            mark(0, 5);

            await service().showHover();

            expect(component().view.linesFor(30)).toEqual(["Double quote it."]);
        });

        it("goes above the answers of the providers", async () => {
            useHovers(hoverOf(["from provider"]));
            mark(0, 5);

            await service().showHover();

            expect(component().view.linesFor(20)).toEqual(["Double quote it.", "─".repeat(20), "from provider"]);
        });

        it("a marker away from the caret stays out, as does one of another file", async () => {
            mark(3, 5);
            h.container
                .get(MarkerServiceDIToken)
                .changeOne("other", "file:///elsewhere.ts", [
                    { severity: MarkerSeverity.Info, range: createRange(0, 0, 0, 5), message: "elsewhere" },
                ]);

            await service().showHover();

            expect(service().isOpen()).toBe(false);
        });
    });

    it("several providers: one block each, separated by a line", async () => {
        useHovers(hoverOf(["first provider"]), hoverOf(["second provider"]));

        await service().showHover();

        const lines = component().view.linesFor(30);
        expect(lines[0]).toBe("first provider");
        expect(lines[1]).toBe("─".repeat(30));
        expect(lines[2]).toBe("second provider");
    });

    it("a separator at a content's edge splits it from its neighbor; without one contents share a block", async () => {
        useHovers(hoverOf(["signature\n\n---", "docs", "more", "***\n\nlink"]));

        await service().showHover();

        expect(component().view.linesFor(20)).toEqual([
            "signature",
            "─".repeat(20),
            "docs",
            "",
            "more",
            "─".repeat(20),
            "link",
        ]);
    });

    it("a thematic break inside a hover (gopls) is drawn in the frame as a line, like a block boundary", async () => {
        useHovers(
            hoverOf([
                "```go\nfunc greet.Hello(name string) string\n```\n\n---\n\nHello greets.\n\n\n---\n\n[`greet.Hello` on pkg.go.dev](https://pkg.go.dev/x/greet#Hello)",
            ]),
        );

        await service().showHover();
        h.testApp.render();

        const frame = h.testApp.backend.screenToString();
        expect(frame).not.toContain("---");
        const rows = frame.split("\n");
        const at = rows.findIndex((row) => row.includes("func greet.Hello(name string) string"));
        expect(rows[at + 1]).toMatch(/│ ─{20,} │/u);
        expect(rows[at + 2]).toContain("│ Hello greets.");
        expect(rows[at + 3]).toMatch(/│ ─{20,} │/u);
        expect(rows[at + 4]).toContain("│ greet.Hello on pkg.go.dev");
    });

    /** Tailwind CSS IntelliSense's hover on `bg-[#ff0000]`, verbatim from the extension host. */
    const TAILWIND_ARBITRARY_HOVER = "\n```css\n.bg-\\[\\#ff0000\\] {\n    background-color: #ff0000;\n}\n```\n";

    it("a backslash inside a code block reaches the frame: Tailwind's escaped selector", async () => {
        // CommonMark has no escapes inside code: upstream shows `.bg-\[\#ff0000\]`, the selector as CSS has it.
        useHovers(hoverOf([TAILWIND_ARBITRARY_HOVER]));

        await service().showHover();
        h.testApp.render();

        expect(h.testApp.backend.screenToString()).toContain("│ .bg-\\[\\#ff0000\\] {");
    });

    it("[api:MarkdownString.appendText] text appended by an extension reaches the frame literally", async () => {
        const text = new MarkdownString("Literal: ").appendText("**x** > a `b` [c](d)\n- e");
        useHovers(hoverOf([text.value]));

        await service().showHover();
        h.testApp.render();

        const frame = h.testApp.backend.screenToString();
        expect(frame).toContain("Literal: **x** > a `b` [c](d)");
        expect(frame).toContain("│ - e");
    });

    it("[api:MarkdownString.appendText] with supportThemeIcons an icon appended as text shows as `$(zap)`, without a backslash", async () => {
        // Upstream: appendText escapes the icon (`\$(zap)`), the markdown renderer drops the escape's
        // backslash and renderLabelWithIcons shows an escaped icon as its literal `$(zap)`.
        const text = new MarkdownString("", true).appendText("icon $(zap) end");
        // As the extension host sends it: the converter still sees the flag.
        useHovers(hoverOf(serializeHoverContents(text)));

        await service().showHover();
        h.testApp.render();

        const frame = h.testApp.backend.screenToString();
        expect(frame).toContain("│ icon $(zap) end");
        expect(frame).not.toContain("\\$(zap)");
    });

    it("a code block keeps its indentation in the frame: Tailwind's CSS declaration", async () => {
        useHovers(hoverOf([TAILWIND_ARBITRARY_HOVER]));

        await service().showHover();
        h.testApp.render();

        expect(h.testApp.backend.screenToString()).toContain("│     background-color: #ff0000;");
    });

    it("an empty result, empty after stripping, or no providers — the popup doesn't open", async () => {
        // No providers.
        await service().showHover();
        expect(service().isOpen()).toBe(false);

        // The provider answered "no hover".
        useProvider(() => Promise.resolve(undefined));
        await service().showHover();
        expect(service().isOpen()).toBe(false);

        // There is content, but it's empty after stripping (an empty fenced block).
        useHovers(hoverOf(["```ts\n\n```"]));
        await service().showHover();
        expect(service().isOpen()).toBe(false);
    });

    it("a provider for another language isn't asked at all", async () => {
        let asked = false;
        const registry = h.container.get(LanguageFeaturesServiceDIToken).hoverProvider;
        providers = [
            registry.register("python", {
                provideHover: () => {
                    asked = true;
                    return Promise.resolve(hoverOf(["python"]));
                },
            }),
        ];

        await service().showHover();

        expect(asked).toBe(false);
        expect(service().isOpen()).toBe(false);
    });

    it("block order follows selector score: an exact language ranks above `*` even if registered earlier", async () => {
        const registry = h.container.get(LanguageFeaturesServiceDIToken).hoverProvider;
        const languageId = group().getActiveEditor()!.languageId;
        providers = [
            registry.register(languageId, { provideHover: () => Promise.resolve(hoverOf(["exact"])) }),
            registry.register("*", { provideHover: () => Promise.resolve(hoverOf(["any"])) }),
        ];

        await service().showHover();

        const lines = component().view.linesFor(30);
        expect(lines[0]).toBe("exact");
        expect(lines[2]).toBe("any");
    });

    it("a failing provider doesn't break the others", async () => {
        const registry = h.container.get(LanguageFeaturesServiceDIToken).hoverProvider;
        providers = [
            registry.register("*", { provideHover: () => Promise.resolve(hoverOf(["alive"])) }),
            registry.register("*", { provideHover: () => Promise.reject(new Error("boom")) }),
        ];

        await service().showHover();

        expect(component().view.linesFor(30)).toEqual(["alive"]);
    });

    it("the request carries the document version and cursor position, but not the text", async () => {
        const seen: { uri?: string; line?: number; character?: number; versionId?: number } = {};
        useProvider((request) => {
            Object.assign(seen, request);
            return Promise.resolve(hoverOf(["x"]));
        });
        group().getActiveEditor()?.goToPosition(1, 6);

        await service().showHover();

        expect(seen).toMatchObject({ line: 1, character: 6 });
        expect(seen.versionId).toBe(group().getActiveEditor()?.model.document.versionId);
        expect(seen).not.toHaveProperty("text");
    });

    it("Ctrl+K Ctrl+U opens the popup, Escape closes it — focus stays in the editor", async () => {
        useHovers(hoverOf(["const answer: number"]));

        h.testApp.sendKey("Ctrl+K");
        h.testApp.sendKey("Ctrl+U");
        await flushMicrotasks();
        expect(service().isOpen()).toBe(true);

        h.testApp.sendKey("Escape");
        expect(service().isOpen()).toBe(false);
        expect(group().getActiveEditor()?.viewState.selections[0].active).toMatchObject({ line: 0, character: 0 });
    });

    it("cursor movement and edits close the popup", async () => {
        useHovers(hoverOf(["x"]));

        await service().showHover();
        expect(service().isOpen()).toBe(true);
        h.testApp.sendKey("ArrowRight");
        expect(service().isOpen()).toBe(false);

        await service().showHover();
        expect(service().isOpen()).toBe(true);
        h.testApp.sendKey("a");
        expect(service().isOpen()).toBe(false);
    });

    it("a stale response doesn't reopen a closed popup", async () => {
        let release: (hover: ICoreHover) => void = () => undefined;
        useProvider(
            () =>
                new Promise((resolve) => {
                    release = resolve;
                }),
        );

        const pending = service().showHover();
        // While the response is in flight the popup was closed (Escape), so seq is stale.
        service().close();
        release(hoverOf(["late"]));
        await pending;

        expect(service().isOpen()).toBe(false);
    });

    it("showHover again with the popup open updates the content and re-anchors the session", async () => {
        let text = "first version";
        useProvider(() => Promise.resolve(hoverOf([text])));

        await service().showHover();
        expect(service().isOpen()).toBe(true);

        text = "second version";
        await service().showHover();

        expect(service().isOpen()).toBe(true);
        expect(component().view.linesFor(60)).toContain("second version");
    });

    it("no active editor — the source isn't called", async () => {
        let called = false;
        useProvider(() => {
            called = true;
            return Promise.resolve(hoverOf(["x"]));
        });
        h.commands.execute("workbench.action.closeActiveEditor");
        expect(group().getActiveEditor()).toBeNull();

        await service().showHover();

        expect(called).toBe(false);
        expect(service().isOpen()).toBe(false);
    });

    it("the cursor left the viewport during the request — the popup doesn't open", async () => {
        useHovers(hoverOf(["x"]));
        const editor = group().getActiveEditor()!;
        // The anchor is gone (cursor outside the visible area): same contract as
        // suggest: getCaretAnchor() === null.
        editor.getCaretAnchor = () => null;

        await service().showHover();

        expect(service().isOpen()).toBe(false);
    });

    it("a click outside the popup closes it (overlay session pointer policy)", async () => {
        useHovers(hoverOf(["const answer: number"]));
        await service().showHover();
        expect(service().isOpen()).toBe(true);

        const click = (action: "press" | "release"): MouseToken => ({
            kind: "mouse",
            button: "left",
            action,
            x: 2,
            y: 20,
            shiftKey: false,
            altKey: false,
            ctrlKey: false,
            raw: "",
        });
        h.testApp.backend.simulateMouse(click("press"));
        h.testApp.backend.simulateMouse(click("release"));

        expect(service().isOpen()).toBe(false);
    });

    it("focus really moving to another widget closes the popup", async () => {
        useHovers(hoverOf(["const answer: number"]));
        await service().showHover();
        expect(service().isOpen()).toBe(true);

        // Not a direct FocusTracker.fire call but the real path: focus moves into the
        // Explorer tree, WorkbenchContextKeys catches the change, the service dismisses the popup.
        h.commands.execute("workbench.view.explorer");
        await flushMicrotasks();

        expect(service().isOpen()).toBe(false);
    });

    it("focus leaving the editor closes the popup, focus returning doesn't", async () => {
        useHovers(hoverOf(["x"]));
        await service().showHover();
        expect(service().isOpen()).toBe(true);

        const focusTracker = h.container.get(FocusTrackerDIToken);
        // Focus stayed in the editor (typing in the editor itself), so the popup lives.
        focusTracker.fire(new EditorElement(new EditorViewState(new TextDocument(""))));
        expect(service().isOpen()).toBe(true);

        focusTracker.fire(null);
        expect(service().isOpen()).toBe(false);
    });

    it("empty blocks inside one hover don't produce empty lines in the popup", async () => {
        useHovers(hoverOf(["```ts\nconst a: number\n```", "```\n\n```", "documentation"]));

        await service().showHover();

        // The block that's empty after stripping is dropped: exactly one empty line
        // between the signature and the docs, not two.
        expect(component().view.linesFor(60)).toEqual(["const a: number", "", "documentation"]);
    });

    it("switching the active editor closes the popup and moves subscriptions to the new one", async () => {
        useHovers(hoverOf(["x"]));
        const first = group().getActiveEditor()!;
        await service().showHover();
        expect(service().isOpen()).toBe(true);

        group().openFile(ws.path("other.ts"));
        expect(service().isOpen()).toBe(false);

        // An edit in the PREVIOUS editor no longer affects the new one's popup.
        await service().showHover();
        expect(service().isOpen()).toBe(true);
        first.viewState.insertText("x");
        expect(service().isOpen()).toBe(true);

        group().getActiveEditor()?.viewState.insertText("y");
        expect(service().isOpen()).toBe(false);
    });

    it("an edit below the cursor closes the popup (the text under it is stale)", async () => {
        useHovers(hoverOf(["x"]));
        await service().showHover();
        expect(service().isOpen()).toBe(true);

        // An edit below the cursor: the cursor stays, but the content changed.
        const editor = group().getActiveEditor()!;
        editor.applyExternalEdits([createTextEdit(createRange(1, 0, 1, 0), "// added\n")], "test");
        expect(service().isOpen()).toBe(false);
    });
});
