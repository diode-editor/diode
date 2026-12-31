import { Disposable } from "../../../../base/common/lifecycle.ts";
import type { IContextKeyContributor } from "../../../../platform/contextkey/common/contextKeyContributor.ts";
import type { ContextKeyService } from "../../../../platform/contextkey/common/contextKeyService.ts";
import { token } from "../../../../platform/instantiation/common/diContainer.ts";
import type { QuickInputComponent } from "../../../browser/parts/quickinput/quickInputComponent.ts";
import { QuickInputComponentDIToken } from "../../../browser/parts/quickinput/quickInputComponent.ts";
import type { QuickPickElement } from "../../../browser/parts/quickinput/quickPickElement.ts";
import type { QuickPickItem } from "../../../common/quickPickItem.ts";
import type { IQuickAccessProvider, QuickAccessHideReason, QuickAccessItem } from "../common/iQuickAccessProvider.ts";
import type { QuickAccessRegistry } from "../common/quickAccessRegistry.ts";
import { QuickAccessRegistryDIToken } from "../common/quickAccessRegistry.ts";

import { GotoSymbolQuickAccessProvider } from "./gotoSymbolQuickAccessProvider.ts";
import { WorkspaceSymbolsQuickAccessProvider } from "./workspaceSymbolsQuickAccessProvider.ts";

const SEARCH_DEBOUNCE_MS = 16;

export const QuickOpenServiceDIToken = token<QuickOpenService>("QuickOpenService");

/**
 * Counterpart of vscode's `QuickAccessController`. Shares its widget with `QuickInputService`, so every
 * show fully re-initializes the widget's state and callbacks.
 */
export interface IQuickOpenShowOptions {
    /** Upstream `ItemActivation.SECOND`: the cursor starts on the second row (`quickOpenPreviousEditor`). */
    readonly activateSecond?: boolean;
}

export class QuickOpenService extends Disposable implements IContextKeyContributor {
    public static dependencies = [QuickAccessRegistryDIToken, QuickInputComponentDIToken] as const;

    /** null when the picker is closed. */
    private currentProvider: IQuickAccessProvider | null = null;
    // Stryker disable next-line StringLiteral: read only while the picker is open, and every show sets it first
    private currentPrefix = "";
    /** QuickInputService may have taken over the shared widget's session. */
    private active = false;
    /** How the next close of the widget is reported to the provider. */
    private hideReason: QuickAccessHideReason = "cancel";

    private searchTimer: ReturnType<typeof setTimeout> | null = null;
    private pendingQuery: string | null = null;
    /** Enter came while the provider was loading: accept on its next refresh. */
    private acceptWhenLoaded = false;

    public constructor(
        private readonly quickAccess: QuickAccessRegistry,
        private readonly component: QuickInputComponent,
    ) {
        super();
    }

    private get view(): QuickPickElement {
        return this.component.view;
    }

    public show(prefix = "", options: IQuickOpenShowOptions = {}): void {
        // Upstream: another mode replaces the picker. It may be open without the focus (`closeOnFocusLost: false`).
        if (this.isOpen() && this.quickAccess.getProvider(prefix).provider === this.currentProvider) {
            this.view.focus();
            return;
        }
        // The shared widget may hold someone else's session (QuickInputService InputBox/list) —
        // close it (its promise is cancelled via onDidClose) before taking over.
        this.component.hide();

        this.active = true;

        const view = this.view;
        view.resetFlavorState();
        view.maxVisibleItems = 10;
        view.acceptMode = "item";
        view.title = undefined;
        view.prompt = undefined;
        view.validationMessage = null;
        view.onAcceptValue = null;
        view.onActiveItemChanged = (item) => {
            this.currentProvider?.onActiveItemChanged?.(item);
        };
        view.onQueryChange = (query) => {
            this.handleQueryChange(query);
        };
        view.onAccept = (item) => {
            this.handleAccept(item);
        };
        // An empty list may only be waiting for the provider's answer.
        view.onAcceptEmpty = () => {
            this.handleAccept();
        };
        view.onCancel = () => {
            this.close();
        };
        this.component.onDidClose = () => {
            this.handleDidClose();
        };

        view.setQuery(prefix);
        const provider = this.activateProviderFor(prefix);
        const filter = prefix === this.currentPrefix ? provider.getDefaultFilterValue?.() : undefined;
        if (filter !== undefined) {
            view.setQuery(prefix + filter);
            view.setQuerySelection(prefix.length, prefix.length + filter.length);
        }
        this.updateItems(view.getQuery());
        if (options.activateSecond === true) view.setActiveIndex(1);

        this.component.show();
    }

    /**
     * Upstream `quickOpenNavigateNext/PreviousInFilePicker` without quick navigate: the cursor steps
     * like the arrows, the typed query stays, Enter accepts.
     */
    public navigate(next: boolean): void {
        if (!this.isOpen()) return;
        this.view.moveActive(next ? 1 : -1);
    }

