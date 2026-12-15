import { type IDisposable, toDisposable } from "../../../../../base/common/lifecycle.ts";
import { token } from "../../../../../platform/instantiation/common/diContainer.ts";
import type {
    IExtensionTerminalLinkProvider,
    IExtensionTerminalLinkSink,
} from "../../../../api/common/iExtensionWindowSinks.ts";

export const TerminalLinkProviderServiceDIToken = token<TerminalLinkProviderService>("TerminalLinkProviderService");

/**
 * Upstream `TerminalLinkProviderService`: the extensions' link providers, in registration order. No change event:
 * a terminal's cached answer remembers the providers it came from.
 */
export class TerminalLinkProviderService implements IExtensionTerminalLinkSink {
    public static dependencies = [] as const;

    private readonly providers = new Set<IExtensionTerminalLinkProvider>();

    public get linkProviders(): ReadonlySet<IExtensionTerminalLinkProvider> {
        return this.providers;
    }

    public registerLinkProvider(provider: IExtensionTerminalLinkProvider): IDisposable {
        this.providers.add(provider);
        return toDisposable(() => {
            this.providers.delete(provider);
        });
    }
}
