import { codicon } from "../../../base/common/codicons.ts";
import { type CommandAction, HIDDEN_FROM_PALETTE } from "../../../platform/actions/common/commandAction.ts";
import { MenuId } from "../../../platform/actions/common/menuId.ts";
import type { ServiceAccessor } from "../../../platform/instantiation/common/diContainer.ts";
import { parseChord, parseKeybinding } from "../../../platform/keybinding/common/keybindingRegistry.ts";
import { ILogServiceDIToken } from "../../../platform/log/common/iLogServiceDIToken.ts";
import { ExplorerServiceDIToken } from "../../contrib/files/browser/explorerService.ts";
import type { EditorGroup } from "../../services/editor/browser/editorGroupModel.ts";
import { EditorGroupsServiceDIToken } from "../../services/editor/common/editorGroupsService.ts";
import { EditorServiceDIToken } from "../../services/editor/common/editorService.ts";
import type { WorkbenchDirection } from "../../services/layout/browser/layoutService.ts";
import { EditorPartComponentDIToken } from "../parts/editor/editorPartComponent.ts";

import { resolveAddressedTab } from "./editorTabTarget.ts";
import { editorTabTargetArg, editorTitleBarGroupArg, editorTitleBarGroupLocked } from "./menuContexts.ts";

/** Kitty/CSI-u are the only tiers where Ctrl+digit reaches the application. */
const EXTENDED_TIERS = "tier == 'kitty' || tier == 'csi-u'";

/**
 * With a single group the axis simply changes (as in VS Code); once the strip is laid out,
 * refuse and log it (one axis only — spec decision #2).
 */
function ensureAxis(accessor: ServiceAccessor, wanted: "columns" | "rows"): boolean {
    const part = accessor.get(EditorPartComponentDIToken);
    const groups = accessor.get(EditorGroupsServiceDIToken);
    if (part.orientation === wanted) return true;
    if (groups.groups.length === 1) {
        part.orientation = wanted;
        return true;
    }
    accessor
        .get(ILogServiceDIToken)
        .createLogger("workbench.editorGroups")
        .info(`split refused — strip axis is ${part.orientation}, wanted ${wanted}`);
    return false;
}

/** Activates the tab from the tab context menu before splitting: the split keeps its own editor active. */
function directionalSplit(
    accessor: ServiceAccessor,
    axis: "columns" | "rows",
    position: "before" | "after",
    // Stryker disable next-line ArrayDeclaration: the default only serves argument-less calls, and only a pair of numbers counts as an address — any other list behaves as empty
    args: readonly unknown[] = [],
): void {
    const groups = accessor.get(EditorGroupsServiceDIToken);
    const addressed = resolveAddressedTab(groups, args);
    if (addressed !== null) {
        groups.focusGroup(addressed.group.id, { focus: false });
        addressed.group.activateTab(addressed.index, { focus: false });
    }
    if (!ensureAxis(accessor, axis)) return;
    accessor.get(EditorServiceDIToken).splitActiveGroup({ position });
}

function directionalNewGroup(accessor: ServiceAccessor, axis: "columns" | "rows", position: "before" | "after"): void {
    if (!ensureAxis(accessor, axis)) return;
    accessor.get(EditorGroupsServiceDIToken).newGroup(position);
}

const DIRECTION_AXIS: Readonly<Record<WorkbenchDirection, "columns" | "rows">> = {
    left: "columns",
    right: "columns",
    up: "rows",
    down: "rows",
};

/** Before or after the group along the strip. */
const DIRECTION_POSITION: Readonly<Record<WorkbenchDirection, "before" | "after">> = {
    left: "before",
    up: "before",
    right: "after",
    down: "after",
};

/**
 * Upstream `findGroup({ direction }, from)` over our one-axis strip: across the axis there is no neighbor.
 * `undefined` at the strip's edge.
 */
export function groupInDirection(
    accessor: ServiceAccessor,
    direction: WorkbenchDirection,
    from: EditorGroup,
): EditorGroup | undefined {
    if (accessor.get(EditorPartComponentDIToken).orientation !== DIRECTION_AXIS[direction]) return undefined;
    const groups = accessor.get(EditorGroupsServiceDIToken).groups;
    return groups[groups.indexOf(from) + (DIRECTION_POSITION[direction] === "before" ? -1 : 1)];
}

