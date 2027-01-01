import { knownCodicon } from "../../../base/common/codicons.ts";
import { type IProductIconService, NERD_FONT_ICONS } from "../../../platform/theme/common/productIconService.ts";
import type { QuickInputButton } from "../../browser/parts/quickinput/quickInputButtonBarElement.ts";
import type {
    InputValidation,
    LateQuickPickItems,
    QuickInputService,
} from "../../browser/parts/quickinput/quickInputService.ts";
import type {
    QuickPickSession,
    QuickPickSessionItem,
    QuickPickSessionState,
} from "../../browser/parts/quickinput/quickPickSession.ts";
import type { QuickPickItem, QuickPickItemButton } from "../../common/quickPickItem.ts";
import type { IQuickInputBoxRequest, IQuickInputSink } from "../common/iExtensionWindowSinks.ts";
import { type IThemeColorResolver, NULL_THEME_COLOR_RESOLVER } from "../common/iThemeColorResolver.ts";
import {
    type IWireQuickInputButton,
    type IWireQuickPickEvent,
    type IWireQuickPickItem,
    type IWireQuickPickItems,
    type IWireQuickPickRequest,
    type IWireQuickPickSessionItem,
    type IWireQuickPickUpdate,
    type IWireValidationMessage,
    QUICK_INPUT_BACK_HANDLE,
} from "../common/wireTypes.ts";

import { type IRowIcon, isResourceIcon, resourceIconGlyph, themeIconGlyph } from "./themeIconGlyph.ts";

interface IExtensionQuickPickItem extends QuickPickSessionItem {
    readonly handle: number;
}

interface IExtensionQuickPick {
    readonly session: QuickPickSession<IExtensionQuickPickItem>;
    readonly inputBox: boolean;
    byHandle: ReadonlyMap<number, IExtensionQuickPickItem>;
}

/**
 * Request labels expand `$(name)`, except `value`: it is edited and goes back to
 * the extension. There is one overlay for the whole app: a token may only dismiss our own live
 * show; a preempted service has already resolved to `undefined` itself.
 */
export class QuickInputExtensionAdapter implements IQuickInputSink {
    private currentHandle: number | null = null;
    private readonly quickPicks = new Map<number, IExtensionQuickPick>();
    private readonly awaitingItems = new Map<number, (late: IWireQuickPickItems) => void>();

    public constructor(
        private readonly quickInput: QuickInputService,
        private readonly icons: IProductIconService = NERD_FONT_ICONS,
        /** Which theme color ids an item's icon may use; without it none. */
        private readonly themeColors: IThemeColorResolver = NULL_THEME_COLOR_RESOLVER,
    ) {}

    public async showInputBox(request: IQuickInputBoxRequest): Promise<string | undefined> {
        const ask = request.validate;
        // Always pass the validator: without a channel it answers "ok" to any text, which for
        // the widget is the same as no validation.
        const renderLabel = labelRenderer(this.icons);
        const validateInput = async (value: string): Promise<InputValidation | null> =>
            // Stryker disable next-line OptionalChaining: without `?.` validateInput rejects when the extension sent no validator, but it is called from the fire-and-forget runValidation branch, outside the test's stack. The "no validation" tests still PASS: the unhandled rejection crashes the runner (RuntimeError) instead of failing the test. A gap in localizing listener errors (docs/MUTATION.md → #275), not a gap in this line's tests.
            toValidation(await ask?.(value), this.icons);
        this.currentHandle = request.handle;
        try {
            // No conditional spreads: for picker options a missing field and
            // `undefined` are the same, so a branch would be a needless seam.
            return await this.quickInput.input({
                title: renderLabel(request.title),
                prompt: renderLabel(request.prompt),
                placeholder: renderLabel(request.placeHolder),
                // `value` is not a label: the user edits it and it goes back to the extension.
                value: request.value,
                valueSelection: request.valueSelection,
                password: request.password,
                ignoreFocusOut: request.ignoreFocusOut,
                validateInput,
            });
        } finally {
            this.release(request.handle);
        }
    }

