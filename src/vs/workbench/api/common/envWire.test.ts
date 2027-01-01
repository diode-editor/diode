import { describe, expect, it } from "vitest";

import { parseWireEnvInitialize, parseWireEnvLogLevel } from "./envWire.ts";

describe("parseWireEnvInitialize [api:env.sessionId] [api:env.isNewAppInstall]", () => {
    it("takes the fields as sent", () => {
        expect(
            parseWireEnvInitialize({
                machineId: "m",
                shell: "/bin/sh",
                appRoot: "/r",
                logLevel: 1,
                channelLogLevels: [
                    { channel: "extensions.a.log", logLevel: 5 },
                    { channel: "extensions.b.log", logLevel: null },
                ],
                extensionLogLevels: [{ extensionId: "test.a", logLevel: 1 }],
                sessionId: "s-1",
                firstSessionDate: "Sun, 20 Dec 2026 10:00:00 GMT",
            }),
        ).toEqual({
            machineId: "m",
            shell: "/bin/sh",
            appRoot: "/r",
            logLevel: 1,
            channelLogLevels: [
                { channel: "extensions.a.log", logLevel: 5 },
                { channel: "extensions.b.log", logLevel: null },
            ],
            extensionLogLevels: [{ extensionId: "test.a", logLevel: 1 }],
            sessionId: "s-1",
            firstSessionDate: "Sun, 20 Dec 2026 10:00:00 GMT",
        });
    });

    it("garbage becomes empty strings and upstream's default level Info", () => {
        const empty = {
            machineId: "",
            shell: "",
            appRoot: "",
            logLevel: 3,
            channelLogLevels: [],
            extensionLogLevels: [],
            sessionId: "",
            firstSessionDate: "",
        };
        expect(parseWireEnvInitialize(null)).toEqual(empty);
        expect(
            parseWireEnvInitialize({
                machineId: 1,
                shell: {},
                appRoot: [],
                logLevel: "trace",
                channelLogLevels: [null, { logLevel: 1 }, { channel: 7, logLevel: 1 }],
                extensionLogLevels: [null, { logLevel: 1 }, { extensionId: 7, logLevel: 1 }],
                sessionId: null,
                firstSessionDate: 0,
            }),
        ).toEqual(empty);
    });
});

describe("parseWireEnvLogLevel", () => {
    it("a channel is kept only as a string", () => {
        expect(parseWireEnvLogLevel({ logLevel: 1, channel: "c" })).toEqual({ logLevel: 1, channel: "c" });
        expect(parseWireEnvLogLevel({ logLevel: 1, channel: 2 })).toStrictEqual({ logLevel: 1 });
    });

    it("every API level, bounds included, passes", () => {
        expect([0, 1, 2, 3, 4, 5].map((logLevel) => parseWireEnvLogLevel({ logLevel }).logLevel)).toEqual([
            0, 1, 2, 3, 4, 5,
        ]);
    });

    it("outside the API's range, a fraction, a non-number or no object — Info", () => {
        for (const raw of [{ logLevel: -1 }, { logLevel: 6 }, { logLevel: 1.5 }, { logLevel: "1" }, {}, null, 7]) {
            expect(parseWireEnvLogLevel(raw)).toEqual({ logLevel: 3 });
        }
    });
});