/** Across the axis it is a no-op (US-10). */
function directionalFocus(accessor: ServiceAccessor, direction: WorkbenchDirection): void {
    const groups = accessor.get(EditorGroupsServiceDIToken);
    const target = groupInDirection(accessor, direction, groups.activeGroup);
    if (target !== undefined) groups.focusGroup(target.id);
}

export const splitEditorAction: CommandAction = {
    id: "workbench.action.splitEditor",
    title: "View: Split Editor",
    shortTitle: "Split Editor",
    // 0x1C (FS) is the only split binding that arrives on every tier.
    keybinding: parseKeybinding("mod+\\"),
    when: "editorGroupHasEditors",
    run(accessor) {
        accessor.get(EditorServiceDIToken).splitActiveGroup();
    },
};

export const splitEditorRightAction: CommandAction = {
    id: "workbench.action.splitEditorRight",
    title: "View: Split Editor Right",
    shortTitle: "Split Right",
    menus: [{ menuId: MenuId.EditorTitleContext, group: "2_split", order: 10, args: editorTabTargetArg }],
    when: "editorGroupHasEditors",
    run(accessor, ...args) {
        // Stryker disable next-line StringLiteral: splitActiveGroup compares the position only with "before", so "after" and any other string put the group in the same place
        directionalSplit(accessor, "columns", "after", args);
    },
};

/**
 * Splits across `workbench.editor.openSideBySideDirection`; the setting is not ours yet, so its upstream default
 * `right` holds and the split goes down.
 */
export const splitEditorOrthogonalAction: CommandAction = {
    id: "workbench.action.splitEditorOrthogonal",
    title: "View: Split Editor Orthogonal",
    when: "editorGroupHasEditors",
    run(accessor) {
        // Stryker disable next-line StringLiteral: see splitEditorRightAction — the position is compared only with "before"
        directionalSplit(accessor, "rows", "after");
    },
};

export const splitEditorLeftAction: CommandAction = {
    id: "workbench.action.splitEditorLeft",
    title: "View: Split Editor Left",
    when: "editorGroupHasEditors",
    run(accessor) {
        directionalSplit(accessor, "columns", "before");
    },
};

export const splitEditorDownAction: CommandAction = {
    id: "workbench.action.splitEditorDown",
    title: "View: Split Editor Down",
    shortTitle: "Split Down",
    menus: [{ menuId: MenuId.EditorTitleContext, group: "2_split", order: 20, args: editorTabTargetArg }],
    when: "editorGroupHasEditors",
    run(accessor, ...args) {
        // Stryker disable next-line StringLiteral: see splitEditorRightAction — the position is compared only with "before"
        directionalSplit(accessor, "rows", "after", args);
    },
};

export const splitEditorUpAction: CommandAction = {
    id: "workbench.action.splitEditorUp",
    title: "View: Split Editor Up",
    when: "editorGroupHasEditors",
    run(accessor) {
        directionalSplit(accessor, "rows", "before");
    },
};

export const newGroupRightAction: CommandAction = {
    id: "workbench.action.newGroupRight",
    title: "View: New Editor Group to the Right",
    run(accessor) {
        directionalNewGroup(accessor, "columns", "after");
    },
};

export const newGroupLeftAction: CommandAction = {
    id: "workbench.action.newGroupLeft",
    title: "View: New Editor Group to the Left",
    run(accessor) {
        directionalNewGroup(accessor, "columns", "before");
    },
};

export const newGroupBelowAction: CommandAction = {
    id: "workbench.action.newGroupBelow",
    title: "View: New Editor Group Below",
    run(accessor) {
        directionalNewGroup(accessor, "rows", "after");
    },
};

export const newGroupAboveAction: CommandAction = {
    id: "workbench.action.newGroupAbove",
    title: "View: New Editor Group Above",
    run(accessor) {
        directionalNewGroup(accessor, "rows", "before");
    },
};

/**
 * Ctrl+digit works only on kitty/csi-u, the Ctrl+K digit chord works everywhere. Default
 * bindings go up to the fifth group: Ctrl+6 is taken by alternate editor (spec decision #1).
 */
function focusGroupByIndexAction(ordinal: string, index: number, withKeys: boolean): CommandAction {
    const digit = String(index + 1);
    return {
        id: `workbench.action.focus${ordinal}EditorGroup`,
        title: `View: Focus ${ordinal} Editor Group`,
        shortTitle: `Focus ${ordinal} Editor Group`,
        ...(withKeys
            ? {
                  keybinding: { keys: parseKeybinding(`mod+${digit}`), when: EXTENDED_TIERS },
                  keybindings: [parseChord(`ctrl+k ${digit}`)],
              }
            : {}),
        run(accessor) {
            accessor.get(EditorGroupsServiceDIToken).focusGroup({ index });
        },
    };
}

