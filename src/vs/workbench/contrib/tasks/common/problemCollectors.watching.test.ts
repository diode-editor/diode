import { describe, expect, it } from "vitest";

import { builtinExtension } from "../../../../../TestUtils/extensionManifests.ts";
import { settle } from "../../../../../TestUtils/timing.ts";
import { Uri } from "../../../../base/common/uri.ts";
import { createRange } from "../../../../editor/common/core/iRange.ts";
import { type IMarkerData, MarkerSeverity } from "../../../../platform/markers/common/iMarker.ts";
import { MarkerService } from "../../../../platform/markers/common/markerService.ts";

import { type IProblemCollectorEvent, WatchingProblemCollector } from "./problemCollectors.ts";
import { type IProblemMatcher, type IWatchingMatcher } from "./problemMatcher.ts";
import { ProblemMatcherRegistry } from "./problemMatcherRegistry.ts";

const uri = (name: string): string => Uri.file(`/ws/${name}.ts`).toString();

/** `$tsc-watch` of the built-in TypeScript extension, with `${cwd}` resolved as a run does. */
function tscWatch(): IProblemMatcher {
    const registry = new ProblemMatcherRegistry();
    registry.registerExtensions([builtinExtension("diode-lsp-typescript")], () => undefined);
    return { ...registry.resolve("$tsc-watch")!, filePrefix: "/ws" };
}

const WATCHING: IWatchingMatcher = {
    activeOnStart: false,
    beginsPattern: { regexp: /^begin(?: (\S+))?$/, file: 1 },
    endsPattern: { regexp: /^end$/, file: 1 },
};

/** Problems are `name:line message`. */
function matcher(overrides: Partial<IProblemMatcher> = {}): IProblemMatcher {
    return {
        owner: "o",
        applyTo: "allDocuments",
        fileLocation: "relative",
        filePrefix: "/ws",
        pattern: { regexp: /^(\S+\.ts):(\d+) (.*)$/, kind: "location", file: 1, line: 2, message: 3 },
        watching: WATCHING,
        ...overrides,
    };
}

function marker(message: string): IMarkerData {
    return { severity: MarkerSeverity.Error, range: createRange(0, 0, 0, 0), message };
}

function build(matchers: readonly IProblemMatcher[], open: readonly string[] = []) {
    const markers = new MarkerService();
    const collector = new WatchingProblemCollector(matchers, {
        markers,
        isOpen: (resource) => open.includes(resource),
        files: { exists: () => Promise.resolve(false), resolve: () => Promise.reject(new Error("no fs")) },
    });
    const events: IProblemCollectorEvent[] = [];
    collector.onDidStateChange((event) => events.push(event));
    return {
        markers,
        collector,
        events,
        kinds: () => events.map((event) => event.kind.replace("backgroundProcessing", "")),
        messages: (owner = "o") => markers.read({ owner }).map((m) => m.message),
        /** Resolves once the lines are processed. */
        feed: async (...lines: string[]) => {
            for (const line of lines) collector.processLine(line);
            await settle(0);
        },
    };
}

