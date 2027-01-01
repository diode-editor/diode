import { LatestRequest } from "../../../../base/common/cancellation.ts";
import { token } from "../../../../platform/instantiation/common/diContainer.ts";
import type { QuickPickItem, ValidationSeverity } from "../../../common/quickPickItem.ts";

import type { QuickInputComponent } from "./quickInputComponent.ts";
import { QuickInputComponentDIToken } from "./quickInputComponent.ts";
import type { QuickPickElement } from "./quickPickElement.ts";
import {
    filterQuickPickItems,
    type IQuickInputSlot,
    type QuickPickItemButtonEvent,
    QuickPickSession,
    type QuickPickSessionEvents,
    type QuickPickSessionItem,
} from "./quickPickSession.ts";

export const QuickInputServiceDIToken = token<QuickInputService>("QuickInputService");

/** A bare string is an error (blocks Enter); an object with its own severity doesn't block Enter. */
export type InputValidation = string | { message: string; severity: ValidationSeverity };

export interface InputBoxOptions {
    title?: string;
    prompt?: string;
    placeholder?: string;
    value?: string;
    /** Upstream `valueSelection`, `[start, end)`; unset selects the whole value, so typing replaces it. */
    valueSelection?: readonly [number, number];
    /** Masked only on screen and in the inspector; `validateInput` and the result get the real value. */
    password?: boolean;
    ignoreFocusOut?: boolean;
    /** Responses that are stale by the time they arrive are dropped, so the message always matches the current text. */
    validateInput?: (value: string) => InputValidation | null | Promise<InputValidation | null>;
}

/** Upstream `showQuickPick` options shared by both flavors; unset `matchOn*` search only the label. */
export interface QuickPickSearchOptions {
    title?: string;
    placeholder?: string;
    /** Shown under the input box, as `createQuickPick`'s prompt. */
    prompt?: string;
    matchOnDescription?: boolean;
    matchOnDetail?: boolean;
    ignoreFocusOut?: boolean;
    /** A click on one of an item's `buttons`; the picker stays open. */
    onDidTriggerItemButton?: (event: QuickPickItemButtonEvent<QuickPickItem>) => void;
}

export interface QuickPickOptions extends QuickPickSearchOptions {
    items: readonly QuickPickSessionItem[];
    /** Clamped to the list bounds; defaults to 0. */
    activeIndex?: number;
    /** Fires on open and on filtering too, not just on navigation; `undefined` means the list is empty. */
    onDidChangeActive?: (item: QuickPickItem | undefined, index: number) => void;
    /** Upstream `pick(Promise)`: the picker is open and cancellable while `items` is still empty. */
    lateItems?: Promise<LateQuickPickItems>;
}

export interface LateQuickPickItems {
    readonly items: readonly QuickPickSessionItem[];
    readonly picked?: readonly QuickPickItem[];
}

/** Options for a multi-select list pick (`showQuickPick` with `canPickMany`). */
export interface QuickPickManyOptions extends QuickPickSearchOptions {
    items: readonly QuickPickSessionItem[];
    /** Matched by item reference. */
    picked?: readonly QuickPickItem[];
    onDidChangeActive?: (item: QuickPickItem | undefined, index: number) => void;
    lateItems?: Promise<LateQuickPickItems>;
}

type QuickInputResult = string | QuickPickItem | readonly QuickPickItem[] | undefined;

function isThenable(value: unknown): value is Promise<InputValidation | null> {
    return typeof (value as { then?: unknown } | null)?.then === "function";
}

function blocksAccept(validation: InputValidation | null): boolean {
    return validation !== null && (typeof validation === "string" || validation.severity === "error");
}

/**
 * The widget and overlay session are owned by {@link QuickInputComponent}, shared with QuickOpenService:
 * every show re-initializes the widget's state and callbacks, and a new show cancels the previous one.
 */
export class QuickInputService {
    public static dependencies = [QuickInputComponentDIToken] as const;

    private pendingResolve: ((value: QuickInputResult) => void) | null = null;

    public constructor(private readonly component: QuickInputComponent) {}

