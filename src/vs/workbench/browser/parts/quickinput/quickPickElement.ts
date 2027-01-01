import { DisplayLine } from "@tuidom/core/common/displayLine";
import { BoxConstraints, Point, Size } from "@tuidom/core/common/geometryPromitives";
import { truncateEnd } from "@tuidom/core/common/textTruncation";
import { BORDER_THICKNESS } from "@tuidom/core/dom/borderStyle";
import type { TUIMouseEvent } from "@tuidom/core/dom/events/tuiMouseEvent";
import { INHERITED_BG, INHERITED_FG } from "@tuidom/core/dom/styles/tuiStyle";
import { TUIElement } from "@tuidom/core/dom/tuiElement";
import { InputElement } from "@tuidom/elements/inputbox/inputElement";
import { PaddingContainerElement } from "@tuidom/elements/layout/paddingContainerElement";
import { VFlexElement, vflexFill, vflexFixed } from "@tuidom/elements/layout/vFlexElement";
import { ListViewElement } from "@tuidom/elements/list/listViewElement";
import { TextLabelElement } from "@tuidom/elements/text/textLabelElement";

import type {
    QuickPickAcceptMode,
    QuickPickItem,
    QuickPickItemButton,
    ValidationSeverity,
} from "../../../common/quickPickItem.ts";

import type { QuickInputButton, QuickInputButtonBarElement } from "./quickInputButtonBarElement.ts";
import {
    type IQuickInputButtonSpot,
    QuickInputButtonHover,
    type QuickInputHoverService,
} from "./quickInputButtonHover.ts";
import { DIMMED_WHEN_DISABLED, DISABLED_STATE } from "./quickInputDisabledStyle.ts";
import { CONTENT_PAD, QuickPickFrameElement } from "./quickPickFrameElement.ts";
import { QuickPickQueryRowElement } from "./quickPickQueryRowElement.ts";
import { buildItemRow, type IItemRow, rowHeight, rowId } from "./quickPickRows.ts";

/** ASCII rather than `•`/`●`: dots have ambiguous terminal width (East Asian Ambiguous). */
export const MASK_CHAR = "*";

/** Upstream `backButton`, whose tooltip is its own, not the extension's. */
const BACK_BUTTON = { tooltip: "Back" };

/** Upstream `okLabel` when its owner sets none. */
export const DEFAULT_OK_LABEL = "OK";

/**
 * Composite: {@link QuickPickFrameElement} draws the chrome, `InputElement` the query, `ListViewElement`
 * the results. It doesn't filter: `items` arrive already filtered, with `labelMatchRanges`. Lives in Diode,
 * not `@tuidom/elements`, because its API is in editor terms and the engine only holds general-purpose widgets.
 */
export class QuickPickElement extends TUIElement {
    public placeholder = "Type to search…";
    public maxVisibleItems = 10;