describe("WatchingProblemCollector", () => {
    it("tsc --watch: the errors of the first cycle are gone after the second one", async () => {
        const h = build([tscWatch()]);
        h.collector.aboutToStart();
        expect(h.kinds()).toStrictEqual(["Begins"]);
        await h.feed(
            "[10:00:00 AM] Starting compilation in watch mode...",
            "",
            "a.ts(1,7): error TS2322: Type 'string' is not assignable to type 'number'.",
            "b.ts(2,1): error TS2304: Cannot find name 'x'.",
            "",
            "[10:00:01 AM] Found 2 errors. Watching for file changes.",
        );
        // The first line is inside the cycle `activeOnStart` began: no second begin.
        expect(h.kinds()).toStrictEqual(["Begins", "Ends"]);
        expect(h.markers.read().map((m) => [m.owner, m.resource, m.code, m.range.start])).toStrictEqual([
            ["typescript", uri("a"), "2322", { line: 0, character: 6 }],
            ["typescript", uri("b"), "2304", { line: 1, character: 0 }],
        ]);
        expect(h.collector.numberOfMatches).toBe(0);
        await h.feed(
            "[10:00:05 AM] File change detected. Starting incremental compilation...",
            "",
            "b.ts(3,1): error TS2304: Cannot find name 'x'.",
        );
        expect(h.kinds()).toStrictEqual(["Begins", "Ends", "Begins"]);
        expect(h.messages("typescript")).toHaveLength(2);
        await h.feed("[10:00:06 AM] Found 1 error. Watching for file changes.");
        expect(h.kinds()).toStrictEqual(["Begins", "Ends", "Begins", "Ends"]);
        expect(h.markers.read().map((m) => [m.resource, m.range.start.line])).toStrictEqual([[uri("b"), 2]]);
        await h.feed(
            "[10:00:07 AM] File change detected. Starting incremental compilation...",
            "[10:00:08 AM] Found 0 errors. Watching for file changes.",
        );
        expect(h.markers.read()).toStrictEqual([]);
    });

    it("aboutToStart begins only `activeOnStart` matchers and remembers their old markers", async () => {
        const inactive = build([matcher()]);
        inactive.collector.aboutToStart();
        expect(inactive.kinds()).toStrictEqual([]);
        const h = build([matcher({ watching: { ...WATCHING, activeOnStart: true } })]);
        h.markers.changeOne("o", uri("a"), [marker("before")]);
        h.collector.aboutToStart();
        await h.feed("end");
        expect(h.kinds()).toStrictEqual(["Begins", "Ends"]);
        expect(h.messages()).toStrictEqual([]);
    });

    it("a begin inside a cycle and an end outside one are ordinary lines", async () => {
        const any = { regexp: /^(\S+)()$/, kind: "file", file: 1, message: 1 } as const;
        const h = build([matcher({ pattern: any })]);
        await h.feed("end", "begin");
        // The line that begins or ends a cycle is no problem itself.
        expect(h.collector.numberOfMatches).toBe(0);
        await h.feed("begin");
        expect([h.kinds(), h.collector.numberOfMatches]).toStrictEqual([["Begins"], 1]);
        await h.feed("end");
        expect([h.kinds(), h.collector.numberOfMatches]).toStrictEqual([["Begins", "Ends"], 0]);
        // As problems: "end" of before the cycle was forgotten by its begin.
        expect(h.messages()).toStrictEqual(["begin"]);
    });

    it("a begin line that names a file: only that file's old markers are cleaned, at the end of the cycle", async () => {
        const h = build([matcher()]);
        h.markers.changeOne("o", uri("a"), [marker("old a")]);
        h.markers.changeOne("o", uri("b"), [marker("old b")]);
        await h.feed("begin a.ts");
        expect(h.messages()).toStrictEqual(["old a", "old b"]);
        await h.feed("end");
        expect(h.messages()).toStrictEqual(["old b"]);
        // Without a file: all of the owner's.
        h.markers.changeOne("other", uri("b"), [marker("other's")]);
        await h.feed("begin", "end");
        expect(h.messages()).toStrictEqual([]);
        expect(h.messages("other")).toStrictEqual(["other's"]);
        // What an earlier cycle cleaned is not cleaned again.
        h.markers.changeOne("o", uri("b"), [marker("new b")]);
        await h.feed("begin a.ts", "end");
        expect(h.messages()).toStrictEqual(["new b"]);
    });

    it("a new cycle forgets the previous one's problems, undelivered ones too", async () => {
        const h = build([matcher()]);
        await h.feed("a.ts:1 between cycles");
        expect(h.collector.numberOfMatches).toBe(1);
        await h.feed("begin");
        expect([h.collector.numberOfMatches, h.collector.maxMarkerSeverity]).toStrictEqual([0, undefined]);
        await h.feed("b.ts:1 in the cycle", "end");
        expect(h.messages()).toStrictEqual(["in the cycle"]);
        // The same problem in the next cycle is delivered again.
        h.markers.changeOne("o", uri("b"), []);
        await h.feed("begin", "b.ts:1 in the cycle", "end");
        expect(h.messages()).toStrictEqual(["in the cycle"]);
    });

    it("the end event has the named groups of the end line", async () => {
        const endsPattern = { regexp: /^ready on (?<host>\w+):(?<port>\d+)$/ };
        const h = build([matcher({ watching: { ...WATCHING, endsPattern } })]);
        await h.feed("begin", "ready on localhost:8080");
        expect(h.events[1].capturedVariables).toStrictEqual(
            new Map([
                ["host", "localhost"],
                ["port", "8080"],
            ]),
        );
        const plain = build([matcher()]);
        await plain.feed("begin", "end");
        expect(plain.events).toStrictEqual([
            { kind: "backgroundProcessingBegins" },
            { kind: "backgroundProcessingEnds" },
        ]);
    });

    it("each matcher has its own cycle; an end cleans its owner only", async () => {
        const second: IWatchingMatcher = {
            activeOnStart: false,
            beginsPattern: { regexp: /^(?:begin|begin2)$/ },
            endsPattern: { regexp: /^end2$/ },
        };
        const h = build([matcher(), matcher({ owner: "o2", watching: second })]);
        h.markers.changeOne("o", uri("a"), [marker("first's")]);
        h.markers.changeOne("o2", uri("a"), [marker("second's")]);
        await h.feed("begin");
        expect(h.kinds()).toStrictEqual(["Begins", "Begins"]);
        await h.feed("end");
        expect([h.messages("o"), h.messages("o2")]).toStrictEqual([[], ["second's"]]);
        await h.feed("end2");
        expect(h.messages("o2")).toStrictEqual([]);
        expect(h.kinds()).toStrictEqual(["Begins", "Begins", "Ends", "Ends"]);
    });

    it("applyTo: old markers of an open file stay with closedDocuments", async () => {
        const h = build([matcher({ applyTo: "closedDocuments" })], [uri("a")]);
        h.markers.changeOne("o", uri("a"), [marker("open")]);
        h.markers.changeOne("o", uri("b"), [marker("closed")]);
        await h.feed("begin", "a.ts:1 skipped", "end");
        expect(h.messages()).toStrictEqual(["open"]);
    });

    it("forceDelivery: the last resource's markers without waiting for the output to move on", async () => {
        const h = build([matcher()]);
        h.collector.forceDelivery();
        await h.feed("begin", "a.ts:1 one");
        expect(h.messages()).toStrictEqual([]);
        h.collector.forceDelivery();
        expect(h.messages()).toStrictEqual(["one"]);
    });

    it("done: the markers the watcher delivered are cleaned, for the lines still queued too", async () => {
        const h = build([matcher()]);
        for (const line of ["begin", "a.ts:1 one", "end"]) h.collector.processLine(line);
        await h.collector.done();
        expect(h.messages()).toStrictEqual([]);
        expect(h.kinds()).toStrictEqual(["Begins", "Ends"]);
    });

    it("isWatching: any matcher with a background part; without one problems are still collected", async () => {
        const h = build([matcher({ watching: undefined })]);
        expect(h.collector.isWatching()).toBe(false);
        expect(build([matcher({ watching: undefined }), matcher()]).collector.isWatching()).toBe(true);
        await h.feed("begin", "a.ts:1 one", "b.ts:1 two", "end");
        expect(h.kinds()).toStrictEqual([]);
        expect(h.messages()).toStrictEqual(["one"]);
    });
});
