import type { ITreeRowHoverService } from "../vs/workbench/browser/treeRowHover.ts";
import type { IDecorationsService } from "../vs/workbench/services/decorations/common/decorations.ts";
import { NULL_DECORATIONS_SERVICE } from "../vs/workbench/services/decorations/common/decorations.ts";
import type { ManagedHoverService } from "../vs/workbench/services/hover/browser/managedHoverService.ts";
import { LabelService } from "../vs/workbench/services/label/common/labelService.ts";

import { createManagedHover } from "./managedHover.ts";

/** The home is `/home/me`: a path under it gets `~`. */
export const TEST_LABELS = new LabelService({ userHome: "/home/me" }, "linux");

/** The last arguments of `ExplorerComponent` for a test that doesn't look at the popup. */
export function unseenRowHover(): [ManagedHoverService, LabelService, IDecorationsService] {
    return [createManagedHover(), TEST_LABELS, NULL_DECORATIONS_SERVICE];
}

/** For a tree that is made before the app its popup mounts on: `hover` is asked on every report about the mouse. */
export function lateRowHover(hover: () => ITreeRowHoverService | undefined): ITreeRowHoverService {
    return {
        enter: (target) => hover()?.enter(target),
        leave: (target) => hover()?.leave(target),
        hide: (target) => hover()?.hide(target),
        update: (target) => hover()?.update(target),
    };
}
