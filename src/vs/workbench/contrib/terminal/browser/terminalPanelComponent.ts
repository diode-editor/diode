import type { TUIElement } from "@tuidom/core/dom/tuiElement";
import type { MenuEntry } from "@tuidom/elements/menu/popupMenuElement";
import { type ISelectOptionItem, SelectBoxElement } from "@tuidom/elements/selectbox/selectBoxElement";
import type { TerminalViewElement } from "@tuidom/elements/terminal/terminalViewElement";
import { TextLabelElement } from "@tuidom/elements/text/textLabelElement";

import { Disposable } from "../../../../base/common/lifecycle.ts";
import { MenuId } from "../../../../platform/actions/common/menuId.ts";
import { joinMenuGroups } from "../../../../platform/actions/common/menuRegistry.ts";
import { type MenuService, MenuServiceDIToken } from "../../../../platform/actions/common/menuService.ts";
import type { CommandRegistry } from "../../../../platform/commands/common/commandRegistry.ts";
import { CommandRegistryDIToken } from "../../../../platform/commands/common/commandRegistry.ts";
import type { IConfigurationService } from "../../../../platform/configuration/common/iConfigurationService.ts";
import { IConfigurationServiceDIToken } from "../../../../platform/configuration/common/iConfigurationServiceDIToken.ts";
import type { IContextKeyContributor } from "../../../../platform/contextkey/common/contextKeyContributor.ts";
import type { ContextKeyService } from "../../../../platform/contextkey/common/contextKeyService.ts";
import type { ContextMenuService } from "../../../../platform/contextview/browser/contextMenuService.ts";
import { ContextMenuServiceDIToken } from "../../../../platform/contextview/browser/contextMenuService.ts";
import { token } from "../../../../platform/instantiation/common/diContainer.ts";
import {
    type IStateDescriptor,
    type IStateService,
    StateServiceDIToken,
} from "../../../../platform/state/common/iStateService.ts";
import {
    type IProductIconService,
    NERD_FONT_ICONS,
    ProductIconServiceDIToken,
} from "../../../../platform/theme/common/productIconService.ts";
import type { ViewsService } from "../../../browser/parts/views/viewsService.ts";
import { ViewsServiceDIToken } from "../../../browser/parts/views/viewsService.ts";
import { bindSashHoverDelay } from "../../../browser/sashHoverDelay.ts";

import {
    applyTerminalColors,
    type TerminalColorsService,
    TerminalColorsServiceDIToken,
} from "./terminalColorsService.ts";
import type { ITerminalInstance, TerminalService } from "./terminalService.ts";
import { TERMINAL_VIEW_ID, TerminalServiceDIToken } from "./terminalService.ts";
import { TerminalTabbedViewElement, terminalTabsColumns } from "./terminalTabbedViewElement.ts";
import {
    setTerminalTabLabel,
    SWITCH_TERMINAL_SHOW_TABS,
    TERMINAL_TABS_WIDTH,
    terminalIndexedLabel,
    TerminalTabsList,
} from "./terminalTabsList.ts";
import { type TerminalWidgetFactory, TerminalWidgetFactoryDIToken } from "./terminalWidgetFactory.ts";

/** Where to return focus when the last terminal leaves; `EditorService` fits structurally. */
export interface ITerminalFocusFallback {
    focusEditor(): void;
}

export const TerminalFocusFallbackDIToken = token<ITerminalFocusFallback>("TerminalFocusFallback");
export const TerminalPanelComponentDIToken = token<TerminalPanelComponent>("TerminalPanelComponent");

export interface TerminalTabMenuContext {
    readonly instanceId: number;
}

export const SWITCH_TERMINAL_COMMAND_ID = "workbench.action.terminal.switchTerminal";

/** Selector for e2e/inspector. */
export const TERMINAL_ACTIVE_TAB_ID = "terminalActiveTab";

/**
 * Upstream `TerminalStorageKeys.TabsListWidth{Horizontal,Vertical}` (`StorageScope.PROFILE`):
 * the list width with the terminal in the panel and at the side. `unknown` — the value is
 * validated on read ({@link readTabsWidth}).
 */
const TERMINAL_TABS_WIDTH_HORIZONTAL_STATE: IStateDescriptor<unknown> = {
    key: "terminal.tabs-list-width-horizontal",
    scope: "global",
    default: null,
};
const TERMINAL_TABS_WIDTH_VERTICAL_STATE: IStateDescriptor<unknown> = {
    key: "terminal.tabs-list-width-vertical",
    scope: "global",
    default: null,
};

