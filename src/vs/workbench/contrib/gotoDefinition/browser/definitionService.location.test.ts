import { Size } from "@tuidom/core/common/geometryPromitives";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../../../TestUtils/AppTestHarness.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../../../TestUtils/TempWorkspace.ts";
import { DeferredPromise } from "../../../../base/common/async.ts";
import { Uri } from "../../../../base/common/uri.ts";
import { createRange } from "../../../../editor/common/core/iRange.ts";
import type {
    DefinitionProvider,
    ICoreDefinitionLocation,
} from "../../../../editor/common/languages/iDefinitionSource.ts";
import { LanguageFeaturesServiceDIToken } from "../../../../editor/common/services/languageFeatures.ts";
import { EditorServiceDIToken } from "../../../services/editor/common/editorService.ts";
import { NotificationServiceDIToken } from "../../../services/notification/browser/notificationService.ts";

import { DefinitionServiceDIToken } from "./definitionService.ts";

describe("DefinitionService — the definition at a location", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;

    beforeEach(() => {
        ws = createTempWorkspace({
            prefix: "diode-gotodef-at-",
            files: { "main.ts": "one\ntwo\n", "usage.ts": "a\nb\nc d\n", "defs.ts": "x\ny\n" },
        });
        h = createAppTestHarness({ workspaceFolder: ws.dir, size: new Size(80, 24) });
        h.workbench.openFile(ws.path("main.ts"));
        h.workbench.focusEditor();
    });
    afterEach(() => {
        h.dispose();
        ws.dispose();
    });

    const editors = () => h.container.get(EditorServiceDIToken);
    const uriOf = (name: string): string => Uri.file(ws.path(name)).toString();
    const at = (uri: string): ICoreDefinitionLocation => ({ uri, range: createRange(2, 2, 2, 3) });
    const go = (location: ICoreDefinitionLocation) =>
        h.container.get(DefinitionServiceDIToken).goToDefinitionAt(location);
    const useDefinitions = (provide: DefinitionProvider["provideDefinition"]) => {
        const provideDefinition = vi.fn(provide);
        h.container.get(LanguageFeaturesServiceDIToken).definitionProvider.register("*", { provideDefinition });
        return provideDefinition;
    };
    const state = () => {
        const editor = editors().getActiveEditor();
        const { line, character } = editor?.viewState.selections[0].active ?? { line: -1, character: -1 };
        return { uri: editor?.uri.toString(), line, character };
    };

    it("the providers are asked in the document of the location, open for them but without a tab", async () => {
        const provide = useDefinitions((request) => {
            const held = editors().getFileModelsWithoutEditor();
            expect(held.map((model) => model.uri.toString())).toEqual([request.uri]);
            expect(request.versionId).toBe(held[0].document.versionId);
            return Promise.resolve([{ uri: uriOf("defs.ts"), range: createRange(1, 0, 1, 1) }]);
        });
        await go(at(uriOf("usage.ts")));
        expect(provide.mock.calls[0][0]).toMatchObject({ uri: uriOf("usage.ts"), line: 2, character: 2 });
        expect(state()).toEqual({ uri: uriOf("defs.ts"), line: 1, character: 0 });
        expect(editors().getEditors()).toHaveLength(2);
    });

    it("a document that is open already is asked as it is, unsaved text included", async () => {
        editors().getActiveEditor()?.viewState.type("!");
        const version = editors().getActiveEditor()?.model.document.versionId;
        const provide = useDefinitions(() => Promise.resolve([]));
        await go(at(uriOf("main.ts")));
        expect(provide.mock.calls[0][0]).toMatchObject({ uri: uriOf("main.ts"), versionId: version });
        expect(editors().getFileModelsWithoutEditor()).toEqual([]);
    });

    it("no definition there: nothing moves, nothing is said", async () => {
        const before = state();
        useDefinitions(() => Promise.resolve([]));
        await go(at(uriOf("usage.ts")));
        expect(state()).toEqual(before);
        expect(h.container.get(NotificationServiceDIToken).passive()).toEqual([]);
    });

    it("a document that only a tab can show opens at the location itself", async () => {
        editors().virtualDocumentSource = {
            canProvide: (scheme) => scheme === "jdt",
            provide: () => Promise.resolve("a\nb\nc d\n"),
        };
        const provide = useDefinitions(() => Promise.resolve([]));
        await go(at("jdt://contents/A.class"));
        expect(state()).toEqual({ uri: "jdt://contents/A.class", line: 2, character: 2 });
        expect(provide).not.toHaveBeenCalled();
    });

    it("an answer after the caret has moved is dropped", async () => {
        const gate = new DeferredPromise<readonly ICoreDefinitionLocation[]>();
        const provide = useDefinitions(() => gate.p);
        const going = go(at(uriOf("usage.ts")));
        await vi.waitFor(() => {
            expect(provide).toHaveBeenCalledOnce();
        });
        editors().getActiveEditor()?.goToPosition(1, 0);
        gate.complete([at(uriOf("defs.ts"))]);
        await going;
        expect(state()).toEqual({ uri: uriOf("main.ts"), line: 1, character: 0 });
    });
});
