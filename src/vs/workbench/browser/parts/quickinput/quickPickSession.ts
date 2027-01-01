import type { QuickPickItem, QuickPickItemButton, ValidationSeverity } from "../../../common/quickPickItem.ts";

import type { QuickInputButton } from "./quickInputButtonBarElement.ts";
import { type QuickPickElement, sameItem } from "./quickPickElement.ts";

export interface QuickPickSessionItem extends QuickPickItem {
    readonly alwaysShow?: boolean;
}

export interface QuickPickSessionState<T extends QuickPickSessionItem> {
    readonly title: string | undefined;
    readonly step: number | undefined;
    readonly totalSteps: number | undefined;
    readonly placeholder: string | undefined;
    readonly prompt: string | undefined;
    readonly value: string;
    /** Upstream `valueSelection`, `[start, end)`; `undefined` puts the cursor at the end. */
    readonly valueSelection: readonly [number, number] | undefined;
    readonly validationMessage: string | undefined;
    readonly validationSeverity: ValidationSeverity;
    readonly password: boolean;
    readonly ignoreFocusOut: boolean;
    /** When off, only Escape, a click outside and the owner act on the picker. */
    readonly enabled: boolean;
    readonly busy: boolean;
    /** Draws the Back button in the title and enables its key. */
    readonly back: boolean;
    readonly buttons: readonly QuickInputButton[];
    readonly canSelectMany: boolean;
    /** Draws the OK button with this label; `undefined` leaves the default one to a multi-select. */
    readonly okLabel: string | undefined;
    /** With no `matchOn*` field set, the list isn't filtered. */
    readonly matchOnLabel: boolean;
    readonly matchOnDescription: boolean;
    readonly matchOnDetail: boolean;
    readonly keepScrollPosition: boolean;
    /** Upstream `itemActivation`; with `"none"`, Enter accepts the typed text rather than a row. */
    readonly itemActivation: "first" | "none";
    readonly items: readonly T[];
    readonly activeItems: readonly T[];
    readonly selectedItems: readonly T[];
}

export interface QuickPickSessionEvents<T extends QuickPickSessionItem> {
    onDidChangeValue(value: string): void;
    onDidAccept(): void;
    onDidChangeActive(items: readonly T[]): void;
    onDidChangeSelection(items: readonly T[]): void;
    onDidHide(): void;
    onDidTriggerBack?(): void;
    /** A toggle comes with its new `checked`, already on screen. */
    onDidTriggerButton?(button: QuickInputButton): void;
    /** As {@link onDidTriggerButton}; the item is the owner's own object. */
    onDidTriggerItemButton?(event: QuickPickItemButtonEvent<T>): void;
}

export interface QuickPickItemButtonEvent<T extends QuickPickItem> {
    readonly button: QuickPickItemButton;
    readonly item: T;
}

/**
 * `claim` takes over the widget (the previous owner gets cancelled). The loss is delivered SYNCHRONOUSLY,
 * so an owner knows the widget is still its own without asking the slot.
 */
export interface IQuickInputSlot {
    claim(onLost: () => void): QuickPickElement;
    open(): void;
    /** Called only by the current owner. */
    release(): void;
}

const DEFAULT_STATE: QuickPickSessionState<never> = {
    title: undefined,
    step: undefined,
    totalSteps: undefined,
    placeholder: undefined,
    prompt: undefined,
    value: "",
    valueSelection: undefined,
    validationMessage: undefined,
    validationSeverity: "error",
    password: false,
    ignoreFocusOut: false,
    enabled: true,
    busy: false,
    back: false,
    buttons: [],
    canSelectMany: false,
    okLabel: undefined,
    matchOnLabel: true,
    matchOnDescription: false,
    matchOnDetail: false,
    keepScrollPosition: false,
    itemActivation: "first",
    items: [],
    activeItems: [],
    selectedItems: [],
};

/**
 * Upstream `QuickPick` (`platform/quickinput/browser/quickInput.ts`). Unlike the promise-based quickPick,
 * it is live: the owner changes state on the fly, and Enter does NOT close the picker — it only fires
 * `onDidAccept`, and the owner decides whether to close (as upstream).
 */
