import { Disposable, DisposableMap, type IDisposable } from "../../../../base/common/lifecycle.ts";
import type { CommandRegistry } from "../../../../platform/commands/common/commandRegistry.ts";
import { CommandRegistryDIToken } from "../../../../platform/commands/common/commandRegistry.ts";
import { token } from "../../../../platform/instantiation/common/diContainer.ts";
import type { IStateDescriptor, IStateService } from "../../../../platform/state/common/iStateService.ts";
import { StateServiceDIToken } from "../../../../platform/state/common/iStateService.ts";
import {
    type IProductIconService,
    ProductIconServiceDIToken,
} from "../../../../platform/theme/common/productIconService.ts";
import type { TextEditorPane } from "../../../browser/parts/editor/textEditorPane.ts";
import type { QuickInputService } from "../../../browser/parts/quickinput/quickInputService.ts";
import { QuickInputServiceDIToken } from "../../../browser/parts/quickinput/quickInputService.ts";
import type { QuickPickSession } from "../../../browser/parts/quickinput/quickPickSession.ts";
import type { IWorkbenchContribution } from "../../../common/iWorkbenchContribution.ts";
import type { QuickPickItem } from "../../../common/quickPickItem.ts";
import { EditorServiceDIToken, type IEditorService } from "../../../services/editor/common/editorService.ts";
import {
    type ILanguageStatus,
    type ILanguageStatusCommand,
    type LanguageStatusService,
    LanguageStatusServiceDIToken,
    type LanguageStatusSeverity,
} from "../../../services/languageStatus/common/languageStatusService.ts";
import type {
    IStatusBarEntry,
    IStatusBarEntryHandle,
    StatusBarEntryKind,
    StatusBarService,
} from "../../../services/statusbar/common/statusBarService.ts";
import { StatusBarServiceDIToken } from "../../../services/statusbar/common/statusBarService.ts";

export const LanguageStatusContributionDIToken =
    // Stryker disable next-line StringLiteral: token() returns a new Token and dependencies resolve by reference to it; the string inside is only a debug label
    token<LanguageStatusContribution>("LanguageStatusContribution");

export const LANGUAGE_STATUS_ID = "status.languageStatus";
export const LANGUAGE_STATUS_NAME = "Editor Language Status";

/** Upstream places it left of `status.editor.mode` (70); the EOL segment (80) stays to its left. */
const LANGUAGE_STATUS_PRIORITY = 75;

/** Upstream places pinned items right of `status.editor.mode` (70). */
const PINNED_PRIORITY = 65;

/** Ids of the pinned items. Upstream's key, `StorageScope.PROFILE`. `unknown`: validated on read. */
export const LANGUAGE_STATUS_DEDICATED_STATE: IStateDescriptor<unknown> = {
    key: "languageStatus.dedicated",
    scope: "global",
    default: [],
};

/**
 * Upstream `LanguageStatus._severityToComboCodicon`; a busy item turns it into a spinner, unless it is pinned:
 * then its own segment spins.
 */
export function languageStatusGlyph(statuses: readonly ILanguageStatus[], pinned: ReadonlySet<string>): string {
    if (statuses.some((status) => status.busy && !pinned.has(status.id))) return "$(loading~spin)";
    return SEVERITY_GLYPHS[statuses[0]?.severity ?? 0];
}

const SEVERITY_GLYPHS: Readonly<Record<LanguageStatusSeverity, string>> = {
    0: "$(bracket)",
    1: "$(bracket-dot)",
    2: "$(bracket-error)",
};

const SEVERITY_KINDS: Readonly<Record<LanguageStatusSeverity, StatusBarEntryKind | undefined>> = {
    0: undefined,
    1: "warning",
    2: "error",
};

interface ILanguageStatusPick extends QuickPickItem {
    readonly status: ILanguageStatus;
}

/**
 * Upstream `LanguageStatus` (contrib/languageStatus): one combined segment for the active editor's items,
 * and a segment of its own for each item the user pinned.
 * Deviation: a click opens a quick pick of the items instead of the hover — the bar has no hovers and not
 * every terminal has a mouse. Like upstream's hover, the open list follows the items: one that leaves "Loading" shows its new text and command without reopening.
 */
