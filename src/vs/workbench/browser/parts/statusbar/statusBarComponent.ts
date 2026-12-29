import type { TUIContextMenuEvent, TUIMouseEvent } from "@tuidom/core/dom/events/tuiMouseEvent";
import type { TUIStyle } from "@tuidom/core/dom/styles/tuiStyle";
import type { TUIElement } from "@tuidom/core/dom/tuiElement";
import type { MenuEntry } from "@tuidom/elements/menu/popupMenuElement";

import { CHECKED_ICON } from "../../../../platform/actions/common/menuRegistry.ts";
import type { ContextMenuService } from "../../../../platform/contextview/browser/contextMenuService.ts";
import { ContextMenuServiceDIToken } from "../../../../platform/contextview/browser/contextMenuService.ts";
import { token } from "../../../../platform/instantiation/common/diContainer.ts";
import type { IManagedHoverTarget, ManagedHoverService } from "../../../services/hover/browser/managedHoverService.ts";
import { ManagedHoverServiceDIToken } from "../../../services/hover/browser/managedHoverService.ts";
import type {
    IStatusBarEntry,
    StatusBarEntryKind,
    StatusBarService,
} from "../../../services/statusbar/common/statusBarService.ts";
import { StatusBarServiceDIToken } from "../../../services/statusbar/common/statusBarService.ts";
import {} from "../../../services/themes/common/themeTokens.ts";
import { Component } from "../../component.ts";

import { StatusBarItemLabel } from "./statusBarItemLabel.ts";
import { StatusBarRowElement } from "./statusBarRowElement.ts";

export const StatusBarComponentDIToken = token<StatusBarComponent>("StatusBarComponent");

/** Inert segments (`Ln X, Col Y`, language) get no hover highlight: it would promise a click that does nothing. */
const CLICKABLE_STYLE: TUIStyle = {
    when: [{ states: ["hover"], bg: "statusBarItem.hoverBackground", fg: "statusBarItem.hoverForeground" }],
};
const INERT_STYLE: TUIStyle = {};

/**
 * Upstream `.statusbar-item.<kind>-kind`: the whole segment, its edge spaces included, on the kind's background.
 * The hover colors, like the plain hover, only for a segment with a command (upstream's `a:hover:not(.disabled)`).
 * Built once: the label's style setter then skips an unchanged one by identity on every cursor move.
 */
function kindStyles(kind: StatusBarEntryKind): { readonly clickable: TUIStyle; readonly inert: TUIStyle } {
    const prefix = `statusBarItem.${kind}`;
    const inert: TUIStyle = { bg: `${prefix}Background`, fg: `${prefix}Foreground` };
    const hover = { states: ["hover"], bg: `${prefix}HoverBackground`, fg: `${prefix}HoverForeground` } as const;
    return { inert, clickable: { ...inert, when: [hover] } };
}
const KIND_STYLES: Readonly<Record<StatusBarEntryKind, ReturnType<typeof kindStyles>>> = {
    error: kindStyles("error"),
    warning: kindStyles("warning"),
};

interface IHoveredEntry extends IManagedHoverTarget {
    readonly label: TUIElement;
    readonly entryId: string;
}

/**
 * The tree is built once and mutated in place: while the set of entries on each side stays the same,
 * only texts are updated, so cursor movement doesn't rebuild the subtree on every keystroke.
 * Labels live in a pool that only grows.
 */
export class StatusBarComponent extends Component {
    public static dependencies = [
        StatusBarServiceDIToken,
        ContextMenuServiceDIToken,
        ManagedHoverServiceDIToken,
    ] as const;

    public readonly view: StatusBarRowElement;

    private readonly leftLabels: StatusBarItemLabel[] = [];
    private readonly rightLabels: StatusBarItemLabel[] = [];
    private currentLeft: readonly IStatusBarEntry[] = [];
    private currentRight: readonly IStatusBarEntry[] = [];
    /** The entry the mouse entered last: whose tooltip the popup shows. */
    private hovered: IHoveredEntry | null = null;

    public constructor(
        private readonly statusBarService: StatusBarService,
        private readonly contextMenuService: ContextMenuService,
        private readonly hover: ManagedHoverService,
    ) {
        super();
        this.register({
            dispose: () => {
                this.hover.hide(this.hovered);
            },
        });
        this.view = new StatusBarRowElement();
        this.view.id = "statusBar";
        this.updateStyle();
        this.register(
            this.statusBarService.onDidChangeStyle(() => {
                this.updateStyle();
            }),
        );
        this.view.addEventListener("contextmenu", (event) => {
            event.preventDefault();
            this.showVisibilityMenu(event as TUIContextMenuEvent);
        });
        this.register(
            this.statusBarService.onDidChangeEntries(() => {
                this.renderEntries();
            }),
        );
        this.renderEntries();
    }

    private updateStyle(): void {
        const override = this.statusBarService.styleOverride();
        this.view.style = {
            fg: override?.foreground ?? "statusBar.foreground",
            bg: override?.background ?? "statusBar.background",
        };
    }

