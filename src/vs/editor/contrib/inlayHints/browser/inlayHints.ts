import type { ICancellationToken } from "../../../../base/common/cancellation.ts";
import { onUnexpectedError } from "../../../../base/common/errors.ts";
import { isCancellationError } from "../../../../base/common/errorSerialization.ts";
import type { InlayHint, InlayHintsProvider } from "../../../common/languages/iInlayHintsSource.ts";

/** Upstream `InlayHintItem`: a hint with the provider that can complete it, asked successfully at most once. */
export class InlayHintItem {
    private isResolved = false;
    private currentResolve: Promise<void> | undefined;

    public constructor(
        private currentHint: InlayHint,
        public readonly provider: InlayHintsProvider,
    ) {}

    /** As provided, or completed once {@link resolve} succeeded. */
    public get hint(): InlayHint {
        return this.currentHint;
    }

    public async resolve(token: ICancellationToken): Promise<void> {
        if (this.currentResolve !== undefined) {
            // Whoever started it may fail or cancel it: then this caller asks on its own.
            await this.currentResolve;
            if (token.isCancellationRequested) return;
            return this.resolve(token);
        }
        if (this.isResolved) return;
        this.currentResolve = this.doResolve(token).finally(() => {
            this.currentResolve = undefined;
        });
        await this.currentResolve;
    }

    private async doResolve(token: ICancellationToken): Promise<void> {
        const hint = this.currentHint;
        try {
            const resolved = await this.provider.resolveInlayHint?.(hint, token);
            // The same object says there is nothing new to draw.
            if (resolved) {
                this.currentHint = {
                    ...hint,
                    label: resolved.label,
                    tooltip: resolved.tooltip ?? hint.tooltip,
                    textEdits: resolved.textEdits ?? hint.textEdits,
                };
            }
            this.isResolved = true;
        } catch (e) {
            if (!isCancellationError(e)) onUnexpectedError(e);
        }
    }
}