export class LanguageStatusContribution extends Disposable implements IWorkbenchContribution {
    public static dependencies = [
        EditorServiceDIToken,
        StatusBarServiceDIToken,
        LanguageStatusServiceDIToken,
        QuickInputServiceDIToken,
        CommandRegistryDIToken,
        ProductIconServiceDIToken,
        StateServiceDIToken,
    ] as const;

    private handle: IStatusBarEntryHandle | null = null;
    /** By item id. */
    private readonly pinnedHandles = this.register(new DisposableMap<string, IStatusBarEntryHandle>());
    private readonly pinned: Set<string>;
    private picker: QuickPickSession<ILanguageStatusPick> | null = null;
    private languageSubscription: IDisposable | null = null;
    // Stryker disable next-line ArrayDeclaration: the constructor's `follow` overwrites it before anything reads it
    private statuses: readonly ILanguageStatus[] = [];

    public constructor(
        private readonly editors: IEditorService,
        private readonly statusBar: StatusBarService,
        private readonly languageStatus: LanguageStatusService,
        private readonly quickInput: QuickInputService,
        private readonly commands: CommandRegistry,
        private readonly icons: IProductIconService,
        private readonly state: IStateService,
    ) {
        super();
        // As upstream's `_restoreState`: a damaged value is no pins, not an editor that does not start.
        const stored = state.get(LANGUAGE_STATUS_DEDICATED_STATE);
        this.pinned = new Set(Array.isArray(stored) ? (stored as string[]) : []);
        this.register(
            editors.onActiveEditorChanged((editor) => {
                this.follow(editor);
            }),
        );
        this.register(
            languageStatus.onDidChange(() => {
                this.update();
            }),
        );
        this.register(
            icons.onDidChange(() => {
                this.update();
            }),
        );
        this.register(
            statusBar.onDidChangeEntryVisibility(({ id, visible }) => {
                if (!visible && this.pinned.has(id)) this.setPinned(id, false);
            }),
        );
        this.register({
            dispose: () => {
                this.languageSubscription?.dispose();
                this.handle?.dispose();
                this.picker?.dispose();
            },
        });
        this.follow(editors.getActiveEditor());
    }

    private follow(editor: TextEditorPane | null): void {
        this.languageSubscription?.dispose();
        this.languageSubscription =
            editor?.onDidChangeLanguage(() => {
                this.update();
            }) ?? null;
        this.update();
    }

    private update(): void {
        const editor = this.editors.getActiveEditor();
        this.statuses = editor === null ? [] : this.languageStatus.getLanguageStatus(editor.uri, editor.languageId);
        this.updatePinned();
        if (this.statuses.length === 0) {
            this.handle?.dispose();
            this.handle = null;
            this.picker?.dispose();
            return;
        }
        this.refreshPicker();
        const text = this.icons.renderCodicons(languageStatusGlyph(this.statuses, this.pinned));
        if (this.handle !== null) {
            this.handle.update({ text });
            return;
        }
        this.handle = this.statusBar.addEntry({
            id: LANGUAGE_STATUS_ID,
            name: LANGUAGE_STATUS_NAME,
            text,
            alignment: "right",
            priority: LANGUAGE_STATUS_PRIORITY,
            onClick: () => {
                this.showPicker();
            },
        });
    }

    private updatePinned(): void {
        // By id: while an item is being replaced, the old and the new one are both there.
        const shown = new Map(
            this.statuses.filter(({ id }) => this.pinned.has(id)).map((status) => [status.id, status]),
        );
        for (const id of [...this.pinnedHandles.keys()]) {
            if (!shown.has(id)) this.pinnedHandles.deleteAndDispose(id);
        }
        for (const [id, status] of shown) {
            const fields = this.pinnedFields(status);
            const handle = this.pinnedHandles.get(id);
            if (handle === undefined) this.pinnedHandles.set(id, this.statusBar.addEntry({ id, ...fields }));
            else handle.update(fields);
        }
    }