    private renderEntries(): void {
        const entries = this.statusBarService.entries();
        const left = entries.filter((entry) => entry.alignment !== "right");
        const right = entries.filter((entry) => entry.alignment === "right");
        const structureChanged = left.length !== this.currentLeft.length || right.length !== this.currentRight.length;
        this.currentLeft = left;
        this.currentRight = right;

        this.ensureLabels(this.leftLabels, "left", left.length);
        this.ensureLabels(this.rightLabels, "right", right.length);
        left.forEach((entry, i) => {
            this.syncLabel(this.leftLabels[i], entry);
        });
        right.forEach((entry, i) => {
            this.syncLabel(this.rightLabels[i], entry);
        });

        if (structureChanged) {
            this.view.setItems(this.leftLabels.slice(0, left.length), this.rightLabels.slice(0, right.length));
        }
        this.syncHover();
    }

    /** Another entry under the resting mouse is the hovered one gone; a new tooltip replaces the open one in place. */
    private syncHover(): void {
        const hovered = this.hovered;
        if (hovered === null) return;
        const entry = this.entryOfLabel(hovered.label);
        if (entry?.id !== hovered.entryId) {
            this.hover.hide(hovered);
            return;
        }
        hovered.content = entry.tooltip;
        this.hover.update(hovered);
    }

    /**
     * An equal text is skipped (as the style setter skips equal values), otherwise every cursor
     * move would mark the label dirty. The id follows the entry, not the pool index; dots are replaced
     * with dashes because inspector/e2e selectors don't support them (same as `ViewsService`).
     */
    private syncLabel(label: StatusBarItemLabel, entry: IStatusBarEntry): void {
        label.setEntryText(entry.text);
        const clickable = entry.onClick !== undefined;
        // No color is `fg: undefined`, which inherits the bar's foreground.
        label.style =
            entry.kind !== undefined
                ? KIND_STYLES[entry.kind][clickable ? "clickable" : "inert"]
                : { ...(clickable ? CLICKABLE_STYLE : INERT_STYLE), fg: entry.color };
        label.id = `statusBarItem-${entry.id.replaceAll(".", "-")}`;
    }

    /**
     * The entry's callback and tooltip are resolved at event time from the current snapshot, so reusing a label
     * needs no rebinding. Only the LEFT button runs the command: a right click asks for the visibility
     * menu and must not, say, check out a branch. Any button pressed on the entry closes its tooltip.
     */
    private ensureLabels(pool: StatusBarItemLabel[], side: "left" | "right", count: number): void {
        while (pool.length < count) {
            const index = pool.length;
            const label = new StatusBarItemLabel();
            // A pooled label past the end of the snapshot shows no entry.
            const entry = (): IStatusBarEntry | undefined =>
                (side === "left" ? this.currentLeft : this.currentRight).at(index);
            label.addEventListener("click", (event) => {
                if (event.button !== "left") return;
                entry()?.onClick?.();
            });
            label.addEventListener("mouseenter", () => {
                const current = entry();
                if (current === undefined) return;
                this.hovered = {
                    label,
                    entryId: current.id,
                    content: current.tooltip,
                    anchor: () => label.globalPosition,
                };
                this.hover.enter(this.hovered);
            });
            label.addEventListener("mouseleave", () => {
                this.hover.leave(this.hovered);
            });
            label.addEventListener("mousedown", () => {
                this.hover.hide(this.hovered);
            });
            pool.push(label);
        }
    }

    /**
     * Checkmarks cover all entries, hidden ones included (otherwise there'd be no way to bring them back).
     * A click outside any segment gives a menu without "Hide" — the way back when everything is hidden.
     */
    private showVisibilityMenu(event: TUIContextMenuEvent): void {
        const target = this.entryOfLabel(event.target);
        this.contextMenuService.showContextMenu({
            getOwner: () => this.view,
            getAnchor: () => ({ screenX: event.screenX, screenY: event.screenY }),
            getEntries: () => this.visibilityMenuEntries(target),
        });
    }

    private visibilityMenuEntries(target: IStatusBarEntry | null): MenuEntry[] {
        const entries: MenuEntry[] = this.statusBarService.allEntries().flatMap((entry) => {
            const name = entry.name;
            if (name === undefined) return [];
            const visible = !this.statusBarService.isHidden(entry.id);
            return [
                {
                    label: name,
                    id: entry.id,
                    icon: visible ? CHECKED_ICON : undefined,
                    onSelect: (): void => {
                        this.statusBarService.setHidden(entry.id, visible);
                    },
                },
            ];
        });
        if (target?.name === undefined) return entries;
        return [
            ...entries,
            { type: "separator" },
            {
                label: `Hide '${target.name}'`,
                onSelect: () => {
                    this.statusBarService.setHidden(target.id, true);
                },
            },
        ];
    }

    /** Searches CURRENT entries only: a removed entry's label is detached and can't be an event target. */
    private entryOfLabel(target: TUIElement | null): IStatusBarEntry | null {
        const left = this.currentLeft.findIndex((_, i) => this.leftLabels[i] === target);
        if (left >= 0) return this.currentLeft[left];
        const right = this.currentRight.findIndex((_, i) => this.rightLabels[i] === target);
        return right >= 0 ? this.currentRight[right] : null;
    }
}