/** Unset, hand-edited or corrupt (not a positive whole number) — {@link TERMINAL_TABS_WIDTH}. */
function readTabsWidth(state: IStateService, descriptor: IStateDescriptor<unknown>): number {
    const value = state.get(descriptor);
    return Number.isInteger(value) && (value as number) > 0 ? (value as number) : TERMINAL_TABS_WIDTH;
}

/**
 * Not a `Component` subclass: there is no root control — the body and title widget
 * reach the panel via ViewsService. TUIElement has no unmount hooks, so the
 * component disposes widgets itself — when an instance closes and in its own dispose().
 */
export class TerminalPanelComponent extends Disposable implements IContextKeyContributor {
    public static dependencies = [
        TerminalServiceDIToken,
        ViewsServiceDIToken,
        TerminalFocusFallbackDIToken,
        IConfigurationServiceDIToken,
        ContextMenuServiceDIToken,
        CommandRegistryDIToken,
        TerminalColorsServiceDIToken,
        TerminalWidgetFactoryDIToken,
        StateServiceDIToken,
        MenuServiceDIToken,
        ProductIconServiceDIToken,
    ] as const;

    private widgets = new Map<number, TerminalViewElement>();
    private activeWidget: TerminalViewElement | null = null;

    public readonly tabs: TerminalTabsList;
    public readonly view: TerminalTabbedViewElement;
    // Stryker disable next-line StringLiteral: titleWidget sets the text before the label reaches the title
    private readonly activeTabLabel = new TextLabelElement("");
    /** Click target of {@link activeTabLabel}. */
    private activeTabInstanceId = 0;
    private readonly switcher = new SelectBoxElement();
    /** Where the list width of the terminal's current location is kept. */
    private tabsWidthState: IStateDescriptor<unknown>;

    public constructor(
        private readonly terminalService: TerminalService,
        private readonly viewsService: ViewsService,
        private readonly focusFallback: ITerminalFocusFallback,
        private readonly configuration: IConfigurationService,
        private readonly contextMenuService: ContextMenuService,
        private readonly commands: CommandRegistry,
        private readonly colors: TerminalColorsService,
        private readonly createWidget: TerminalWidgetFactory,
        private readonly state: IStateService,
        private readonly menus: MenuService,
        private readonly icons: IProductIconService = NERD_FONT_ICONS,
    ) {
        super();
        this.tabs = new TerminalTabsList(
            {
                onDidSelectInstance: (id) => {
                    this.terminalService.setActiveInstance(id);
                    if (this.configuration.get("terminal.integrated.tabs.focusMode") === "singleClick") {
                        this.terminalService.focusActive();
                    }
                },
                onDidActivateInstance: () => {
                    this.terminalService.focusActive();
                },
                onDidRequestContextMenu: (id, screenX, screenY) => {
                    this.showTabContextMenu(id, screenX, screenY);
                },
                onDidRequestEmptyAreaContextMenu: (screenX, screenY) => {
                    this.showEmptyAreaContextMenu(screenX, screenY);
                },
            },
            icons.nerdFont,
        );
        this.register(
            icons.onDidChange(() => {
                this.tabs.nerdFont = icons.nerdFont;
                this.syncChrome();
            }),
        );
        this.tabsWidthState = this.currentTabsWidthState();
        this.view = new TerminalTabbedViewElement(this.tabs.list, readTabsWidth(state, this.tabsWidthState));
        this.view.onDidChangeTabsWidth = (width) => {
            state.store(this.tabsWidthState, width);
        };
        this.view.onDidResetTabsWidth = () => {
            this.fitTabsWidth();
        };
        this.register(
            viewsService.onDidChangeLocations(() => {
                this.syncTabsWidthState();
            }),
        );
        this.register(
            bindSashHoverDelay(configuration, (ms) => {
                this.view.setSashHoverDelay(ms);
            }),
        );
        this.activeTabLabel.id = TERMINAL_ACTIVE_TAB_ID;
        this.activeTabLabel.style = { fg: "descriptionForeground" };
        // Clicking the name opens the tab menu, as in upstream (there it's a button with a dropdown).
        this.activeTabLabel.addEventListener("click", (event) => {
            this.showTabContextMenu(this.activeTabInstanceId, event.screenX, event.screenY + 1);
        });
        this.switcher.id = "terminalSwitcher";
        this.switcher.onDidSelect = ({ selected }) => {
            void this.commands.execute(SWITCH_TERMINAL_COMMAND_ID, selected);
        };

        this.register(
            terminalService.onDidOpenInstance((instance) => {
                this.handleOpen(instance);
            }),
        );
        this.register(
            terminalService.onDidCloseInstance((instance) => {
                this.handleClose(instance);
            }),
        );
        this.register(
            terminalService.onDidChangeActiveInstance((instance) => {
                this.handleActiveChange(instance);
            }),
        );
        this.register(
            colors.onDidChange((next) => {
                for (const [id, widget] of this.widgets) {
                    const instance = this.terminalService.getInstance(id);
                    /* v8 ignore start -- defensive: the widget is removed in handleClose together with the instance */
                    // Stryker disable next-line ConditionalExpression: unreachable (see above) — equivalent mutant
                    if (instance === null) continue;
                    /* v8 ignore stop */
                    applyTerminalColors(instance.session, widget, next, "panel");
                }
            }),
        );
        // A task terminal restarted under another name gets a new tab label.
        this.register(
            terminalService.onDidChangeInstanceTitle(() => {
                this.syncChrome();
            }),
        );
        this.register(
            terminalService.onDidRequestFocus(() => {
                this.activeWidget?.focus();
            }),
        );
        // Settings are read on every access; the event only triggers a redraw.
        this.register(
            configuration.onDidChangeConfiguration((event) => {
                if (event.affectsConfiguration("terminal.integrated.tabs")) this.syncChrome();
            }),
        );
        // Instances created before the component (the service resolves first in the same module).
        for (const instance of terminalService.getInstances()) this.handleOpen(instance);
        this.handleActiveChange(terminalService.getActiveInstance());

        // Widgets hold surface subscriptions: the rest are disposed here, each one in handleClose.
        this.register({
            dispose: () => {
                for (const widget of this.widgets.values()) widget.dispose();
                this.widgets.clear();
            },
        });
    }