    /** Upstream `LanguageStatus._asStatusbarEntry`. */
    private pinnedFields(status: ILanguageStatus): Omit<IStatusBarEntry, "id"> {
        const { command } = status;
        const tooltip = command?.tooltip ?? "";
        const text = [status.label, status.busy ? "$(loading~spin)" : ""].filter((part) => part !== "").join("  ");
        return {
            name: `${status.name} (Language Status)`,
            text: this.icons.renderCodicons(text),
            alignment: "right",
            priority: PINNED_PRIORITY,
            kind: SEVERITY_KINDS[status.severity],
            tooltip: tooltip === "" ? { value: status.detail, isTrusted: true, supportThemeIcons: true } : tooltip,
            onClick:
                command === undefined
                    ? undefined
                    : () => {
                          this.run(command);
                      },
        };
    }

    private setPinned(id: string, pinned: boolean): void {
        if (pinned) {
            this.pinned.add(id);
            // Hidden from the bar's menu earlier: pinning asks to see it again.
            this.statusBar.setHidden(id, false);
        } else {
            this.pinned.delete(id);
        }
        this.update();
        if (this.pinned.size === 0) this.state.remove(LANGUAGE_STATUS_DEDICATED_STATE);
        else this.state.store(LANGUAGE_STATUS_DEDICATED_STATE, [...this.pinned]);
    }

    private showPicker(): void {
        this.picker?.dispose();
        const picker = this.quickInput.createQuickPick<ILanguageStatusPick>({
            onDidChangeValue: () => undefined,
            onDidChangeActive: () => undefined,
            onDidChangeSelection: () => undefined,
            onDidAccept: () => {
                const command = picker.getState().selectedItems.at(0)?.status.command;
                // Deferred close: the rest of this Enter must not reach the editor that regains focus.
                queueMicrotask(() => {
                    picker.dispose();
                    this.run(command);
                });
            },
            onDidTriggerItemButton: ({ item }) => {
                const { id } = item.status;
                this.setPinned(id, !this.pinned.has(id));
            },
            // A hidden session draws nothing and takes `update` into its state only; the next open replaces it.
            onDidHide: () => undefined,
        });
        this.picker = picker;
        picker.update({ title: LANGUAGE_STATUS_NAME, items: this.picks() });
        picker.show();
    }

    /** The active row stays on the same item (by id) while the list is replaced. */
    private refreshPicker(): void {
        const picker = this.picker;
        if (picker === null) return;
        // Stryker disable next-line OptionalChaining: equivalent — an open list with items always has an active row, and an emptied one is disposed before it gets here
        const activeId = picker.getState().activeItems[0]?.status.id;
        const items = this.picks();
        const active = items.find((item) => item.status.id === activeId);
        // Stryker disable next-line ConditionalExpression: equivalent — `activeItems: [undefined]` matches no row, and the session then leaves the active row where the new items put it, as with no `activeItems`
        picker.update({ items, ...(active === undefined ? {} : { activeItems: [active] }) });
    }

    private picks(): ILanguageStatusPick[] {
        return this.statuses.map((status) => this.toPick(status));
    }

    private run(command: ILanguageStatusCommand | undefined): void {
        if (command === undefined) return;
        const { id, arguments: args } = command;
        try {
            // A rejected extension command is logged by the registry.
            this.commands.execute(id, ...args);
        } catch {
            // A command that throws synchronously must not take the editor down; the item stays usable.
        }
    }

    private toPick(status: ILanguageStatus): ILanguageStatusPick {
        const render = (text: string): string => this.icons.renderCodicons(text);
        const { command } = status;
        const pinned = this.pinned.has(status.id);
        return {
            status,
            label: render(status.label),
            // An empty description is not drawn at all, so it needs no guard.
            description: render(status.detail),
            ...(command === undefined ? {} : { hint: render(command.title) }),
            buttons: [
                {
                    id: 0,
                    label: this.icons.codicon(pinned ? "pinned" : "pin"),
                    tooltip: pinned ? "Remove from Status Bar" : "Add to Status Bar",
                },
            ],
        };
    }
}