    /** `undefined` means cancelled: Escape, a click outside (without `ignoreFocusOut`), or another show taking over. */
    public input(opts: InputBoxOptions = {}): Promise<string | undefined> {
        // Including someone else's show on the shared widget, e.g. an open Quick Open.
        this.settle(undefined);
        this.component.hide();

        return new Promise<string | undefined>((resolve) => {
            const owner: (value: QuickInputResult) => void = resolve as (value: QuickInputResult) => void;
            this.pendingResolve = owner;
            this.takeOwnership();

            const view = this.component.view;
            view.resetFlavorState();
            view.acceptMode = "value";
            view.items = [];
            view.title = opts.title;
            view.prompt = opts.prompt;
            view.placeholder = opts.placeholder ?? "";
            view.password = opts.password === true;
            view.ignoreFocusOut = opts.ignoreFocusOut === true;
            view.validationSeverity = "error";
            // Otherwise the previous quickPick()'s accept handler would fire here.
            view.onAccept = null;
            view.onActiveItemChanged = null;

            const validate = opts.validateInput;
            // Async validation races: the response for `ab` may arrive after the one for `abcde`.
            const validation = new LatestRequest();
            const showValidation = (outcome: InputValidation | null): void => {
                if (outcome === null) {
                    view.validationMessage = null;
                    view.validationSeverity = "error";
                } else if (typeof outcome === "string") {
                    view.validationMessage = outcome;
                    view.validationSeverity = "error";
                } else {
                    view.validationMessage = outcome.message;
                    view.validationSeverity = outcome.severity;
                }
                view.markDirty();
            };
            // Every text change starts its check at once (upstream debounces, we don't), so the latest
            // outcome is always for the text on screen.
            let latest: Promise<InputValidation | null>;
            const runValidation = (query: string): void => {
                const ticket = validation.start();
                const raw = validate === undefined ? null : validate(query);
                latest = Promise.resolve(raw);
                if (!isThenable(raw)) {
                    showValidation(raw);
                    return;
                }
                void raw.then((result) => {
                    if (ticket.isStale() || this.pendingResolve !== owner) return;
                    showValidation(result);
                });
            };
            view.onQueryChange = runValidation;
            // As upstream: Enter waits for the outcome on the accepted text. The message on screen may
            // still be the previous text's while a slow check (a disk lookup) is in flight.
            view.onAcceptValue = (value) => {
                void latest.then((result) => {
                    if (this.pendingResolve !== owner || blocksAccept(result)) return;
                    this.settle(value);
                });
            };

            view.setQuery(opts.value ?? "");
            const [selectionStart, selectionEnd] = opts.valueSelection ?? [0, view.getQuery().length];
            view.setQuerySelection(selectionStart, selectionEnd);
            runValidation(view.getQuery());

            this.component.show();
        });
    }

    public quickPick(opts: QuickPickOptions): Promise<QuickPickItem | undefined> {
        // Including someone else's show on the shared widget, e.g. an open Quick Open.
        this.settle(undefined);
        this.component.hide();

        return new Promise<QuickPickItem | undefined>((resolve) => {
            const owner = resolve as (value: QuickInputResult) => void;
            this.pendingResolve = owner;
            this.takeOwnership();

            const source = { items: opts.items };
            const view = this.configurePick(source, opts, false);
            this.fillLate(opts.lateItems, owner, source);
            view.onAccept = (item) => {
                // Deferred close: the rest of this Enter must not reach the editor that regains focus.
                queueMicrotask(() => {
                    this.settle(item);
                });
            };

            if (opts.activeIndex !== undefined) view.setActiveIndex(opts.activeIndex);
            opts.onDidChangeActive?.(view.items[view.selectedIndex], view.selectedIndex);

            this.component.show();
        });
    }

    /** Resolves in the original list order, as in VS Code; `[]` means nothing checked, `undefined` means cancelled. */
    public quickPickMany(opts: QuickPickManyOptions): Promise<readonly QuickPickItem[] | undefined> {
        // Stryker disable next-line CallExpression: duplicated by the next line — `hide()` already fires the previous owner's onDidClose, which resolves its promise to undefined; the explicit settle only states the intent
        this.settle(undefined);
        this.component.hide();

        return new Promise<readonly QuickPickItem[] | undefined>((resolve) => {
            const owner = resolve as (value: QuickInputResult) => void;
            this.pendingResolve = owner;
            this.takeOwnership();

            const source = { items: opts.items };
            const view = this.configurePick(source, opts, true);
            this.fillLate(opts.lateItems, owner, source);
            // Checks go in AFTER the list is filled: the rows themselves render them.
            // Stryker disable next-line ArrayDeclaration: replacing the empty array with a non-empty one changes nothing — checks are matched by list item identity, and a foreign object in the set matches none of them
            view.setCheckedItems(opts.picked ?? []);
            view.onAccept = null;
            view.onAcceptMany = () => {
                // Filter allItems, not `view.items`: checked items hidden by the query would be lost otherwise.
                const checked = view.checkedItems;
                const picked = source.items.filter((item) => checked.has(item));
                queueMicrotask(() => {
                    this.settle(picked);
                });
            };

            this.component.show();
        });
    }

    /** A show that has ended by then ignores its items. */
    private fillLate(
        late: Promise<LateQuickPickItems> | undefined,
        owner: (value: QuickInputResult) => void,
        source: { items: readonly QuickPickSessionItem[] },
    ): void {
        void late?.then(({ items, picked }) => {
            if (this.pendingResolve !== owner) return;
            source.items = items;
            const view = this.component.view;
            if (picked !== undefined) view.setCheckedItems(picked);
            // Stryker disable next-line OptionalChaining: `configurePick` set it for this show, the check above says the show is still ours; nullable only by the field's type
            view.onQueryChange?.(view.getQuery());
            // Stryker disable next-line CallExpression: without marking dirty, layout won't rerun, and layout is what sizes the picker to the new rows — observable only in the live app (TestApp lays out every frame unconditionally)
            view.markDirty();
        });
    }