    /**
     * Passed to the frame immediately, not during layout: marking dirty mid-layout lands in the next frame,
     * so a title changed on the fly would lag one frame behind.
     */
    public get title(): string | undefined {
        return this.frame.title;
    }
    public set title(value: string | undefined) {
        // The title is centered: Back moves with it.
        if (value !== this.title) this.resetButtonHover();
        this.frame.setTitle(value);
    }
    /** Upstream `QuickInputButtons.Back`, in the title. */
    public get backVisible(): boolean {
        return this.frame.backVisible;
    }
    public set backVisible(value: boolean) {
        this.frame.setBackVisible(value);
    }
    /** In the order of the owner's array within each location, as upstream. */
    public setButtons(buttons: readonly QuickInputButton[]): void {
        // The owner repaints the whole picker on any change.
        if (buttons === this.buttonsValue) return;
        this.buttonsValue = buttons;
        this.resetButtonHover();
        for (const [location, bar] of this.buttonBars) {
            bar.setButtons(buttons.filter((button) => button.location === location));
        }
    }
    /**
     * Off, the picker ignores the keys, except Escape, and the mouse; commands are up to their caller. The focus then leaves the query line for the
     * picker itself: the workbench's input commands (cut, paste, undo) act on the focused field.
     */
    public get enabled(): boolean {
        return this.inputElement.focusable;
    }
    public set enabled(value: boolean) {
        if (value !== this.enabled) this.resetButtonHover();
        const focused = this.inputElement.isFocused || this.isFocused;
        this.inputElement.focusable = value;
        this.setStyleState(DISABLED_STATE, !value);
        if (focused) this.focus();
    }
    /** The spinner comes after a delay and goes away at once. */
    public setBusy(busy: boolean): void {
        this.queryRow.setBusy(busy);
    }
    /** Overridden by {@link validationMessage}. */
    public get prompt(): string | undefined {
        return this.promptValue;
    }
    public set prompt(value: string | undefined) {
        // Its line moves the list.
        if (value !== this.promptValue) this.resetButtonHover();
        this.promptValue = value;
    }
    /** Blocks Enter when severity is "error". */
    public validationMessage: string | null = null;
    public validationSeverity: ValidationSeverity = "error";
    /** `"item"`: onAccept only on a non-empty list; `"value"`: always onAcceptValue(getQuery()). */
    public acceptMode: QuickPickAcceptMode = "item";
    /** Enter accepts the checked set; the active row alone doesn't count as picked. */
    public get canPickMany(): boolean {
        return this.canPickManyValue;
    }
    public set canPickMany(value: boolean) {
        this.canPickManyValue = value;
        this.syncOkButton();
    }
    /** The button right of the query, same as Enter. Without a label only a multi-select has it, as upstream `ok: "default"`. */
    public set okLabel(value: string | undefined) {
        this.okLabelValue = value;
        this.syncOkButton();
    }
    /** The mask is presentation only: getQuery and validation see the real text, inspectState the mask. */
    public password = false;
    /** Read by the owner of the overlay session, not drawn. */
    public ignoreFocusOut = false;
    public onAcceptValue: ((value: string) => void) | null = null;
    public preferredWidth = 60;
    /**
     * Groups ({@link QuickPickItem.separatorLabel}) are drawn: a line above the item and its label on the right.
     * Read when `items` are set; the owner turns it off while a query filters the list, as upstream with
     * `sortByLabel`. A flag and not a copy of the items: picks and checks are matched by identity.
     */
    public groupsVisible = true;
    /**
     * Highlighted in the details; the owner sets it when the query searches them. Read when `items` are set, and
     * not ranges in the items for the reason given at {@link groupsVisible}.
     */
    public detailQuery: string | undefined = undefined;

    public onQueryChange: ((query: string) => void) | null = null;
    public onAccept: ((item: QuickPickItem, index: number) => void) | null = null;
    /** Fires for an empty checked set and for an empty list too. */
    public onAcceptMany: (() => void) | null = null;
    /** Enter on an empty list in "item" mode: upstream `QuickPick.onDidAccept` fires even with nothing picked. */
    public onAcceptEmpty: (() => void) | null = null;
    /** Only on user action (`Space`, click). */
    public onCheckedChange: (() => void) | null = null;
    public onCancel: (() => void) | null = null;
    public onBack: (() => void) | null = null;
    /** A click on a button; it neither accepts nor closes. */
    public onTriggerButton: ((button: QuickInputButton) => void) | null = null;
    /** A click on a button of an item: the active row, the checks and the picker stay. A toggle is already switched. */
    public onTriggerItemButton: ((button: QuickPickItemButton, item: QuickPickItem) => void) | null = null;
    /**
     * Only on user navigation (arrows, PageUp/Down), for live preview; doesn't fire on
     * `items =`, {@link refreshItems} or {@link setActiveIndex}.
     */
    public onActiveItemChanged: ((item: QuickPickItem, index: number) => void) | null = null;

    public readonly inputElement: InputElement;

    private readonly frame: QuickPickFrameElement;
    private readonly buttonBars: ReadonlyMap<QuickInputButton["location"], QuickInputButtonBarElement>;
    private readonly body: VFlexElement;
    private readonly queryRow: QuickPickQueryRowElement;
    private readonly inputRow: PaddingContainerElement;
    private readonly messageLabel: TextLabelElement;
    private readonly messageRow: PaddingContainerElement;
    /** Doesn't paint a background, so the frame's separator line shows through. */
    private readonly separatorRow: TUIElement;
    private readonly list: ListViewElement;

    private buttonHover: QuickInputButtonHover | undefined = undefined;
    private buttonsValue: readonly QuickInputButton[] | undefined = undefined;
    private promptValue: string | undefined = undefined;

