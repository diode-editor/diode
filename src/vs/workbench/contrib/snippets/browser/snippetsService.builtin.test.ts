import { describe, expect, it, vi } from "vitest";

import { Disposable } from "../../../../base/common/lifecycle.ts";
import { createDevAssetAccess } from "../../../../base/node/assets/createDefaultAssetAccess.ts";
import { NULL_LANGUAGE_CONFIGURATION_SERVICE } from "../../../../editor/common/languages/iLanguageConfigurationService.ts";
import { scanExtensions } from "../../../../platform/extensions/common/extensionScanner.ts";
import type { ILogger } from "../../../../platform/log/common/iLogger.ts";
import type { IEditorService } from "../../../services/editor/common/editorService.ts";
import { LanguageRegistry } from "../../../services/language/common/languageRegistry.ts";
import type { CompletionService } from "../../suggest/browser/completionService.ts";

import { SnippetsService } from "./snippetsService.ts";

/** The production chain on the real builtin extensions: their manifests, JSONC files and virtual paths. */
async function builtinSnippets(): Promise<{
    service: SnippetsService;
    warn: ReturnType<typeof vi.fn<ILogger["warn"]>>;
}> {
    const assets = createDevAssetAccess();
    const warn = vi.fn<ILogger["warn"]>();
    const logger: ILogger = { trace: vi.fn(), debug: vi.fn(), info: vi.fn(), warn, error: warn, isEnabled: () => true };
    const extensions = await scanExtensions(assets, "Extensions/builtin/", { isBuiltin: true }, logger);
    const languages = new LanguageRegistry();
    for (const extension of extensions) languages.register(extension);
    const completion = { setSnippetSuggestSupport: () => Disposable.None } as unknown as CompletionService;
    const service = new SnippetsService(
        languages,
        NULL_LANGUAGE_CONFIGURATION_SERVICE,
        {} as IEditorService,
        completion,
    );
    service.registerExtensionSnippets(extensions, (location) => assets.readText(location), logger);
    return { service, warn };
}

describe("SnippetsService over the builtin extensions", () => {
    it("every contribution is valid and every file parses", async () => {
        const { service, warn } = await builtinSnippets();
        for (const language of ["typescript", "javascript", "html", "cpp", "java", "csharp", "swift", "markdown"]) {
            await service.getSnippets(language, "/p/file");
        }
        expect(warn).not.toHaveBeenCalled();
    });

    it("typescript: `for` is the For Loop of typescript-basics", async () => {
        const { service } = await builtinSnippets();
        const snippets = await service.getSnippets("typescript", "/p/a.ts");
        const forLoop = snippets.find((snippet) => snippet.prefix === "for" && snippet.name === "For Loop");
        expect(forLoop).toMatchObject({ description: "For Loop", source: "TypeScript Language Basics" });
        expect(forLoop?.body).toContain("${1:index}");
    });

    it("one file contributed for javascript and javascriptreact serves both", async () => {
        const { service } = await builtinSnippets();
        const js = (await service.getSnippets("javascript", "/p/a.js")).map((s) => s.snippetIdentifier);
        const jsx = (await service.getSnippets("javascriptreact", "/p/a.jsx")).map((s) => s.snippetIdentifier);
        expect(js.length).toBeGreaterThan(0);
        expect(jsx).toEqual(js);
    });

    it("html has only the file template, without a prefix: nothing for the suggest widget", async () => {
        const { service } = await builtinSnippets();
        expect(await service.getSnippets("html", "/p/a.html")).toEqual([]);
    });
});