    private configurePick(
        source: { readonly items: readonly QuickPickSessionItem[] },
        opts: QuickPickSearchOptions & {
            onDidChangeActive?: (item: QuickPickItem | undefined, index: number) => void;
        },
        canPickMany: boolean,
    ): typeof this.component.view {
        const view = this.component.view;
        // Stryker disable next-line CallExpression: a safety net on the shared widget; both list flavors below set canPickMany themselves, and quickPickMany overwrites the checked set with setCheckedItems — removing the reset leaves no observable trace. Its real consumer is QuickOpenService, where it is tested
        view.resetFlavorState();
        // Stryker disable next-line StringLiteral: the mode is read by a single `acceptMode === "value"` comparison, so any other string behaves like "item"
        view.acceptMode = "item";
        view.canPickMany = canPickMany;
        view.ignoreFocusOut = opts.ignoreFocusOut === true;
        view.title = opts.title;
        view.prompt = opts.prompt;
        view.placeholder = opts.placeholder ?? "";
        view.validationMessage = null;

        const notifyActive = (): void => {
            const index = view.selectedIndex;
            opts.onDidChangeActive?.(view.items[index], index);
        };

        view.onQueryChange = (query) => {
            // Upstream with `sortByLabel` (always on for extensions): a query hides the groups, an empty one brings them back.
            view.groupsVisible = query.trim() === "";
            view.detailQuery = opts.matchOnDetail === true ? query : undefined;
            view.items = filterQuickPickItems(source.items, query, {
                matchOnLabel: true,
                matchOnDescription: opts.matchOnDescription === true,
                matchOnDetail: opts.matchOnDetail === true,
            });
            notifyActive();
        };
        view.onActiveItemChanged = () => {
            notifyActive();
        };

        view.onTriggerItemButton = (button, item) => {
            opts.onDidTriggerItemButton?.({ button, item });
        };

        view.setQuery("");
        view.items = source.items;
        return view;
    }

    /** Upstream `createQuickPick`: closed by its owner, Escape, a click outside (without `ignoreFocusOut`), or another show. */
    public createQuickPick<T extends QuickPickSessionItem>(
        events: QuickPickSessionEvents<T>,
        options: { readonly echoOwnerChanges?: boolean } = {},
    ): QuickPickSession<T> {
        return new QuickPickSession<T>(this.slot, events, options.echoOwnerChanges);
    }

    // Upstream `IQuickInputService.accept/cancel/navigate/toggle/focus`, for whoever owns the shared widget.
    // With nothing open they do nothing and do not fail; a disabled picker can only be closed and focused.

    private get operableView(): QuickPickElement | undefined {
        const { view } = this.component;
        return this.component.isOpen() && view.enabled ? view : undefined;
    }

    public acceptOpen(): void {
        this.operableView?.accept();
    }

    /** The owner learns through `onDidClose`, the same path as Escape. */
    public closeOpen(): void {
        this.component.hide();
    }

    public navigateOpen(next: boolean): void {
        this.operableView?.stepActive(next);
    }

    public toggleOpen(): void {
        this.operableView?.toggleChecked();
    }

    public backOpen(): void {
        this.operableView?.goBack();
    }

    public focusOpen(): void {
        if (this.component.isOpen()) this.component.view.focus();
    }

    /** The show's owner is `pendingResolve`, as with the promise flavors: a takeover (`settle`) tells it it lost. */
    private readonly slot: IQuickInputSlot = {
        claim: (onLost) => {
            // Stryker disable next-line CallExpression: duplicated by the next line — `hide()` already fires the previous owner's onDidClose, which ends its show itself; the explicit settle only states the intent (as in quickPickMany)
            this.settle(undefined);
            this.component.hide();
            this.pendingResolve = onLost;
            this.takeOwnership();
            return this.component.view;
        },
        open: () => {
            this.component.show();
        },
        release: () => {
            this.settle(undefined);
        },
    };

    public cancel(): void {
        this.settle(undefined);
    }

    /**
     * Quick Open rebinds the widget callbacks back to itself when it opens. `onAcceptValue` is not rebound here:
     * every owner sets `acceptMode` itself, and only `inputBox` (which binds its own handler) accepts the text.
     */
    private takeOwnership(): void {
        const view = this.component.view;
        view.onCancel = () => {
            this.settle(undefined);
        };
        this.component.onDidClose = () => {
            this.settle(undefined);
        };
    }

    private settle(value: QuickInputResult): void {
        const resolve = this.pendingResolve;
        if (resolve === null) return;
        this.pendingResolve = null;
        this.component.hide();
        resolve(value);
    }
}