export class QuickPickSession<T extends QuickPickSessionItem> {
    private state: QuickPickSessionState<T> = DEFAULT_STATE;
    /** `null` while hidden. */
    private view: QuickPickElement | null = null;
    private disposed = false;
    /** Owner changes made while hidden: upstream applies them, and so reports them, on show. */
    private activeToConfirm = false;
    private selectionToConfirm = false;
    /** The query the items on screen belong to: of the last items set, or of a later click on an item button. */
    private itemsQuery: string | undefined;

    /**
     * `echoOwnerChanges`: upstream's event contract for extensions, where `activeItems` and `selectedItems`
     * set by the owner come back as events and a single selection also accepts. Off for the file dialog,
     * which reads `onDidChangeActive` as "the user moved the highlight".
     */
    public constructor(
        private readonly slot: IQuickInputSlot,
        private readonly events: QuickPickSessionEvents<T>,
        private readonly echoOwnerChanges = false,
    ) {}

    public get visible(): boolean {
        return this.view !== null;
    }

    public getState(): QuickPickSessionState<T> {
        return this.state;
    }

    /**
     * As upstream: changing items, the query or the match rules moves the active item to the first row,
     * and a programmatic query change also fires `onDidChangeValue`.
     */
    public update(changes: Partial<QuickPickSessionState<T>>): void {
        if (this.disposed) return;
        const previous = this.state;
        this.state = { ...previous, ...changes };
        const valueChanged = "value" in changes && changes.value !== previous.value;
        const sameQuery = this.itemsQuery === this.state.value;
        if ("items" in changes) this.itemsQuery = this.state.value;
        if (valueChanged) this.events.onDidChangeValue(this.state.value);
        const view = this.view;
        if (view === null) {
            this.activeToConfirm ||= this.echoOwnerChanges && "activeItems" in changes;
            this.selectionToConfirm ||= this.echoOwnerChanges && "selectedItems" in changes;
            return;
        }
        this.paintChrome(view);
        // Stryker disable next-line ConditionalExpression: without a value change the state holds exactly what's already in the query line (user typing is stored there too, via `onQueryChange`), and rewriting the same text changes nothing
        if (valueChanged) view.setQuery(this.state.value);
        if (valueChanged || "valueSelection" in changes) this.applyValueSelection(view);
        const listChanged =
            (valueChanged && this.searches()) ||
            "items" in changes ||
            // Stryker disable next-line ConditionalExpression,StringLiteral: layout rebuilds the checkbox rows anyway (row width is checked on every layout); refiltering here states the intent, the frame is the same without it
            "canSelectMany" in changes ||
            "matchOnLabel" in changes ||
            "matchOnDescription" in changes ||
            "matchOnDetail" in changes;
        // Stryker disable next-line ConditionalExpression,LogicalOperator,BooleanLiteral,StringLiteral: the check only avoids rebuilding rows for nothing; without new checks the set is unchanged (user checks go into state immediately, via `onCheckedChange`), and refiltering sets it itself
        const checksChanged = !listChanged && "selectedItems" in changes;
        const ownerMovedActive = "activeItems" in changes;
        // Stryker disable next-line ConditionalExpression,LogicalOperator,BooleanLiteral: without refiltering the active item didn't move, and notifyActive stays silent anyway (deduplicated by the first item)
        const activeMayHaveMoved = !ownerMovedActive && listChanged;
        const keepPosition =
            this.state.keepScrollPosition || ("items" in changes && sameQuery && this.isListEdit(view));
        if (listChanged) this.fillList(view, keepPosition && !valueChanged);
        // Stryker disable next-line ConditionalExpression: without new checks setCheckedItems sets the same set (user checks are already in state), so the frame is the same
        if (checksChanged) view.setCheckedItems(this.state.selectedItems);
        if (ownerMovedActive) this.applyActive(view);
        // Stryker disable next-line ConditionalExpression: without refiltering the active item stays put, and notifyActive stays silent by itself (deduplicated by the first item)
        if (activeMayHaveMoved) this.notifyActive(view);
        // Stryker disable next-line CallExpression: without marking dirty, layout won't rerun, and layout is what wraps the prompt and message — observable only in the live app (TestApp lays out every frame unconditionally); the gate is the quick-input e2e scenario (frame create-quick-pick-filtered)
        view.markDirty();
        if (!this.echoOwnerChanges) return;
        if (ownerMovedActive) this.notifyActive(view, true);
        if ("selectedItems" in changes) this.confirmSelection(view);
    }