export const focusFirstEditorGroupAction = focusGroupByIndexAction("First", 0, true);
export const focusSecondEditorGroupAction = focusGroupByIndexAction("Second", 1, true);
export const focusThirdEditorGroupAction = focusGroupByIndexAction("Third", 2, true);
export const focusFourthEditorGroupAction = focusGroupByIndexAction("Fourth", 3, true);
export const focusFifthEditorGroupAction = focusGroupByIndexAction("Fifth", 4, true);
export const focusSixthEditorGroupAction = focusGroupByIndexAction("Sixth", 5, false);
export const focusSeventhEditorGroupAction = focusGroupByIndexAction("Seventh", 6, false);
export const focusEighthEditorGroupAction = focusGroupByIndexAction("Eighth", 7, false);

export const focusLeftGroupAction: CommandAction = {
    id: "workbench.action.focusLeftGroup",
    title: "View: Focus Editor Group to the Left",
    keybinding: parseChord("mod+k mod+left"),
    run(accessor) {
        directionalFocus(accessor, "left");
    },
};

export const focusRightGroupAction: CommandAction = {
    id: "workbench.action.focusRightGroup",
    title: "View: Focus Editor Group to the Right",
    keybinding: parseChord("mod+k mod+right"),
    run(accessor) {
        directionalFocus(accessor, "right");
    },
};

export const focusAboveGroupAction: CommandAction = {
    id: "workbench.action.focusAboveGroup",
    title: "View: Focus Editor Group Above",
    keybinding: parseChord("mod+k mod+up"),
    run(accessor) {
        directionalFocus(accessor, "up");
    },
};

export const focusBelowGroupAction: CommandAction = {
    id: "workbench.action.focusBelowGroup",
    title: "View: Focus Editor Group Below",
    keybinding: parseChord("mod+k mod+down"),
    run(accessor) {
        directionalFocus(accessor, "down");
    },
};

export const navigateEditorGroupsAction: CommandAction = {
    id: "workbench.action.navigateEditorGroups",
    title: "View: Navigate Between Editor Groups",
    run(accessor) {
        accessor.get(EditorGroupsServiceDIToken).focusGroup({ direction: "cycle" });
    },
};

export const focusActiveEditorGroupAction: CommandAction = {
    id: "workbench.action.focusActiveEditorGroup",
    title: "View: Focus Active Editor Group",
    run(accessor) {
        const groups = accessor.get(EditorGroupsServiceDIToken);
        groups.focusGroup(groups.activeGroup.id);
    },
};

export const moveEditorToNextGroupAction: CommandAction = {
    id: "workbench.action.moveEditorToNextGroup",
    title: "View: Move Editor into Next Group",
    when: "editorGroupHasEditors",
    keybinding: { keys: parseKeybinding("ctrl+alt+right"), when: EXTENDED_TIERS },
    // Ctrl+K ←/→ are taken by legacy word-motion fallbacks, hence the Alt chord
    // (see docs/arch/workbench/EditorPart.md).
    keybindings: [parseChord("ctrl+k alt+right")],
    run(accessor) {
        accessor.get(EditorGroupsServiceDIToken).moveActiveEditorToGroup("next");
    },
};

export const moveEditorToPreviousGroupAction: CommandAction = {
    id: "workbench.action.moveEditorToPreviousGroup",
    title: "View: Move Editor into Previous Group",
    when: "editorGroupHasEditors",
    keybinding: { keys: parseKeybinding("ctrl+alt+left"), when: EXTENDED_TIERS },
    keybindings: [parseChord("ctrl+k alt+left")],
    run(accessor) {
        // The strip reads anything other than "next" as "previous": an empty string is the same step.
        // Stryker disable next-line StringLiteral: equivalent — see above
        accessor.get(EditorGroupsServiceDIToken).moveActiveEditorToGroup("previous");
    },
};

interface IMoveActiveEditorArgs {
    readonly to: string;
    readonly by?: unknown;
    readonly value?: unknown;
}

