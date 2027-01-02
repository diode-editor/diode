import type { ICancellationToken } from "../../../../base/common/cancellation.ts";
import type {
    ILanguageFeatureTarget,
    LanguageFeatureRegistry,
} from "../../../../editor/common/languageFeatureRegistry.ts";
import type { HoverProvider, ICoreHover, IHoverRequest } from "../../../../editor/common/languages/iHoverSource.ts";

/**
 * The answer of each provider, best selector first: a slow one does not hold the others back. A failing provider
 * doesn't take down the others: its answer is "no hover".
 */
export function requestHovers(
    registry: LanguageFeatureRegistry<HoverProvider>,
    target: ILanguageFeatureTarget,
    request: IHoverRequest,
    token: ICancellationToken,
): Promise<ICoreHover | undefined>[] {
    return registry.ordered(target).map((provider) => provider.provideHover(request, token).catch(() => undefined));
}