    /** No-op if already visible or disposed. */
    public show(): void {
        if (this.disposed || this.view !== null) return;
        const view = this.slot.claim(() => {
            this.view = null;
            this.events.onDidHide();
        });
        this.view = view;
        this.configure(view);
        this.slot.open();
        if (this.selectionToConfirm) {
            this.selectionToConfirm = false;
            this.confirmSelection(view);
        }
    }

    /** `onDidHide` arrives through the same path as for Escape. */
    public hide(): void {
        if (this.view !== null) this.slot.release();
    }

    public dispose(): void {
        this.hide();
        this.disposed = true;
    }

    private configure(view: QuickPickElement): void {
        view.resetFlavorState();
        // Stryker disable next-line StringLiteral: the mode is read by a single `acceptMode === "value"` comparison, so any other string behaves like "item"
        view.acceptMode = "item";
        view.validationMessage = null;
        this.paintChrome(view);

        view.onQueryChange = (query) => {
            this.state = { ...this.state, value: query };
            this.events.onDidChangeValue(query);
            // The owner may have handed the widget off in response (file dialog); then the list is no longer ours.
            if (this.view !== view) return;
            if (!this.searches()) return;
            this.fillList(view, false);
            this.notifyActive(view);
        };
        view.onActiveItemChanged = () => {
            this.notifyActive(view);
        };
        view.onAccept = (item) => {
            // Selection first, then accept — upstream event order.
            const picked = [item as T];
            this.state = { ...this.state, selectedItems: picked };
            this.events.onDidChangeSelection(picked);
            this.events.onDidAccept();
        };
        view.onAcceptEmpty = () => {
            this.events.onDidAccept();
        };
        view.onCheckedChange = () => {
            const checked = view.checkedItems;
            const selected = this.state.items.filter((item) => checked.has(item));
            this.state = { ...this.state, selectedItems: selected };
            this.events.onDidChangeSelection(selected);
        };
        view.onAcceptMany = () => {
            this.events.onDidAccept();
        };
        view.onBack = () => {
            this.events.onDidTriggerBack?.();
        };
        view.onTriggerButton = (button) => {
            let pressed = button;
            if (button.checked !== undefined) {
                pressed = { ...button, checked: !button.checked };
                this.update({ buttons: this.state.buttons.map((other) => (other === button ? pressed : other)) });
            }
            this.events.onDidTriggerButton?.(pressed);
        };
        view.onTriggerItemButton = (button, item) => {
            // The list answers this click now, not what was typed since the items were set.
            this.itemsQuery = this.state.value;
            this.events.onDidTriggerItemButton?.({ button, item: item as T });
        };

        view.setQuery(this.state.value);
        this.applyValueSelection(view);
        this.fillList(view, false);
        if (this.state.activeItems.length > 0) this.applyActive(view);
        this.notifyActive(view, this.activeToConfirm);
        this.activeToConfirm = false;
    }

    /** Upstream `onDidChangeSelection` of a selection set by the owner: a single one also accepts. */
    private confirmSelection(view: QuickPickElement): void {
        const selected = this.state.selectedItems;
        this.events.onDidChangeSelection(selected);
        if (!this.state.canSelectMany && selected.length > 0 && this.view === view) this.events.onDidAccept();
    }

    private applyValueSelection(view: QuickPickElement): void {
        const selection = this.state.valueSelection;
        if (selection === undefined) return;
        view.setQuerySelection(selection[0], selection[1]);
    }

    private paintChrome(view: QuickPickElement): void {
        view.title = composeTitle(this.state);
        view.prompt = this.state.prompt;
        view.placeholder = this.state.placeholder ?? "";
        view.canPickMany = this.state.canSelectMany;
        view.okLabel = this.state.okLabel;
        view.validationMessage = this.state.validationMessage ?? null;
        view.validationSeverity = this.state.validationSeverity;
        view.password = this.state.password;
        view.ignoreFocusOut = this.state.ignoreFocusOut;
        view.enabled = this.state.enabled;
        view.setBusy(this.state.busy);
        view.backVisible = this.state.back;
        view.setButtons(this.state.buttons);
    }

