import { DisposableStore, type IDisposable } from "../../../../../base/common/lifecycle.ts";
import { DEFAULT_WORD_REGEXP } from "../../../../../editor/common/core/wordHelper.ts";
import type {
    IConfiguredLanguage,
    ILanguageConfigurationService,
} from "../../../../../editor/common/languages/iLanguageConfigurationService.ts";
import type { HostRpc } from "../../../../api/common/extHostProtocol.ts";
import type { IExtensionHostContext, IExtensionHostCustomer } from "../../common/extensionHostCustomer.ts";
import { parseWireLanguageConfiguration, parseWireLanguageProviderUnregistration } from "../hostWireParsers.ts";

/**
 * upstream `MainThreadLanguageFeatures.$setLanguageConfiguration`: a layer on top of
 * `language-configuration.json`. Layers live for one spawn — a revived extension
 * registers them again in `activate()`. The other way go the word definitions of the loaded languages.
 */
export class LanguageConfigurationCustomer implements IExtensionHostCustomer {
    public constructor(private readonly languageConfigurations: ILanguageConfigurationService) {}

    /** BEFORE the first activation: `activate()` may already ask for a word. */
    public pushInitialState(rpc: HostRpc): void {
        for (const language of this.languageConfigurations.loaded) pushWordDefinition(rpc, language);
    }

    /**
     * Upstream loads the configuration of every text model's language (`requestBasicLanguageFeatures`); here an
     * editor does it for its own document, and this for one that extensions have opened without an editor.
     */
    public didOpenTextDocument(languageId: string): void {
        void this.languageConfigurations.ensureLoaded(languageId);
    }

    public attach({ rpc }: IExtensionHostContext): IDisposable {
        const layers = new Map<number, IDisposable>();
        const store = new DisposableStore();
        store.add(
            rpc.handleNotification("languages.setLanguageConfiguration", (params) => {
                const parsed = parseWireLanguageConfiguration(params);
                // Stryker disable next-line ConditionalExpression: without the null check it throws on `.handle` — RpcEndpoint swallows the notification exception, the observable result is the same “ignored”
                if (parsed === null) return;
                // A repeated handle replaces the previous layer instead of stacking a second one.
                layers.get(parsed.handle)?.dispose();
                layers.set(
                    parsed.handle,
                    this.languageConfigurations.register(parsed.languageId, parsed.configuration),
                );
            }),
        );
        store.add(
            rpc.handleNotification("languages.unsetLanguageConfiguration", (params) => {
                const parsed = parseWireLanguageProviderUnregistration(params);
                // Stryker disable next-line ConditionalExpression: without the null check it throws on `.handle` — RpcEndpoint swallows the notification exception, the observable result is the same “ignored”
                if (parsed === null) return;
                // Stryker disable next-line OptionalChaining: an unknown handle without `?.` throws — RpcEndpoint swallows the notification exception, the observable result is the same “ignored”
                layers.get(parsed.handle)?.dispose();
                layers.delete(parsed.handle);
            }),
        );
        store.add({
            dispose: () => {
                for (const layer of layers.values()) layer.dispose();
            },
        });
        // Last, so disposed first: the layers going with the subprocess are not news for it.
        store.add(
            this.languageConfigurations.onDidChange((language) => {
                pushWordDefinition(rpc, language);
            }),
        );
        return store;
    }
}

/** Upstream `updateAllWordDefinitions`: a language without a `wordPattern` gets the default one. */
function pushWordDefinition(rpc: HostRpc, { languageId, configuration }: IConfiguredLanguage): void {
    const { source, flags } = configuration.wordPattern ?? DEFAULT_WORD_REGEXP;
    rpc.notify("languages.setWordDefinition", { languageId, pattern: source, flags });
}
