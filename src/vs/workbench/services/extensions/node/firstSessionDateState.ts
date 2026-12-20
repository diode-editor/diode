import type { IStateDescriptor, IStateService } from "../../../../platform/state/common/iStateService.ts";

/** The `telemetry.firstSessionDate` key in `storage.json`, as upstream. Empty string means "not written yet". */
export const FIRST_SESSION_DATE_STATE: IStateDescriptor<string> = {
    key: "telemetry.firstSessionDate",
    scope: "application",
    default: "",
};

/** Upstream `storageMain`: the date of the first launch is written once, as `toUTCString()`, and never changes. */
export function resolveFirstSessionDate(state: IStateService, now: () => Date = () => new Date()): string {
    const stored = state.get(FIRST_SESSION_DATE_STATE);
    if (stored !== "") return stored;
    const firstSessionDate = now().toUTCString();
    state.store(FIRST_SESSION_DATE_STATE, firstSessionDate);
    return firstSessionDate;
}