/** Upstream `isSelectedEditorsMoveCopyArg`, the command's argument constraint: `to` is required. */
function isMoveActiveEditorArgs(arg: unknown): arg is IMoveActiveEditorArgs {
    return typeof (arg as { to?: unknown } | null | undefined)?.to === "string";
}

/** Upstream `moveTab`: the target index is clamped into the group; past the end the tab goes last. */
function moveActiveTab(group: EditorGroup, to: string, value: number): void {
    const from = group.activeIndex;
    let index = from;
    switch (to) {
        case "first":
            index = 0;
            break;
        case "last":
            index = Infinity;
            break;
        case "left":
            index = from - value;
            break;
        case "right":
            index = from + value;
            break;
        case "center":
            index = Math.round(group.editorCount / 2) - 1;
            break;
        case "position":
            index = value - 1;
            break;
    }
    group.moveTab(from, Math.max(0, index));
}

/**
 * Upstream `moveCopyEditorsToGroup`. A direction across our one-axis strip is refused, as a directional split is;
 * at the strip's edge a new group is added there, as upstream `addGroup`.
 */
function activeEditorTargetGroup(accessor: ServiceAccessor, to: string, value: number): EditorGroup | null | undefined {
    const service = accessor.get(EditorGroupsServiceDIToken);
    const groups = service.groups;
    const source = service.activeGroup;
    switch (to) {
        case "left":
        case "right":
        case "up":
        case "down": {
            const neighbor = groupInDirection(accessor, to, source);
            if (neighbor !== undefined) return neighbor;
            if (!ensureAxis(accessor, DIRECTION_AXIS[to])) return undefined;
            return service.addGroup(source, DIRECTION_POSITION[to]);
        }
        case "first":
            return groups[0];
        case "last":
            return groups[groups.length - 1];
        case "previous": {
            const index = groups.indexOf(source);
            return index > 0 ? groups[index - 1] : service.addGroup(source, "before");
        }
        case "next": {
            const index = groups.indexOf(source);
            // Stryker disable next-line StringLiteral: addGroup compares the position only with "before"
            return index < groups.length - 1 ? groups[index + 1] : service.addGroup(source, "after");
        }
        case "center":
            return groups[groups.length / 2 - 1];
        case "position":
            return groups[value - 1];
    }
    return undefined;
}

/**
 * Upstream `moveActiveEditor` (vim `:tabm N`): `{ to, by: 'tab' | 'group', value }`, by tab by default, `value`
 * is a step for `left`/`right` and a 1-based position for `position`. Not in the palette, as upstream.
 */
export const moveActiveEditorAction: CommandAction = {
    id: "moveActiveEditor",
    title: "Move the active editor by tabs or groups",
    menus: HIDDEN_FROM_PALETTE,
    run(accessor, arg) {
        if (!isMoveActiveEditorArgs(arg)) return;
        const group = accessor.get(EditorGroupsServiceDIToken).activeGroup;
        if (group.activePane === null) return;
        const value = typeof arg.value === "number" ? arg.value : 1;
        const by = arg.by ?? "tab";
        if (by === "tab") {
            moveActiveTab(group, arg.to, value);
            return;
        }
        if (by !== "group") return;
        const target = activeEditorTargetGroup(accessor, arg.to, value);
        // An index past the strip reads `undefined`, a group that does not fit is `null`.
        if (target != null) accessor.get(EditorGroupsServiceDIToken).moveActiveEditorToGroup(target);
    },
};

export const copyEditorToNextGroupAction: CommandAction = {
    id: "workbench.action.copyEditorToNextGroup",
    title: "View: Duplicate Editor into Next Group",
    when: "editorGroupHasEditors",
    run(accessor) {
        accessor.get(EditorServiceDIToken).copyActiveEditorToGroup("next");
    },
};

export const copyEditorToPreviousGroupAction: CommandAction = {
    id: "workbench.action.copyEditorToPreviousGroup",
    title: "View: Duplicate Editor into Previous Group",
    when: "editorGroupHasEditors",
    run(accessor) {
        accessor.get(EditorServiceDIToken).copyActiveEditorToGroup("previous");
    },
};

export const moveActiveEditorGroupLeftAction: CommandAction = {
    id: "workbench.action.moveActiveEditorGroupLeft",
    title: "View: Move Editor Group Left",
    when: "multipleEditorGroups",
    run(accessor) {
        // Stryker disable next-line StringLiteral: the strip reads anything other than "next" as "previous" — equivalent
        accessor.get(EditorGroupsServiceDIToken).moveActiveGroup("previous");
    },
};