    public updateContextKeys(contextKeys: ContextKeyService, active: TUIElement | null): void {
        contextKeys.set("terminalTabsFocus", active === this.tabs.list);
    }

    public get tabsVisible(): boolean {
        return this.view.isTabsVisible;
    }

    /** The list isn't visible — focus the active terminal: upstream calls `showPanel(true)` before this. */
    public focusTabs(): void {
        if (this.view.isTabsVisible) this.tabs.list.focus();
        else this.terminalService.focusActive();
    }

    /** Upstream's horizontal orientation is the panel; a side bar is vertical. */
    private currentTabsWidthState(): IStateDescriptor<unknown> {
        const container = this.viewsService.getViewContainerByViewId(TERMINAL_VIEW_ID);
        // Stryker disable next-line ConditionalExpression: equivalent — the location of an unknown container is null as well
        const location = container === null ? null : this.viewsService.getViewContainerLocation(container);
        return location === "sidebar" || location === "auxiliarybar"
            ? TERMINAL_TABS_WIDTH_VERTICAL_STATE
            : TERMINAL_TABS_WIDTH_HORIZONTAL_STATE;
    }

    /**
     * The terminal moved between the panel and a side bar (or the startup restore put it there) — the
     * other orientation's width. Re-reading the same key gives the same width: every change is stored.
     */
    private syncTabsWidthState(): void {
        this.tabsWidthState = this.currentTabsWidthState();
        this.view.setTabsWidth(readTabsWidth(this.state, this.tabsWidthState));
    }

    /** Double-click on the sash: as wide as the widest tab; already so — nothing (we have no narrow mode to shrink to). */
    private fitTabsWidth(): void {
        const width = terminalTabsColumns(this.tabs.idealWidth, this.view.layoutSize.width);
        if (width === this.view.tabsColumns) return;
        this.view.setTabsWidth(width);
        this.state.store(this.tabsWidthState, width);
    }

    private handleOpen(instance: ITerminalInstance): void {
        const widget = this.createWidget(instance);
        widget.addEventListener("focus", () => {
            this.terminalService.setFocusedPanelInstance(instance.id);
        });
        applyTerminalColors(instance.session, widget, this.colors.colors, "panel");
        this.widgets.set(instance.id, widget);
    }

    private handleClose(instance: ITerminalInstance): void {
        const widget = this.widgets.get(instance.id);
        /* v8 ignore start -- defensive: the service fires close only for an instance whose open the component saw */
        if (widget === undefined) return;
        /* v8 ignore stop */
        widget.dispose();
        this.widgets.delete(instance.id);
        this.syncChrome();
    }