    private itemsValue: readonly QuickPickItem[] = [];
    /** By identity, not index: checks must survive a filter change. */
    private readonly checkedValue = new Set<QuickPickItem>();
    private selectedIndexValue = 0;
    private canPickManyValue = false;
    private okLabelValue: string | undefined = undefined;
    /** -1 while no rows are built. */
    private rowsWidth = -1;
    private structureKey = "";
    /** The list passes the element to onSelect, not its index. */
    // Stryker disable next-line ArrayDeclaration: `rebuildRows` replaces it before a row can be selected or clicked
    private rows: IItemRow[] = [];
    /** The item index on each content line of the list, `null` on a group line. */
    // Stryker disable next-line ArrayDeclaration: equivalent, `items` is set before every show and rebuilds it
    private lineItems: (number | null)[] = [];
    private suppressActiveNotification = false;
    /** The owner asked for no highlight ({@link clearActive}), as opposed to a multi-select that has none yet. */
    // Stryker disable next-line BooleanLiteral: it is read only with rows to check, and setting `items` resets it first
    private activeClearedByOwner = false;

    public constructor() {
        super();
        this.focusable = true;
        this.style = { fg: "quickInput.foreground", bg: "quickInput.background" };

        this.inputElement = new InputElement();
        this.inputElement.showBorder = false;
        // The query line is part of the picker: it inherits the picker's colors, not input.*.
        this.inputElement.style = { fg: INHERITED_FG, bg: INHERITED_BG, when: [DIMMED_WHEN_DISABLED] };
        this.inputElement.onChange = (value) => {
            this.onQueryChange?.(value);
        };
        this.queryRow = new QuickPickQueryRowElement(this.inputElement);
        this.inputRow = new PaddingContainerElement(this.queryRow, { left: CONTENT_PAD, right: CONTENT_PAD });

        this.messageLabel = new TextLabelElement("");
        this.messageRow = new PaddingContainerElement(this.messageLabel, { left: CONTENT_PAD, right: CONTENT_PAD });

        this.separatorRow = new TUIElement();

        // No `typeahead: false`: the rows carry no `label`, so the list's typeahead has nothing to match.
        this.list = new ListViewElement({ groupSeparatorColor: "pickerGroup.border" });
        // Focus stays in the query line: the list must not take it, or it would take the query's keystrokes.
        this.list.focusable = false;
        this.list.onSelect = (element) => {
            this.selectedIndexValue = this.rows.findIndex(({ row }) => row === element);
            this.notifyActive();
        };

        this.inputRow.layoutStyle = { height: vflexFixed(1), width: "fill" };
        this.messageRow.layoutStyle = { height: vflexFixed(1), width: "fill" };
        this.separatorRow.layoutStyle = { height: vflexFixed(1), width: "fill" };
        this.list.layoutStyle = { height: vflexFill(), width: "fill" };

        this.body = new VFlexElement();
        this.frame = new QuickPickFrameElement(this.body);
        this.appendChild(this.frame);
        this.buttonBars = new Map([
            ["title", this.frame.titleButtons],
            ["inline", this.queryRow.inlineButtons],
            ["input", this.queryRow.inputButtons],
        ]);
        for (const [location, bar] of this.buttonBars) {
            bar.id = `quickInput-${location}-buttons`;
        }
        this.queryRow.okButton.id = "quickInput-ok";

        this.syncStructure();
        // In the capture phase and prevented: the list moves its cursor and scrolls by default actions.
        for (const type of ["click", "contextmenu", "mousemove", "wheel"] as const) {
            this.addEventListener(
                type,
                (event) => {
                    if (this.enabled) return;
                    event.preventDefault();
                    event.stopPropagation();
                },
                { capture: true },
            );
        }
        this.addEventListener("keydown", (event) => {
            // Escape still closes a disabled picker: the overlay under it does that.
            if (!this.enabled) return;
            // Without a Back button the chord stays with the query line.
            if (event.key === "ArrowLeft" && event.altKey && this.backVisible) {
                event.preventDefault();
                this.goBack();
                return;
            }
            this.handleKeyDown(event.key, event);
        });
        // Upstream: a focus anywhere in the container goes to the input box.
        this.addEventListener("mousedown", () => {
            this.focus();
        });
        this.addEventListener("mousemove", (event) => {
            this.handleMouseMove(event);
        });
        this.addEventListener("click", (event) => {
            this.handleClick(event);
        });
        this.addEventListener("wheel", () => {
            this.resetButtonHover();
        });
    }