export const moveActiveEditorGroupRightAction: CommandAction = {
    id: "workbench.action.moveActiveEditorGroupRight",
    title: "View: Move Editor Group Right",
    when: "multipleEditorGroups",
    run(accessor) {
        accessor.get(EditorGroupsServiceDIToken).moveActiveGroup("next");
    },
};

export const joinTwoGroupsAction: CommandAction = {
    id: "workbench.action.joinTwoGroups",
    title: "View: Join Editor Group with Next Group",
    when: "multipleEditorGroups",
    run(accessor) {
        accessor.get(EditorGroupsServiceDIToken).joinTwoGroups();
    },
};

export const joinAllGroupsAction: CommandAction = {
    id: "workbench.action.joinAllGroups",
    title: "View: Join All Editor Groups",
    when: "multipleEditorGroups",
    run(accessor) {
        accessor.get(EditorGroupsServiceDIToken).joinAllGroups();
    },
};

const LOCK_ICON = codicon("lock");

/** Upstream `CLOSE_ORDER - 1`: the unlock button sits at the right end of the title. */
const UNLOCK_BUTTON_ORDER = 999_999;

/** Upstream `setEditorGroupLock`: a title bar passes its group id; the palette acts on the active group. */
function setEditorGroupLock(accessor: ServiceAccessor, locked: boolean | undefined, groupId: unknown): void {
    const groups = accessor.get(EditorGroupsServiceDIToken);
    const group = groups.groups.find((candidate) => candidate.id === groupId) ?? groups.activeGroup;
    group.lock(locked ?? !group.isLocked);
}

// Upstream also lists it in the title's "⋯" (`8_group_operations`, toggled): we have no other built-in
// `editor/title` items yet, and that one entry would put "⋯" into every group's tab row.
export const toggleEditorGroupLockAction: CommandAction = {
    id: "workbench.action.toggleEditorGroupLock",
    title: "View: Toggle Editor Group Lock",
    run(accessor, groupId) {
        setEditorGroupLock(accessor, undefined, groupId);
    },
};

// Upstream's `precondition` on the lock state is left out: our enablement is global, and it would
// disable the unlock button of an inactive locked group. Locking a locked group is a no-op anyway.
export const lockEditorGroupAction: CommandAction = {
    id: "workbench.action.lockEditorGroup",
    title: "View: Lock Editor Group",
    run(accessor, groupId) {
        setEditorGroupLock(accessor, true, groupId);
    },
};

export const unlockEditorGroupAction: CommandAction = {
    id: "workbench.action.unlockEditorGroup",
    title: "View: Unlock Editor Group",
    menus: [
        {
            menuId: MenuId.EditorTitle,
            title: "Unlock Group",
            group: "navigation",
            order: UNLOCK_BUTTON_ORDER,
            icon: LOCK_ICON,
            visible: editorTitleBarGroupLocked,
            args: editorTitleBarGroupArg,
        },
    ],
    run(accessor, groupId) {
        setEditorGroupLock(accessor, false, groupId);
    },
};

export const editorLayoutSingleAction: CommandAction = {
    id: "workbench.action.editorLayoutSingle",
    title: "View: Single Column Editor Layout",
    run(accessor) {
        accessor.get(EditorGroupsServiceDIToken).joinAllGroups();
    },
};

export const toggleEditorGroupLayoutAction: CommandAction = {
    id: "workbench.action.toggleEditorGroupLayout",
    title: "View: Toggle Vertical/Horizontal Editor Layout",
    // The canonical Shift+Alt+0 only on extended tiers (in legacy, `ESC )` is
    // indistinguishable from typing the character).
    keybinding: parseChord("ctrl+k alt+0"),
    keybindings: [{ keys: parseKeybinding("shift+alt+0"), when: EXTENDED_TIERS }],
    run(accessor) {
        accessor.get(EditorPartComponentDIToken).toggleOrientation();
    },
};

export const evenEditorWidthsAction: CommandAction = {
    id: "workbench.action.evenEditorWidths",
    title: "View: Reset Editor Group Sizes",
    when: "multipleEditorGroups",
    run(accessor) {
        accessor.get(EditorPartComponentDIToken).evenWeights();
    },
};