    private handleActiveChange(instance: ITerminalInstance | null): void {
        // Focus doesn't survive a terminal swap: the outgoing widget is removed from the tree,
        // and FocusManager clears focus on that — after `exit` input went nowhere. So ask
        // BEFORE the swap and hand out focus again AFTER.
        const hadFocus = this.activeWidget !== null && holdsFocus(this.activeWidget);
        if (instance === null) {
            this.activeWidget = null;
        } else {
            const widget = this.widgets.get(instance.id);
            /* v8 ignore start -- defensive: onDidOpenInstance always precedes an active change */
            if (widget === undefined) return;
            /* v8 ignore stop */
            this.activeWidget = widget;
        }
        this.view.setTerminal(this.activeWidget);
        this.viewsService.setViewBody(TERMINAL_VIEW_ID, this.activeWidget === null ? null : this.view);
        this.syncChrome();
        if (!hadFocus) return;
        // If there is a next terminal, focus goes to it; if none is left,
        // return it to the editor, as VS Code does when the last shell exits.
        this.focusActiveOrEditor();
    }

    private focusActiveOrEditor(): void {
        if (this.activeWidget !== null) this.activeWidget.focus();
        else this.focusFallback.focusEditor();
    }

    /** Cheap (only a few rows), so it is rebuilt entirely on any change. */
    private syncChrome(): void {
        const instances = this.terminalService.getInstances();
        const active = this.terminalService.getActiveInstance();
        const hadTabsFocus = this.tabs.list.isFocused;
        this.tabs.setInstances(instances, active?.id ?? null);
        this.view.setLocation(this.configuration.get("terminal.integrated.tabs.location"));
        const showTabs = this.shouldShowTabs(instances.length);
        this.view.setTabsVisible(showTabs);
        // The focused list got hidden — focus goes to the terminal, or,
        // if no terminals are left (Kill All from the list), to the editor.
        if (hadTabsFocus && !showTabs) this.focusActiveOrEditor();
        this.viewsService.setViewTitleWidget(TERMINAL_VIEW_ID, this.titleWidget(instances, active));
    }

    /** Upstream `_shouldShowTabs`; group = instance, so `singleGroup` ≡ `singleTerminal`. */
    private shouldShowTabs(count: number): boolean {
        if (!this.configuration.get("terminal.integrated.tabs.enabled")) return false;
        if (this.configuration.get("terminal.integrated.tabs.hideCondition") === "never") return true;
        return count > 1;
    }

    private titleWidget(instances: readonly ITerminalInstance[], active: ITerminalInstance | null): TUIElement | null {
        if (active === null) return null;
        if (!this.configuration.get("terminal.integrated.tabs.enabled")) {
            const options: ISelectOptionItem[] = instances.map((instance, index) => ({
                text: terminalIndexedLabel(index, instance),
            }));
            options.push({ text: "─", isSeparator: true });
            options.push({ text: SWITCH_TERMINAL_SHOW_TABS });
            this.switcher.setOptions(options, instances.indexOf(active));
            return this.switcher;
        }
        if (!this.shouldShowActiveTerminal(instances.length)) return null;
        this.activeTabInstanceId = active.id;
        setTerminalTabLabel(this.activeTabLabel, active, this.icons.nerdFont);
        return this.activeTabLabel;
    }

    /** We have no narrow "icon" list — `singleTerminalOrNarrow` reduces to `singleTerminal`. */
    private shouldShowActiveTerminal(count: number): boolean {
        switch (this.configuration.get("terminal.integrated.tabs.showActiveTerminal")) {
            case "always":
                return true;
            case "never":
                return false;
            default:
                return count === 1;
        }
    }

    private showTabContextMenu(instanceId: number, screenX: number, screenY: number): void {
        const context: TerminalTabMenuContext = { instanceId };
        this.contextMenuService.showContextMenu({
            getOwner: () => this.view,
            getAnchor: () => ({ screenX, screenY }),
            menuId: MenuId.TerminalTabContext,
            menuContext: context,
        });
    }

    /** Upstream `_tabsListEmptyMenu` followed by `_getTabActions`, of which we have no Move Tabs Left/Right. */
    private showEmptyAreaContextMenu(screenX: number, screenY: number): void {
        const hideTabs: MenuEntry = {
            label: "Hide Tabs",
            onSelect: () => {
                void this.configuration.updateValue("terminal.integrated.tabs.enabled", false);
            },
        };
        this.contextMenuService.showContextMenu({
            getOwner: () => this.view,
            getAnchor: () => ({ screenX, screenY }),
            getEntries: () =>
                joinMenuGroups([
                    ...this.menus.getEntryGroups(MenuId.TerminalTabEmptyAreaContext),
                    { entries: [hideTabs] },
                ]),
        });
    }
}

function holdsFocus(widget: TerminalViewElement): boolean {
    const active = widget.getRoot()?.focusManager?.activeElement ?? null;
    return active?.getAncestorPath().includes(widget) === true;
}