    /** Without it the buttons have no tooltips. */
    public attachHover(hover: QuickInputHoverService): void {
        this.buttonHover = new QuickInputButtonHover(this, hover, (point) => this.buttonAt(point));
    }

    /** Closes the tooltip of a button: what is under the mouse may have changed. */
    public resetButtonHover(): void {
        this.buttonHover?.reset();
    }

    public get items(): readonly QuickPickItem[] {
        return this.itemsValue;
    }

    /** Multi-select starts with no active row, as upstream `trySelectFirst`: the first step lands on the first row. */
    public set items(value: readonly QuickPickItem[]) {
        this.itemsValue = value;
        this.selectedIndexValue = this.canPickMany ? -1 : 0;
        this.activeClearedByOwner = false;
        this.rebuildRows();
        // Stryker disable next-line ObjectLiteral: a missing `notify` reads as `!undefined`, i.e. exactly like `notify: false`
        this.moveCursorTo(this.selectedIndexValue, { notify: false });
        this.clearCursorIfNoActive();
        this.list.scrollTop = 0;
        this.syncStructure();
    }

    /**
     * For the same query, without jumping the cursor to the top: the previous item is looked up by
     * label, description and detail; if it's gone, the previous index is clamped.
     */
    public refreshItems(value: readonly QuickPickItem[]): void {
        const previous = this.itemsValue.at(this.selectedIndexValue);
        let active = this.selectedIndexValue;
        this.itemsValue = value;
        if (active >= 0) {
            const same = previous === undefined ? -1 : value.findIndex((item) => sameItem(item, previous));
            active = same >= 0 ? same : Math.max(0, Math.min(active, value.length - 1));
        }
        this.rebuildKeepingView(active);
        // Stryker disable next-line CallExpression: rebuilding rows marks the list dirty, and `performLayout` starts with the same `syncStructure`, so the structure catches up before the frame
        this.syncStructure();
    }

    /** `-1` when no row is active ({@link clearActive}). */
    public get selectedIndex(): number {
        return this.selectedIndexValue;
    }

    /** Upstream's `activeItems = []` state: Enter accepts the typed text ({@link onAcceptEmpty}). */
    public clearActive(): void {
        this.selectedIndexValue = -1;
        this.activeClearedByOwner = true;
        this.clearCursorIfNoActive();
    }

    /** In check order; sorting by list order is up to whoever supplied the list. */
    public get checkedItems(): ReadonlySet<QuickPickItem> {
        return this.checkedValue;
    }

    /**
     * Mandatory first step of every show: the widget is shared, and without a reset the previous show's
     * checkboxes and mask stuck around (Enter in the command palette went to onAcceptMany).
     */
    public resetFlavorState(): void {
        // A list without an active row is multi-select's state: it must not outlive the flavor.
        // Stryker disable next-line EqualityOperator: at index 0 the extra `setActiveIndex(0)` stays on the same row
        if (this.canPickMany && this.selectedIndexValue < 0) this.setActiveIndex(0);
        this.canPickMany = false;
        this.okLabel = undefined;
        this.checkedValue.clear();
        this.onAcceptMany = null;
        this.onAcceptEmpty = null;
        this.onCheckedChange = null;
        this.onBack = null;
        this.backVisible = false;
        this.onTriggerButton = null;
        this.onTriggerItemButton = null;
        // Stryker disable next-line ArrayDeclaration: equivalent, a string has no `location`, so no bar takes it
        this.setButtons([]);
        this.password = false;
        this.ignoreFocusOut = false;
        this.enabled = true;
        this.groupsVisible = true;
        this.detailQuery = undefined;
    }

    public setCheckedItems(items: Iterable<QuickPickItem>): void {
        this.checkedValue.clear();
        for (const item of items) this.checkedValue.add(item);
        this.rebuildKeepingView();
    }

    /** Doesn't fire {@link onActiveItemChanged}: this isn't user navigation. */
    public setActiveIndex(index: number): void {
        if (this.itemsValue.length === 0) return;
        const clamped = Math.max(0, Math.min(this.itemsValue.length - 1, index));
        this.selectedIndexValue = clamped;
        this.moveCursorTo(clamped, { notify: false });
    }

