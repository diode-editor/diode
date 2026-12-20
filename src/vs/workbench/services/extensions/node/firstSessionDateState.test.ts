import { describe, expect, it } from "vitest";

import type { IStateDescriptor, IStateService } from "../../../../platform/state/common/iStateService.ts";
import { NULL_STATE_SERVICE } from "../../../../platform/state/common/nullStateService.ts";

import { FIRST_SESSION_DATE_STATE, resolveFirstSessionDate } from "./firstSessionDateState.ts";

function memoryState(seed: Record<string, unknown> = {}): IStateService & { readonly data: Record<string, unknown> } {
    const data = { ...seed };
    return {
        ...NULL_STATE_SERVICE,
        data,
        get: <T>(descriptor: IStateDescriptor<T>): T =>
            descriptor.key in data ? (data[descriptor.key] as T) : descriptor.default,
        store: <T>(descriptor: IStateDescriptor<T>, value: T): void => {
            data[descriptor.key] = value;
        },
    };
}

describe("resolveFirstSessionDate [api:env.isNewAppInstall]", () => {
    it("key and scope match upstream: `telemetry.firstSessionDate` in application state", () => {
        expect(FIRST_SESSION_DATE_STATE).toEqual({
            key: "telemetry.firstSessionDate",
            scope: "application",
            default: "",
        });
    });

    it("a stored date is returned as is and never rewritten", () => {
        const state = memoryState({ "telemetry.firstSessionDate": "Mon, 01 Jan 2024 00:00:00 GMT" });
        expect(resolveFirstSessionDate(state, () => new Date(0))).toBe("Mon, 01 Jan 2024 00:00:00 GMT");
        expect(state.data["telemetry.firstSessionDate"]).toBe("Mon, 01 Jan 2024 00:00:00 GMT");
    });

    it("first launch: now is stored as a UTC string, and a second call sees the same date", () => {
        const state = memoryState();
        let calls = 0;
        const now = (): Date => new Date(Date.UTC(2026, 11, 20, 10, 0, ++calls));
        expect(resolveFirstSessionDate(state, now)).toBe("Sun, 20 Dec 2026 10:00:01 GMT");
        expect(state.data["telemetry.firstSessionDate"]).toBe("Sun, 20 Dec 2026 10:00:01 GMT");
        expect(resolveFirstSessionDate(state, now)).toBe("Sun, 20 Dec 2026 10:00:01 GMT");
        expect(calls).toBe(1);
    });

    it("takes the current time by default", () => {
        const before = Date.now();
        const date = Date.parse(resolveFirstSessionDate(memoryState()));
        // toUTCString drops milliseconds.
        expect(date).toBeGreaterThan(before - 1000);
        expect(date).toBeLessThanOrEqual(Date.now());
    });
});