    /**
     * Upstream `inQuickOpen` holds for every quick input on the shared widget, whoever opened it.
     * `inFilesPicker` (the default, prefix-less provider) keeps Ctrl+P/Ctrl+E stepping through files,
     * not reopening the picker. All of them only while the picker has the focus: one left open behind the editor
     * must not take the editor's keys.
     */
    public updateContextKeys(contextKeys: ContextKeyService): void {
        const focused = this.component.hasFocus();
        const mode = this.active && focused ? this.currentPrefix : null;
        contextKeys.set("inQuickOpen", focused);
        contextKeys.set("inFilesPicker", mode === "");
        contextKeys.set("inFileSymbolsPicker", mode === GotoSymbolQuickAccessProvider.PREFIX);
        contextKeys.set("inWorkspaceSymbolsPicker", mode === WorkspaceSymbolsQuickAccessProvider.PREFIX);
    }

    public close(): void {
        // Stryker disable next-line ConditionalExpression: equivalent — hiding a closed component is a no-op, and a foreign session is hidden by its owner
        if (!this.isOpen()) return;
        // Cleanup (deactivating the provider, cancelling the debounce) is in handleDidClose,
        // which onDidClose reaches on this programmatic path too.
        this.component.hide();
    }

    public override dispose(): void {
        this.cancelPendingSearch();
        super.dispose();
    }

    /** QuickInputService may have taken over the shared widget. */
    private isOpen(): boolean {
        return this.active && this.component.isOpen();
    }

    private handleDidClose(): void {
        this.active = false;
        this.cancelPendingSearch();
        // An accept waiting for the answer dies with the picker.
        this.acceptWhenLoaded = false;
        this.currentProvider?.onHide?.(this.hideReason);
        this.hideReason = "cancel";
        this.currentProvider = null;
    }

    private activateProviderFor(query: string): IQuickAccessProvider {
        const { prefix, provider } = this.quickAccess.getProvider(query);
        this.currentPrefix = prefix;
        if (provider === this.currentProvider) return provider;

        this.currentProvider?.onHide?.("cancel");
        this.currentProvider = provider;
        provider.onShow?.((preserveSelection) => {
            // A live source update is ignored if the provider is no longer
            // active or the picker is closed/taken over (a late callback after close).
            if (this.currentProvider !== provider) return;
            // Stryker disable next-line ConditionalExpression: equivalent while closing (and a takeover) always runs handleDidClose, which drops the provider — the guard above returns first
            if (!this.isOpen()) return;
            this.updateItems(this.view.getQuery(), preserveSelection);
            // Still loading, it waits again.
            if (this.acceptWhenLoaded) this.handleAccept();
        });
        this.view.placeholder = provider.getPlaceholder();
        return provider;
    }

    private handleQueryChange(query: string): void {
        // Typing after Enter is a new intent: the pending accept was for the old text.
        this.acceptWhenLoaded = false;
        const provider = this.activateProviderFor(query);

        if (provider.debounceQuery !== true) {
            this.cancelPendingSearch();
            this.updateItems(query);
            return;
        }

        // Leading + trailing: after a pause, run at once; within the cooldown remember the last query
        // for the trailing run.
        if (this.searchTimer === null) {
            this.updateItems(query);
            this.armSearchTimer();
        } else {
            this.pendingQuery = query;
        }
    }

    private armSearchTimer(): void {
        this.searchTimer = setTimeout(() => {
            this.searchTimer = null;
            if (this.runPendingQuery()) this.armSearchTimer();
        }, SEARCH_DEBOUNCE_MS);
    }

    /** The trailing query of the debounce, run now; `false` if nothing was remembered. */
    private runPendingQuery(): boolean {
        const query = this.pendingQuery;
        if (query === null) return false;
        this.pendingQuery = null;
        this.updateItems(query);
        return true;
    }

    private cancelPendingSearch(): void {
        if (this.searchTimer !== null) {
            clearTimeout(this.searchTimer);
            this.searchTimer = null;
        }
        this.pendingQuery = null;
    }

    /**
     * Accepts the active row. The debounce's trailing query is run first — Enter right after typing must not pick
     * a row of the previous text — and a provider still loading the answer gets the accept on its refresh.
     */
    private handleAccept(picked?: QuickPickItem): void {
        // The trailing query leaves the file provider loading: the row is taken on its answer, not now.
        this.runPendingQuery();
        // Stryker disable next-line OptionalChaining: accept comes only from an open picker, which always has a provider
        if (this.currentProvider?.isLoading === true) {
            this.acceptWhenLoaded = true;
            return;
        }
        this.acceptWhenLoaded = false;
        const accept = ((picked ?? this.view.items[this.view.selectedIndex]) as QuickAccessItem | undefined)?.accept;

        queueMicrotask(() => {
            if (accept === undefined) return;
            this.hideReason = "accept";
            this.close();
            accept();
        });
    }

    private updateItems(query: string, preserveSelection = false): void {
        /* v8 ignore start -- defensive: show always activates a provider before the first updateItems */
        const provider = this.currentProvider ?? this.activateProviderFor(query);
        /* v8 ignore stop */
        const items = provider.getItems(query);

        if (preserveSelection) {
            this.view.refreshItems(items);
        } else {
            this.view.items = items;
            const initial = provider.getInitialActiveIndex?.(items, query);
            if (initial !== undefined) this.view.setActiveIndex(initial);
        }
        provider.onActiveItemChanged?.(this.view.items[this.view.selectedIndex]);
    }
}
