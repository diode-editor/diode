import { codicon, type IProductIcon } from "../../../../base/common/codicons.ts";
import { TestResultState } from "../../../api/common/testingWireTypes.ts";

// Upstream `contrib/testing/browser/icons.ts` with `testStatesToIconColors` and `testStatesToRetiredIconColors` of `theme.ts`.

export interface ITestStateIcon {
    readonly icon: IProductIcon;
    /** A theme token. */
    readonly color: string;
    /** Upstream `testStatesToRetiredIconColors`: the token of an outdated result. */
    readonly retiredColor: string;
}

/** Upstream `testingRunIcon`. */
export const testingRunIcon = codicon("run");
/** Upstream `testingRunAllIcon`. */
export const testingRunAllIcon = codicon("run-all");
/** Upstream `testingDebugIcon`. */
export const testingDebugIcon = codicon("debug-alt-small");
/** Upstream `testingDebugAllIcon`. */
export const testingDebugAllIcon = codicon("debug-alt-small");
/** Upstream `testingRerunIcon`. */
export const testingRerunIcon = codicon("debug-rerun");
/** Upstream `testingCancelIcon`. */
export const testingCancelIcon = codicon("debug-stop");

/** Upstream `testingStatesToIcons` with `testStatesToIconColors`; Running is the spinner. */
export const testingStatesToIcons: Readonly<Partial<Record<TestResultState, ITestStateIcon>>> = {
    [TestResultState.Errored]: {
        icon: codicon("issues"),
        color: "testing.iconErrored",
        retiredColor: "testing.iconErrored.retired",
    },
    [TestResultState.Failed]: {
        icon: codicon("error"),
        color: "testing.iconFailed",
        retiredColor: "testing.iconFailed.retired",
    },
    [TestResultState.Passed]: {
        icon: codicon("pass"),
        color: "testing.iconPassed",
        retiredColor: "testing.iconPassed.retired",
    },
    [TestResultState.Queued]: {
        icon: codicon("history"),
        color: "testing.iconQueued",
        retiredColor: "testing.iconQueued.retired",
    },
    [TestResultState.Skipped]: {
        icon: codicon("debug-step-over"),
        color: "testing.iconSkipped",
        retiredColor: "testing.iconSkipped.retired",
    },
    [TestResultState.Unset]: {
        icon: codicon("circle-outline"),
        color: "testing.iconUnset",
        retiredColor: "testing.iconUnset.retired",
    },
};

/** The icon's color: dimmed for an outdated result (upstream's `retired` class). */
export function stateIconColor(icon: ITestStateIcon, retired: boolean): string {
    return retired ? icon.retiredColor : icon.color;
}