    public async showQuickPick(
        request: IWireQuickPickRequest,
        onDidSelectItem: (index: number) => void = () => undefined,
    ): Promise<readonly number[] | undefined> {
        // Build the items once and reply with INDICES into this array: the extension
        // must get back its own objects, not ones rebuilt over the wire.
        const renderLabel = labelRenderer(this.icons);
        const toItems = (wire: readonly IWireQuickPickItem[]): QuickPickSessionItem[] =>
            wire.map((item) => toSessionItem(item, this.icons, this.themeColors));
        let items = toItems(request.items);
        const lateItems =
            request.itemsPending === true
                ? new Promise<LateQuickPickItems>((resolve) => {
                      this.awaitingItems.set(request.handle, (late) => {
                          items = toItems(late.items);
                          resolve({ items, picked: late.picked.map((index) => items[index]) });
                      });
                  })
                : undefined;
        // The widget also reports filtering that leaves the active row in place: upstream fires on a real move only.
        let lastActive: QuickPickItem | undefined;
        const onDidChangeActive = (item: QuickPickItem | undefined): void => {
            if (item === undefined || item === lastActive) return;
            lastActive = item;
            onDidSelectItem(items.indexOf(item));
        };
        this.currentHandle = request.handle;
        try {
            const options = {
                title: renderLabel(request.title),
                placeholder: renderLabel(request.placeHolder),
                prompt: renderLabel(request.prompt),
                matchOnDescription: request.matchOnDescription,
                matchOnDetail: request.matchOnDetail,
                ignoreFocusOut: request.ignoreFocusOut,
            };
            if (!request.canPickMany) {
                const picked = await this.quickInput.quickPick({
                    ...options,
                    items,
                    onDidChangeActive,
                    lateItems,
                });
                if (picked === undefined) return undefined;
                return [items.indexOf(picked)];
            }
            const picked = await this.quickInput.quickPickMany({
                ...options,
                items,
                picked: request.picked.map((index) => items[index]),
                onDidChangeActive,
                lateItems,
            });
            if (picked === undefined) return undefined;
            return picked.map((item) => items.indexOf(item));
        } finally {
            // Stryker disable next-line CallExpression: only frees the entry; items arriving after the show ended are ignored by `fillLate` either way
            this.awaitingItems.delete(request.handle);
            this.release(request.handle);
        }
    }

    public setQuickPickItems(late: IWireQuickPickItems): void {
        this.awaitingItems.get(late.handle)?.(late);
        this.awaitingItems.delete(late.handle);
    }

    public updateQuickPick(update: IWireQuickPickUpdate, emit: (event: IWireQuickPickEvent) => void): void {
        let pick = this.quickPicks.get(update.handle);
        if (pick === undefined) {
            pick = this.createQuickPick(update.handle, emit, update.inputBox === true);
            this.quickPicks.set(update.handle, pick);
        }
        const changes = toSessionChanges(update, pick, this.icons, this.themeColors);
        // Hide before applying the diff, show after: the picker must open already
        // in the new state and close without flashing it.
        if (update.visible === false) pick.session.hide();
        pick.session.update(changes);
        if (update.visible === true) pick.session.show();
    }

    public disposeQuickPick(handle: number): void {
        const pick = this.quickPicks.get(handle);
        if (pick === undefined) return;
        this.quickPicks.delete(handle);
        pick.session.dispose();
    }

    private createQuickPick(
        handle: number,
        emit: (event: IWireQuickPickEvent) => void,
        inputBox: boolean,
    ): IExtensionQuickPick {
        const handles = (items: readonly IExtensionQuickPickItem[]): number[] => items.map((item) => item.handle);
        const session = this.quickInput.createQuickPick<IExtensionQuickPickItem>(
            {
                onDidChangeValue: (value) => {
                    emit({ handle, kind: "changeValue", value });
                },
                onDidAccept: () => {
                    emit({ handle, kind: "accept" });
                },
                onDidChangeActive: (items) => {
                    emit({ handle, kind: "changeActive", items: handles(items) });
                },
                onDidChangeSelection: (items) => {
                    emit({ handle, kind: "changeSelection", items: handles(items) });
                },
                onDidHide: () => {
                    emit({ handle, kind: "hide" });
                },
                onDidTriggerBack: () => {
                    emit({ handle, kind: "triggerButton", button: QUICK_INPUT_BACK_HANDLE });
                },
                onDidTriggerButton: ({ id, checked }) => {
                    emit({ handle, kind: "triggerButton", button: id, checked });
                },
                onDidTriggerItemButton: ({ button: { id, checked }, item }) => {
                    emit({ handle, kind: "triggerItemButton", item: item.handle, button: id, checked });
                },
            },
            { echoOwnerChanges: true },
        );
        // Upstream's input box pre-fills its value selected: typing replaces it.
        if (inputBox) session.update({ valueSelection: WHOLE_VALUE });
        return { session, byHandle: new Map(), inputBox };
    }

    public cancel(handle: number): void {
        if (this.currentHandle !== handle) return;
        this.currentHandle = null;
        this.quickInput.cancel();
    }

    /** Clear the slot only if it is still ours: a preemption has already put another handle there. */
    private release(handle: number): void {
        if (this.currentHandle === handle) this.currentHandle = null;
    }
}

/** Silence (no validator) and `null` mean the same: the value is valid. */
function toValidation(
    message: IWireValidationMessage | null | undefined,
    icons: IProductIconService,
): InputValidation | null {
    if (message == null) return null;
    return { message: icons.renderCodicons(message.message), severity: message.severity };
}

/** For picker options a missing field and an empty string mean different things. */
function labelRenderer(icons: IProductIconService): (text: string | undefined) => string | undefined {
    return (text) => (text === undefined ? undefined : icons.renderCodicons(text));
}

