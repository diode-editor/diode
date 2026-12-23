import type { CommandAction } from "../../../../platform/actions/common/commandAction.ts";

import { BRANCH_ACTIONS } from "./branchActions.ts";
import {
    scmFocusChangesAction,
    scmFocusInputAction,
    scmOpenChangesAction,
    scmOpenFileAction,
    scmViewAsListAction,
    scmViewAsTreeAction,
    showScmAction,
} from "./changesActions.ts";
import { COMMIT_ACTIONS } from "./commitActions.ts";
import { compareWithHeadAction } from "./compareWithHeadAction.ts";
import { boundToRepository } from "./gitOpClient.ts";
import { gitMutating } from "./gitProgress.ts";
import { GRAPH_VIEW_ACTIONS } from "./graphActions.ts";
import { GRAPH_COMMIT_ACTIONS } from "./graphCommitActions.ts";
import { gitRefreshAction } from "./refreshActions.ts";
import { gitShowOutputAction, REMOTE_TAG_ACTIONS } from "./remoteTagActions.ts";
import {
    gitCleanAction,
    gitCleanAllAction,
    gitStageAction,
    gitStageAllAction,
    gitUnstageAction,
    gitUnstageAllAction,
} from "./stagingActions.ts";
import { STASH_ACTIONS } from "./stashActions.ts";
import { SYNC_ACTIONS } from "./syncActions.ts";

/**
 * Mutating commands are disabled during an operation ({@link gitMutating}): in VS Code this is a field
 * of each manifest command, here it is one list so it does not drift from the transport seams.
 */
export const SCM_ACTIONS: readonly CommandAction[] = [
    compareWithHeadAction,
    showScmAction,
    scmOpenFileAction,
    scmOpenChangesAction,
    scmViewAsTreeAction,
    scmViewAsListAction,
    scmFocusInputAction,
    scmFocusChangesAction,
    gitShowOutputAction,
    ...[
        gitRefreshAction,
        ...GRAPH_VIEW_ACTIONS,
        ...GRAPH_COMMIT_ACTIONS,
        gitStageAction,
        gitUnstageAction,
        gitStageAllAction,
        gitUnstageAllAction,
        gitCleanAction,
        gitCleanAllAction,
        ...COMMIT_ACTIONS,
        ...SYNC_ACTIONS,
        ...BRANCH_ACTIONS,
        ...STASH_ACTIONS,
        ...REMOTE_TAG_ACTIONS,
    ].map((action) => gitMutating(boundToRepository(action))),
];