    /** Like the arrows: clamped at the list edges, fires {@link onActiveItemChanged}. */
    public moveActive(delta: number): void {
        this.moveSelection(delta);
    }

    /**
     * `quickOpenSelect*` and `quickOpenNavigate*`: a single-select wraps, as upstream `shouldLoop = !canSelectMany`.
     * The arrows stay clamped: our keys don't change.
     */
    public stepActive(next: boolean): void {
        const count = this.itemsValue.length;
        // Stryker disable next-line ConditionalExpression: an empty list has no row to land on, whichever branch looks for one
        if (this.canPickMany || this.selectedIndexValue < 0 || count === 0) {
            this.moveSelection(next ? 1 : -1);
            return;
        }
        const target = (this.selectedIndexValue + (next ? 1 : -1) + count) % count;
        if (target !== this.selectedIndexValue) this.moveCursorTo(target, { notify: true });
    }

    public getQuery(): string {
        return this.inputElement.inputState.value;
    }

    /** `[start, end)` in string offsets, as upstream; the cursor goes to `end`. Typing next replaces the selection. */
    public setQuerySelection(start: number, end: number): void {
        const state = this.inputElement.inputState;
        const slots = new DisplayLine(state.value).slots;
        const to = slots.filter((slot) => slot.offset < end).length;
        const from = Math.min(to, slots.filter((slot) => slot.offset < start).length);
        state.moveCursorToStart();
        for (let i = 0; i < from; i++) state.moveCursorRight();
        for (let i = from; i < to; i++) state.selectRight();
        // Stryker disable next-line CallExpression: without marking dirty, layout won't rerun and the selection is drawn only on the next frame — observable only in the live app (TestApp lays out every frame unconditionally); the gate is the quick-input e2e scenario (frame file-dialog-typed)
        this.markDirty();
    }

    public setQuery(value: string): void {
        this.inputElement.inputState.value = value;
        this.markDirty();
    }

    public override focus(): void {
        if (this.enabled) this.inputElement.focus();
        else super.focus();
    }

    /**
     * The query is reported as displayed — masked, so the secret never reaches the inspector or e2e snapshots.
     * Checked rows are reported too: otherwise checks are visible nowhere but in the frame.
     */
    public override inspectState(): Record<string, unknown> {
        return {
            query: this.visibleQuery,
            activeIndex: this.selectedIndexValue,
            title: this.title,
            ...(this.enabled ? {} : { enabled: false }),
            ...(this.backVisible ? { back: true } : {}),
            items: this.itemsValue.map((item) => item.label),
            ...(this.canPickMany
                ? { checked: this.itemsValue.filter((item) => this.checkedValue.has(item)).map((item) => item.label) }
                : {}),
        };
    }

    /** One {@link MASK_CHAR} per grapheme cluster, matching how `InputElement` counts. */
    private get visibleQuery(): string {
        const query = this.getQuery();
        if (!this.password) return query;
        return MASK_CHAR.repeat(new DisplayLine(query).slots.length);
    }

    private get message(): { text: string; fg: string } | null {
        if (this.validationMessage !== null) {
            const fg =
                this.validationSeverity === "warning"
                    ? "editorWarning.foreground"
                    : this.validationSeverity === "info"
                      ? "editorInfo.foreground"
                      : "editorError.foreground";
            return { text: this.validationMessage, fg };
        }
        if (this.prompt !== undefined) {
            return { text: this.prompt, fg: "quickPick.promptForeground" };
        }
        return null;
    }

    /** Screen lines of the list, group lines included: the picker is at most {@link maxVisibleItems} lines tall. */
    private get visibleLineCount(): number {
        return Math.min(this.lineItems.length, this.maxVisibleItems);
    }

    private get headerRows(): number {
        return 1 + (this.message !== null ? 1 : 0);
    }

    private get totalHeight(): number {
        const listRows = this.visibleLineCount;
        const chrome = BORDER_THICKNESS + this.headerRows;
        // Top border + header + [separator + rows] + bottom border.
        if (listRows === 0) return chrome + BORDER_THICKNESS;
        return chrome + 1 + listRows + BORDER_THICKNESS;
    }