/** Items are rebuilt entirely, and `activeItems`/`selectedItems` resolve against the NEW set. */
function toSessionChanges(
    update: IWireQuickPickUpdate,
    pick: IExtensionQuickPick,
    icons: IProductIconService,
    themeColors: IThemeColorResolver,
): Partial<QuickPickSessionState<IExtensionQuickPickItem>> {
    const renderLabel = labelRenderer(icons);
    const changes: Record<string, unknown> = {};
    for (const key of LABEL_FIELDS) {
        if (key in update) changes[key] = renderLabel(update[key] ?? undefined);
    }
    for (const key of PLAIN_FIELDS) {
        if (key in update) changes[key] = update[key] ?? undefined;
    }
    if ("valueSelection" in update) {
        changes.valueSelection = update.valueSelection ?? (pick.inputBox ? WHOLE_VALUE : undefined);
    }
    if ("validationMessage" in update) {
        const message = update.validationMessage;
        changes.validationMessage = renderLabel(message?.message);
        changes.validationSeverity = message?.severity ?? "error";
    }
    if (update.buttons !== undefined) {
        changes.back = update.buttons.some((button) => button.handle === QUICK_INPUT_BACK_HANDLE);
        changes.buttons = update.buttons
            .filter((button) => button.handle !== QUICK_INPUT_BACK_HANDLE)
            .map((button) => ({ ...toButton(button, icons), location: toButtonLocation(button.location) }))
            .filter(hasLabel);
    }
    if (update.items !== undefined) {
        const items = update.items.map((item) => ({
            handle: item.handle,
            ...toSessionItem(item, icons, themeColors),
            // `location` of an item's button is ignored, as upstream.
            buttons: item.buttons?.map((button) => toButton(button, icons)).filter(hasLabel),
        }));
        pick.byHandle = new Map(items.map((item) => [item.handle, item]));
        changes.items = items;
    }
    const resolve = (handles: readonly number[]): IExtensionQuickPickItem[] =>
        handles.flatMap((handle) => {
            const item = pick.byHandle.get(handle);
            return item === undefined ? [] : [item];
        });
    if (update.activeItems !== undefined) changes.activeItems = resolve(update.activeItems);
    if (update.selectedItems !== undefined) changes.selectedItems = resolve(update.selectedItems);
    return changes as Partial<QuickPickSessionState<IExtensionQuickPickItem>>;
}

/**
 * A terminal draws no image, so a button with an image or an unknown icon is its tooltip, as an icon-less menu action
 * is its title. With neither the label is empty.
 */
function toButton(button: IWireQuickInputButton, icons: IProductIconService): QuickPickItemButton {
    const icon = button.icon === undefined ? undefined : knownCodicon(button.icon);
    const glyph = icons.glyph(icon ?? "");
    const label = glyph === "" ? (button.tooltip ?? "").replace(/\s+/gu, " ").trim() : glyph;
    return { id: button.handle, label, tooltip: button.tooltip, checked: button.checked };
}

function hasLabel(button: QuickPickItemButton): boolean {
    return button.label !== "";
}

/** Upstream `QuickInputButtonLocation`: anything but `Inline` and `Input` is the title. */
function toButtonLocation(location: number | undefined): QuickInputButton["location"] {
    if (location === 2) return "inline";
    return location === 3 ? "input" : "title";
}

/** The widget clamps the range to the text. */
const WHOLE_VALUE: readonly [number, number] = [0, Number.MAX_SAFE_INTEGER];

const LABEL_FIELDS = ["title", "placeholder", "prompt"] as const;

/** `null` means "reset"; `value` is not a label, it gets edited. */
const PLAIN_FIELDS = [
    "step",
    "totalSteps",
    "value",
    "password",
    "ignoreFocusOut",
    "enabled",
    "busy",
    "canSelectMany",
    "matchOnDescription",
    "matchOnDetail",
    "keepScrollPosition",
] as const;

/** Both picker flavors. */
function toSessionItem(
    item: IWireQuickPickItem,
    icons: IProductIconService,
    themeColors: IThemeColorResolver,
): QuickPickSessionItem {
    const renderLabel = labelRenderer(icons);
    const icon = iconOf(item, icons, themeColors);
    return {
        // No glyph is no icon: a list without any has no icon column.
        icon: nonEmpty(icon?.glyph),
        iconColor: icon?.color,
        label: icons.renderCodicons(item.label),
        description: renderLabel(item.description),
        detail: renderLabel(item.detail),
        alwaysShow: item.alwaysShow,
        // Plain text, as upstream's `textContent`: `$(icon)` stays as typed.
        separatorLabel: item.separatorLabel,
    };
}

/** Upstream `expandItemProps`: `resourceUri` gives an icon only to `ThemeIcon.File` and `ThemeIcon.Folder`. */
function iconOf(
    { icon, resourceUri }: IWireQuickPickItem,
    icons: IProductIconService,
    themeColors: IThemeColorResolver,
): IRowIcon | null {
    if (icon === undefined) return null;
    if (resourceUri !== undefined && isResourceIcon(icon)) {
        return resourceIconGlyph(resourceUri, icon.id === "folder" || resourceUri.endsWith("/"), icons);
    }
    // `typeof`: a theme table answers `toString` too.
    return themeIconGlyph(icon, icons, (token) => typeof themeColors.resolve(token) === "number");
}

function nonEmpty(text: string | undefined): string | undefined {
    return text === "" ? undefined : text;
}