    private fillList(view: QuickPickElement, keepPosition: boolean): void {
        const visible = this.filtered();
        // Upstream `filter`: a query hides the groups; a list that does not search keeps them.
        view.groupsVisible = !this.searches() || this.state.value.trim() === "";
        view.detailQuery = this.state.matchOnDetail ? this.state.value : undefined;
        if (keepPosition) view.refreshItems(visible);
        else view.items = visible;
        if (this.state.itemActivation === "none") view.clearActive();
        // Checks match by identity: after the items are replaced, the old objects match nothing.
        view.setCheckedItems(this.state.selectedItems);
    }

    /**
     * New items for a list with item buttons, where the active item or the one before it is still
     * there: the answer to a button (an item removed, its buttons changed), not another list. The position is kept, so
     * the next click on the same place hits the next item's button. Any other list starts at the top, as upstream.
     */
    private isListEdit(view: QuickPickElement): boolean {
        const index = view.selectedIndex;
        if (!view.items.some((item) => item.buttons !== undefined)) return false;
        const nearby = view.items.slice(Math.max(0, index - 1), index + 1);
        return nearby.some((old) => this.state.items.some((item) => sameItem(item, old)));
    }

    private searches(): boolean {
        const { matchOnLabel, matchOnDescription, matchOnDetail } = this.state;
        return matchOnLabel || matchOnDescription || matchOnDetail;
    }

    private filtered(): readonly T[] {
        // As upstream: this is how the file dialog keeps the directory listing while the query holds a path.
        if (!this.searches()) return this.state.items;
        return filterQuickPickItems(this.state.items, this.state.value, this.state);
    }

    /** Silent, as upstream. An empty set clears the active item; an unknown item leaves it alone. */
    private applyActive(view: QuickPickElement): void {
        if (this.state.activeItems.length === 0) {
            view.clearActive();
            return;
        }
        const index = view.items.indexOf(this.state.activeItems[0]);
        if (index >= 0) view.setActiveIndex(index);
    }

    private notifyActive(view: QuickPickElement, confirm = false): void {
        const index = view.selectedIndex;
        const active = index < 0 ? undefined : (view.items.at(index) as T | undefined);
        // Fire only on a real change, as upstream.
        if (!confirm && active === this.state.activeItems.at(0)) return;
        const items = active === undefined ? [] : [active];
        this.state = { ...this.state, activeItems: items };
        this.events.onDidChangeActive(items);
    }
}

/**
 * The one filter of both picker flavors (`createQuickPick` and `showQuickPick`): a case-insensitive substring
 * of the trimmed query in any searched field; `alwaysShow` items pass any query.
 */
export function filterQuickPickItems<T extends QuickPickSessionItem>(
    items: readonly T[],
    query: string,
    {
        matchOnLabel,
        matchOnDescription,
        matchOnDetail,
    }: Pick<QuickPickSessionState<T>, "matchOnLabel" | "matchOnDescription" | "matchOnDetail">,
): readonly T[] {
    const needle = query.trim().toLowerCase();
    const hit = (text: string | undefined): boolean => text?.toLowerCase().includes(needle) === true;
    return items.filter(
        (item) =>
            item.alwaysShow === true ||
            (matchOnLabel && hit(item.label)) ||
            (matchOnDescription && hit(item.description)) ||
            (matchOnDetail && hit(item.detail)),
    );
}

/** Upstream `getTitle`: "Title (2/3)". */
function composeTitle(state: QuickPickSessionState<QuickPickSessionItem>): string | undefined {
    const steps =
        state.step === undefined
            ? undefined
            : state.totalSteps === undefined
              ? String(state.step)
              : `${String(state.step)}/${String(state.totalSteps)}`;
    const title = state.title === "" ? undefined : state.title;
    if (title === undefined) return steps;
    return steps === undefined ? title : `${title} (${steps})`;
}
