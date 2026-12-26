import { describe, expect, it } from "vitest";

import { ProviderSessions } from "./extHostProviderSessions.ts";

describe("ProviderSessions", () => {
    it("finds an item by its session and index; no address, session or item is null", () => {
        const sessions = new ProviderSessions<string>();
        const id = sessions.add(["a", null, "c"]);
        expect(sessions.find([id, 2])).toBe("c");
        expect(sessions.find([id, 1])).toBeNull();
        expect(sessions.find([id, 3])).toBeNull();
        expect(sessions.find([id + 1, 0])).toBeNull();
        expect(sessions.find(undefined)).toBeNull();
    });

    it("a replaced item leaves the provider's own array alone", () => {
        const sessions = new ProviderSessions<string>();
        const answer = ["a", "b"];
        const id = sessions.add(answer);
        sessions.replace([id, 1], "resolved");
        expect(sessions.find([id, 1])).toBe("resolved");
        expect(answer).toEqual(["a", "b"]);
    });

    it("a release frees its session only", () => {
        const sessions = new ProviderSessions<string>();
        const first = sessions.add(["a"]);
        const second = sessions.add(["b"]);
        sessions.release(first);
        expect(sessions.has(first)).toBe(false);
        expect(sessions.find([first, 0])).toBeNull();
        expect(sessions.has(second)).toBe(true);
        expect(sessions.find([second, 0])).toBe("b");
    });
});