    private syncOkButton(): void {
        this.queryRow.setOkLabel(this.okLabelValue ?? (this.canPickManyValue ? DEFAULT_OK_LABEL : undefined));
    }

    private syncStructure(): void {
        // Services set these fields, but the query line renders them, so copy them on every sync.
        this.inputElement.placeholder = this.placeholder;
        this.inputElement.maskChar = this.password ? MASK_CHAR : undefined;
        const message = this.message;
        // Stryker disable next-line ConditionalExpression,EqualityOperator: equivalent, with no items `totalHeight` leaves the separator and the list no rows and the frame draws no separator on its bottom border
        const hasItems = this.itemsValue.length > 0;

        // Services set fields without setters, and syncStructure runs on every layout,
        // so the children are rebuilt only when the structure actually changed.
        const key = `${message === null ? "-" : message.fg}|${hasItems ? "list" : "-"}`;
        if (key !== this.structureKey) {
            this.structureKey = key;
            const children: TUIElement[] = [this.inputRow];
            if (message !== null) {
                this.messageLabel.style = { fg: message.fg };
                children.push(this.messageRow);
            }
            if (hasItems) {
                children.push(this.separatorRow);
                children.push(this.list);
            }
            this.body.replaceChildren(children);
            this.markDirty();
        }

        this.frame.setSeparatorRow(hasItems ? BORDER_THICKNESS + this.headerRows : null);
    }

    /** A narrow screen gives the picker less than {@link preferredWidth}: known only in layout. */
    private rebuildRows(innerWidth = Math.max(0, this.preferredWidth - BORDER_THICKNESS * 2)): void {
        this.resetButtonHover();
        this.rowsWidth = innerWidth;
        this.list.clear();
        this.rows = [];
        this.lineItems = [];
        const hasIcons = this.itemsValue.some((item) => item.icon !== undefined);
        const groups = this.groupsVisible;
        for (const [index, item] of this.itemsValue.entries()) {
            const row = buildItemRow(item, index, innerWidth, {
                hasIcons,
                groups,
                detailQuery: this.detailQuery,
                ...(this.canPickMany ? { checked: this.checkedValue.has(item) } : {}),
            });
            const separatorBefore = groups && item.separatorLabel !== undefined;
            // The list draws no line above its first row (upstream's `border-top` of `data-index="0"`).
            if (separatorBefore && index > 0) this.lineItems.push(null);
            const height = rowHeight(item);
            for (let i = 0; i < height; i++) this.lineItems.push(index);
            this.rows.push(row);
            this.list.appendRow(row.row, { separatorBefore, height });
        }
    }

    /**
     * Rows are immutable: without restoring scroll and cursor, a long list would jump on every `Space`.
     * An active row that was in view stays in view; one scrolled out of it by the wheel does not pull the list back.
     */
    private rebuildKeepingView(active = this.selectedIndexValue): void {
        const keepScroll = this.list.scrollTop;
        const line = this.lineItems.indexOf(this.selectedIndexValue);
        const scrolledAway = line < keepScroll || line >= keepScroll + this.visibleLineCount;
        this.selectedIndexValue = active;
        this.rebuildRows();
        this.list.scrollTop = keepScroll;
        this.clearCursorIfNoActive();
        // Stryker disable next-line ObjectLiteral: a missing `notify` reads as `!undefined`, i.e. exactly like `notify: false`
        this.moveCursorTo(active, { notify: false });
        if (scrolledAway) this.list.scrollTop = keepScroll;
    }

    private moveCursorTo(index: number, opts: { notify: boolean }): void {
        if (index < 0 || index >= this.itemsValue.length) return;
        // It may scroll the list.
        this.resetButtonHover();
        this.suppressActiveNotification = !opts.notify;
        try {
            this.list.setCursorTo(rowId(index));
        } finally {
            this.suppressActiveNotification = false;
        }
    }

    /** Rebuilding rows restores the list cursor, so a cleared active row has to be cleared again. */
    private clearCursorIfNoActive(): void {
        if (this.selectedIndexValue < 0) this.list.clearCursor();
    }

    private notifyActive(): void {
        if (this.suppressActiveNotification) return;
        this.onActiveItemChanged?.(this.itemsValue[this.selectedIndexValue], this.selectedIndexValue);
    }

