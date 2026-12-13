import type { CommandAction } from "../../../platform/actions/common/commandAction.ts";
import { MenuId } from "../../../platform/actions/common/menuId.ts";
import type { ServiceAccessor } from "../../../platform/instantiation/common/diContainer.ts";
import { parseChord, parseKeybinding } from "../../../platform/keybinding/common/keybindingRegistry.ts";
import { KeybindingWeight } from "../../../platform/keybinding/common/keybindingResolver.ts";
import { EditorGroupsServiceDIToken } from "../../services/editor/common/editorGroupsService.ts";
import { HistoryServiceDIToken } from "../../services/history/browser/historyService.ts";
import {
    LayoutServiceDIToken,
    type WorkbenchDirection,
    type WorkbenchPart,
} from "../../services/layout/browser/layoutService.ts";
import { AuxiliaryBarServiceDIToken } from "../parts/auxiliarybar/auxiliaryBarService.ts";
import { PanelServiceDIToken } from "../parts/panel/panelService.ts";
import { SidebarServiceDIToken } from "../parts/sidebar/sidebarService.ts";
import { ViewsServiceDIToken } from "../parts/views/viewsService.ts";

import { groupInDirection } from "./editorGroupActions.ts";

/**
 /**
  * Not VS Code's `1_history_nav`: groups sort as strings, and
  * `"1_goto" < "1_history_nav"` would push the navigation items below "Go to File".
  */
const HISTORY_GROUP = "0_history_nav";

/**
 * The canonical binding applies only where the terminal delivers it (on legacy Ctrl+Alt+-
 * is indistinguishable from Alt+-); Ctrl+K Ctrl+B works everywhere.
 *
 * The chord's second part has a modifier: the paired keypress is pinned to the target of
 * its keydown (`TuiApplication.pinnedKeypressTarget`), and the command switches the
 * tab — the target leaves the tree, and a bare character would be typed into the abandoned document.
 *
 * No `when` on purpose: without history it is a no-op, as in VS Code; and without a
 * focus-scoped key the step is correctly suppressed by a modal overlay.
 */
export const navigateBackAction: CommandAction = {
    id: "workbench.action.navigateBack",
    title: "Go Back",
    shortTitle: "Back",
    menus: [{ menuId: MenuId.MenubarGoMenu, group: HISTORY_GROUP, order: 10, when: "canNavigateBack" }],
    keybinding: parseChord("ctrl+k ctrl+b"),
    keybindings: [{ keys: parseKeybinding("ctrl+alt+-"), when: "tier != 'legacy'" }],
    run(accessor) {
        accessor.get(HistoryServiceDIToken).goBack();
    },
};

export const navigateForwardAction: CommandAction = {
    id: "workbench.action.navigateForward",
    // The Ctrl+K Ctrl+F chord is shared with the pc binding of `editor.action.formatSelection` and currently wins over it (the collision is recorded in docs/arch/workbench/Commands.md#коллизии-дефолтов). The weight keeps this behavior until the collision is resolved.
    weight: KeybindingWeight.WorkbenchContrib,
    title: "Go Forward",
    shortTitle: "Forward",
    menus: [{ menuId: MenuId.MenubarGoMenu, group: HISTORY_GROUP, order: 20, when: "canNavigateForward" }],
    keybinding: parseChord("ctrl+k ctrl+f"),
    keybindings: [{ keys: parseKeybinding("ctrl+shift+-"), when: "tier != 'legacy'" }],
    run(accessor) {
        accessor.get(HistoryServiceDIToken).goForward();
    },
};

const OPPOSITE: Readonly<Record<WorkbenchDirection, WorkbenchDirection>> = {
    left: "right",
    right: "left",
    up: "down",
    down: "up",
};

const ACTIVE_CONTAINER: Readonly<
    Record<Exclude<WorkbenchPart, "editor">, (accessor: ServiceAccessor) => string | null>
> = {
    sidebar: (accessor) => accessor.get(SidebarServiceDIToken).getActiveViewletId(),
    panel: (accessor) => accessor.get(PanelServiceDIToken).getActiveViewId(),
    auxiliarybar: (accessor) => accessor.get(AuxiliaryBarServiceDIToken).getActiveViewId(),
};

/** Upstream `navigateToSidebar`/`navigateToPanel`/`navigateToAuxiliaryBar`: the part's active container takes focus. */
function focusSidePart(accessor: ServiceAccessor, part: Exclude<WorkbenchPart, "editor">): void {
    const containerId = ACTIVE_CONTAINER[part](accessor);
    // Stryker disable next-line ConditionalExpression: equivalent — openViewContainer ignores an id it does not know, and null is none
    if (containerId !== null) accessor.get(ViewsServiceDIToken).openViewContainer(containerId, true);
}

/**
 * Upstream `BaseNavigationAction`: from an editor group to the neighbor group in the direction, past the strip's
 * edge to the visible neighbor part; coming back into the editor focus lands on the active group when nothing lies
 * between it and the part, otherwise on the first group (moving right) or the last one.
 */
function navigate(accessor: ServiceAccessor, direction: WorkbenchDirection): void {
    const layout = accessor.get(LayoutServiceDIToken);
    const groups = accessor.get(EditorGroupsServiceDIToken);
    const focused = layout.getFocusedPart();
    if (focused === "editor") {
        const target = groupInDirection(accessor, direction, groups.activeGroup);
        if (target !== undefined) {
            groups.focusGroup(target.id);
            return;
        }
    }
    const neighbor = layout.getVisibleNeighborPart(focused, direction);
    if (neighbor === undefined) return;
    if (neighbor !== "editor") {
        focusSidePart(accessor, neighbor);
        return;
    }
    const between = groupInDirection(accessor, OPPOSITE[direction], groups.activeGroup);
    if (between === undefined) {
        groups.focusGroup(groups.activeGroup.id);
        return;
    }
    const strip = groups.groups;
    groups.focusGroup((direction === "right" ? strip[0] : strip[strip.length - 1]).id);
}

/** No default bindings, as upstream: vim calls them on `Ctrl+W h/j/k/l`. */
function navigateAction(id: string, title: string, direction: WorkbenchDirection): CommandAction {
    return {
        id,
        title,
        run(accessor) {
            navigate(accessor, direction);
        },
    };
}

export const navigateLeftAction = navigateAction(
    "workbench.action.navigateLeft",
    "View: Navigate to the View on the Left",
    "left",
);
export const navigateRightAction = navigateAction(
    "workbench.action.navigateRight",
    "View: Navigate to the View on the Right",
    "right",
);
export const navigateUpAction = navigateAction("workbench.action.navigateUp", "View: Navigate to the View Above", "up");
export const navigateDownAction = navigateAction(
    "workbench.action.navigateDown",
    "View: Navigate to the View Below",
    "down",
);