export const toggleMaximizeEditorGroupAction: CommandAction = {
    id: "workbench.action.toggleMaximizeEditorGroup",
    title: "View: Toggle Maximize Editor Group",
    when: "multipleEditorGroups",
    run(accessor) {
        accessor.get(EditorPartComponentDIToken).toggleMaximizeActiveGroup();
    },
};

export const closeEditorsInGroupAction: CommandAction = {
    id: "workbench.action.closeEditorsInGroup",
    title: "View: Close All Editors in Group",
    keybinding: parseChord("mod+k w"),
    when: "editorGroupHasEditors",
    run(accessor) {
        const service = accessor.get(EditorServiceDIToken);
        void service.closeAllEditors(accessor.get(EditorGroupsServiceDIToken).activeGroup);
    },
};

export const closeEditorsAndGroupAction: CommandAction = {
    id: "workbench.action.closeEditorsAndGroup",
    title: "View: Close Editor Group",
    run(accessor) {
        // The group collapses by itself once empty.
        const service = accessor.get(EditorServiceDIToken);
        void service.closeAllEditors(accessor.get(EditorGroupsServiceDIToken).activeGroup);
    },
};

export const closeAllEditorsAction: CommandAction = {
    id: "workbench.action.closeAllEditors",
    title: "View: Close All Editors",
    shortTitle: "Close All",
    menus: [{ menuId: MenuId.EditorTitleContext, group: "1_close", order: 50 }],
    keybinding: parseChord("mod+k mod+w"),
    when: "editorGroupHasEditors",
    run(accessor) {
        const service = accessor.get(EditorServiceDIToken);
        const groups = accessor.get(EditorGroupsServiceDIToken);
        void (async () => {
            // Not by the active group: it may be empty, and an already empty group does not collapse.
            for (;;) {
                const group = groups.groups.find((candidate) => candidate.editorCount > 0);
                if (group === undefined) return;
                const done = await service.closeAllEditors(group);
                if (!done) return;
            }
        })();
    },
};

export const explorerOpenToSideAction: CommandAction = {
    id: "explorer.openToSide",
    title: "File: Open to the Side",
    // In the legacy stream Ctrl+Enter is plain Enter (0x0d), so the canonical binding sits
    // behind a tier gate and the reachable path is Alt+Enter (`ESC CR`, a separate token).
    keybinding: parseKeybinding("alt+enter"),
    keybindings: [{ keys: parseKeybinding("ctrl+enter"), when: "tier != 'legacy'" }],
    when: "filesExplorerFocus",
    run(accessor) {
        const filePath = accessor.get(ExplorerServiceDIToken).getSelectedFilePath();
        if (filePath === null) return;
        accessor.get(EditorServiceDIToken).openFile(filePath, { group: "beside" });
    },
};

export const EDITOR_GROUP_ACTIONS: readonly CommandAction[] = [
    splitEditorAction,
    splitEditorOrthogonalAction,
    splitEditorRightAction,
    splitEditorLeftAction,
    splitEditorDownAction,
    splitEditorUpAction,
    newGroupRightAction,
    newGroupLeftAction,
    newGroupBelowAction,
    newGroupAboveAction,
    focusFirstEditorGroupAction,
    focusSecondEditorGroupAction,
    focusThirdEditorGroupAction,
    focusFourthEditorGroupAction,
    focusFifthEditorGroupAction,
    focusSixthEditorGroupAction,
    focusSeventhEditorGroupAction,
    focusEighthEditorGroupAction,
    focusLeftGroupAction,
    focusRightGroupAction,
    focusAboveGroupAction,
    focusBelowGroupAction,
    navigateEditorGroupsAction,
    focusActiveEditorGroupAction,
    moveEditorToNextGroupAction,
    moveEditorToPreviousGroupAction,
    moveActiveEditorAction,
    copyEditorToNextGroupAction,
    copyEditorToPreviousGroupAction,
    moveActiveEditorGroupLeftAction,
    moveActiveEditorGroupRightAction,
    joinTwoGroupsAction,
    joinAllGroupsAction,
    toggleEditorGroupLockAction,
    lockEditorGroupAction,
    unlockEditorGroupAction,
    editorLayoutSingleAction,
    toggleEditorGroupLayoutAction,
    evenEditorWidthsAction,
    toggleMaximizeEditorGroupAction,
    closeEditorsInGroupAction,
    closeEditorsAndGroupAction,
    closeAllEditorsAction,
    explorerOpenToSideAction,
];