    private handleKeyDown(key: string, event: { preventDefault(): void }): void {
        switch (key) {
            case "ArrowDown":
                event.preventDefault();
                this.moveSelection(1);
                break;
            case "ArrowUp":
                event.preventDefault();
                this.moveSelection(-1);
                break;
            case "PageDown":
                event.preventDefault();
                this.movePage(1);
                break;
            case "PageUp":
                event.preventDefault();
                this.movePage(-1);
                break;
            case " ":
                // Outside multi-select, Space is a query character: no preventDefault.
                if (this.canPickMany) {
                    event.preventDefault();
                    // Space on a freshly opened list still checks the first row.
                    if (this.selectedIndexValue < 0 && !this.activeClearedByOwner) this.moveSelection(1);
                    this.toggleChecked();
                }
                break;
            case "Enter":
                event.preventDefault();
                this.accept();
                break;
            case "Escape":
                event.preventDefault();
                this.onCancel?.();
                break;
        }
    }

    private moveSelection(delta: number): void {
        this.moveAlong([...this.itemsValue.keys()], delta);
    }

    /** As many lines of items as are in view: by item count, a page of short rows would jump over tall ones. */
    private movePage(direction: 1 | -1): void {
        const isItem = (index: number | null): index is number => index !== null;
        const top = this.list.scrollTop;
        const page = this.lineItems.slice(top, top + this.visibleLineCount).filter(isItem).length;
        this.moveAlong(this.lineItems.filter(isItem), direction * page);
    }

    /** `stops` are item indices in list order; an item taller than one stop repeats. */
    private moveAlong(stops: readonly number[], delta: number): void {
        if (stops.length === 0) return;
        // With no active row, arrows land on the list edge instead of stepping from -1.
        // Stryker disable next-line EqualityOperator: `delta` is never zero — arrows and pages step by at least 1
        const edge = delta > 0 ? -1 : stops.length;
        const from = this.selectedIndexValue < 0 ? edge : stops.indexOf(this.selectedIndexValue);
        // A multi-select with no active row starts from the top in both directions: upstream `focusPrevious` from none.
        const firstStepOfMany = this.canPickMany && this.selectedIndexValue < 0;
        const next = firstStepOfMany ? 0 : stops[Math.max(0, Math.min(stops.length - 1, from + delta))];
        if (next === this.selectedIndexValue) return;
        this.moveCursorTo(next, { notify: true });
    }

    /** Upstream `toggle`: only a multi-select with an active row has something to toggle. */
    public toggleChecked(): void {
        if (!this.canPickMany || this.selectedIndexValue < 0) return;
        const item = this.itemsValue.at(this.selectedIndexValue);
        if (item === undefined) return;
        if (!this.checkedValue.delete(item)) this.checkedValue.add(item);
        this.rebuildKeepingView();
        this.onCheckedChange?.();
    }

    /** The Back button, its key and `workbench.action.quickInputBack`. */
    public goBack(): void {
        if (this.backVisible) this.onBack?.();
    }

    /** Enter, a click, the OK button and `acceptSelectedQuickOpenItem` all end here. */
    public accept(): void {
        if (this.acceptMode === "value") {
            // The owner validates the accepted text itself: the message on screen may be the previous text's.
            this.onAcceptValue?.(this.getQuery());
            return;
        }
        if (this.validationMessage !== null && this.validationSeverity === "error") return;
        if (this.canPickMany) {
            // An empty checked set is an empty answer, not a cancel and not the row under the cursor.
            // Stryker disable next-line OptionalChaining: the show's owner sets the callback before opening; multi-select without onAcceptMany never happens in the app, the check is a safeguard
            this.onAcceptMany?.();
            return;
        }
        if (this.selectedIndexValue >= 0 && this.itemsValue.length > 0) {
            this.onAccept?.(this.itemsValue[this.selectedIndexValue], this.selectedIndexValue);
            return;
        }
        this.onAcceptEmpty?.();
    }

    private handleMouseMove(event: TUIMouseEvent): void {
        const index = this.itemIndexAt(event.screenY);
        if (index === null || index === this.selectedIndexValue) return;
        // Silently: hover isn't navigation and must not trigger the live preview.
        this.moveCursorTo(index, { notify: false });
    }

    /** In multi-select a click toggles the check: otherwise the first click would close the picker. */
    private handleClick(event: TUIMouseEvent): void {
        if (event.button !== "left") return;
        const position = this.frame.globalPosition;
        if (this.frame.isBackButtonAt(event.screenX - position.x, event.screenY - position.y)) {
            event.preventDefault();
            this.goBack();
            return;
        }
        if (event.target === this.queryRow.okButton) {
            this.accept();
            return;
        }
        for (const bar of this.buttonBars.values()) {
            const button = bar.buttonOf(event.target);
            if (button === undefined) continue;
            event.preventDefault();
            this.onTriggerButton?.(button);
        }
        const index = this.itemIndexAt(event.screenY);
        if (index === null) return;
        event.preventDefault();
        if (this.triggerItemButtonAt(new Point(event.screenX, event.screenY), index)) return;
        this.moveCursorTo(index, { notify: false });
        if (this.canPickMany) {
            this.toggleChecked();
            return;
        }
        this.accept();
    }

    private buttonAt(point: Point): IQuickInputButtonSpot | undefined {
        const position = this.frame.globalPosition;
        if (this.frame.isBackButtonAt(point.x - position.x, point.y - position.y)) {
            return { button: BACK_BUTTON, x: point.x, y: point.y };
        }
        for (const bar of this.buttonBars.values()) {
            const spot = bar.buttonAt(point);
            if (spot !== undefined) return spot;
        }
        const index = this.itemIndexAt(point.y);
        return index === null ? undefined : this.rows[index].buttonLine?.buttonAt(point);
    }

    /** `false` when the point of the row is not on a button. */
    private triggerItemButtonAt(point: Point, index: number): boolean {
        const button = this.rows[index].buttonLine?.press(point);
        if (button === undefined) return false;
        this.onTriggerItemButton?.(button, this.itemsValue[index]);
        return true;
    }

    /** Takes geometry from the list itself instead of recomputing the header height by hand. */
    private itemIndexAt(screenY: number): number | null {
        const row = screenY - this.list.globalPosition.y;
        if (row < 0 || row >= this.list.layoutSize.height) return null;
        // A group line and the gap under the tail of a scrolled list hold no item.
        return this.lineItems.at(this.list.scrollTop + row) ?? null;
    }

    public override getMinIntrinsicWidth(_height: number): number {
        return 20;
    }

    public override getMaxIntrinsicWidth(_height: number): number {
        return this.preferredWidth;
    }

    public override getMinIntrinsicHeight(_width: number): number {
        return this.totalHeight;
    }

    public override getMaxIntrinsicHeight(_width: number): number {
        return this.totalHeight;
    }

    protected override performLayout(constraints: BoxConstraints): Size {
        this.syncStructure();
        const natural = new Size(this.getMaxIntrinsicWidth(1), this.getMaxIntrinsicHeight(0));
        const size = constraints.constrain(natural);

        // Resize: label and description budgets were computed for the old width, so rebuild BEFORE laying out children.
        const innerWidth = Math.max(0, size.width - BORDER_THICKNESS * 2);
        if (this.itemsValue.length > 0 && innerWidth !== this.rowsWidth) {
            const keep = this.selectedIndexValue;
            this.rebuildRows(innerWidth);
            this.moveCursorTo(keep, { notify: false });
            this.clearCursorIfNoActive();
        }

        super.performLayout(BoxConstraints.tight(size));

        // Truncate the text rather than clip it: the trailing ellipsis must be visible.
        // `setText` only on change: it marks the tree dirty and we're inside layout —
        // an overlay with a `prompt` stayed layout-dirty and froze on its first frame.
        const message = this.message;
        if (message !== null) {
            const avail = Math.max(0, size.width - BORDER_THICKNESS * 2 - CONTENT_PAD * 2);
            const text = truncateEnd(message.text, avail);
            // Stryker disable next-line ConditionalExpression: the comparison is the fix — without it the tree stays dirty after every frame and the overlay freezes; observable only in a live frame, the gate is the `quick-input` demo scenario (e2e)
            if (this.messageLabel.getText() !== text) this.messageLabel.setText(text);
        }

        this.layoutChild(this.frame, 0, 0, BoxConstraints.tight(size));
        return size;
    }
}

/** Items are recreated on every refresh, so compare fields, not references. */
export function sameItem(a: QuickPickItem, b: QuickPickItem): boolean {
    return a.label === b.label && a.description === b.description && a.detail === b.detail;
}
