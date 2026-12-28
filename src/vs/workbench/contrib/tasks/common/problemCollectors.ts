// Upstream's `problemCollectors.ts`: `StartStopProblemCollector` with the `Clean` strategy for tasks that end,
// `WatchingProblemCollector` for background ones. Not ported: the `onModelRemoved` workaround (replaying the
// cycle's lines when a file is closed) and the events only upstream's terminal and chat listen to.

import { onUnexpectedError } from "../../../../base/common/errors.ts";
import { Emitter } from "../../../../base/common/event.ts";
import type { IMarkerData, MarkerSeverity } from "../../../../platform/markers/common/iMarker.ts";
import type { MarkerService } from "../../../../platform/markers/common/markerService.ts";

import {
    type ApplyToKind,
    captureOf,
    createLineMatcher,
    getResource,
    type ILineMatcher,
    type IProblemMatch,
    type IProblemMatcher,
    type IProblemMatcherFiles,
    isSet,
    type IWatchingMatcher,
} from "./problemMatcher.ts";

export interface IProblemCollectorHost {
    readonly markers: MarkerService;
    /** A text model of the resource (`uri.toString()`) is open: `applyTo`. */
    isOpen(resource: string): boolean;
    readonly files: IProblemMatcherFiles;
}

/** Upstream's `IMarkerData.makeKeyOptionalMessage(marker, false)`: the message is not part of the key. */
function markerKey(marker: IMarkerData): string {
    const { start, end } = marker.range;
    return JSON.stringify([
        marker.source,
        marker.code,
        marker.severity,
        start.line,
        start.character,
        end.line,
        end.character,
    ]);
}

function mergeApplyTo(current: ApplyToKind, value: ApplyToKind): ApplyToKind {
    // Stryker disable next-line StringLiteral: equivalent: an unknown applyTo applies to all documents too
    return current === value ? current : "allDocuments";
}

/** The merged `applyTo` of an owner's matchers and the resources to clean. */
interface IProblemOwner {
    readonly name: string;
    applyTo: ApplyToKind;
    readonly toClean: Set<string>;
}

/** The markers found for one resource of one owner, and how many of them the marker service has. */
interface IResourceMarkers {
    readonly owner: string;
    readonly resource: string;
    /** By {@link markerKey}. */
    readonly markers: Map<string, IMarkerData>;
    delivered: number;
}

/** Markers of a resource are delivered once the output moves to another resource, the rest by {@link done}. */
abstract class AbstractProblemCollector {
    /** By pattern line count. */
    private readonly matchers = new Map<number, ILineMatcher[]>();
    private activeMatcher: ILineMatcher | null = null;
    private buffer: readonly string[] = [];
    private bufferLength = 1;
    private matches = 0;
    private maxSeverity: MarkerSeverity | undefined;
    /** Settles when all lines so far are processed. */
    protected tail: Promise<void> = Promise.resolve();
    private readonly owners = new Map<string, IProblemOwner>();
    /** By `[owner, resource]`. */
    private readonly found = new Map<string, IResourceMarkers>();
    /** Where the output is now: its markers are delivered once it moves on. */
    private current: IResourceMarkers | undefined;

    protected constructor(
        problemMatchers: readonly IProblemMatcher[],
        protected readonly host: IProblemCollectorHost,
    ) {
        for (const problemMatcher of problemMatchers) {
            const matcher = createLineMatcher(problemMatcher, host.files);
            this.bufferLength = Math.max(this.bufferLength, matcher.matchLength);
            const sameLength = this.matchers.get(matcher.matchLength) ?? [];
            sameLength.push(matcher);
            this.matchers.set(matcher.matchLength, sameLength);
            const owner = this.ownerOf(problemMatcher);
            owner.applyTo = mergeApplyTo(owner.applyTo, problemMatcher.applyTo);
        }
    }

    public get numberOfMatches(): number {
        return this.matches;
    }

    public get maxMarkerSeverity(): MarkerSeverity | undefined {
        return this.maxSeverity;
    }

    /** Lines are processed in order: resolving a file name may wait for the file system. */
    public processLine(line: string): void {
        this.tail = this.tail.then(() => this.processLineInternal(line)).catch(onUnexpectedError);
    }

    /** After the last line: delivers what is left and clears resources the output didn't mention. */
    public async done(): Promise<void> {
        await this.tail;
        for (const found of this.found.values()) this.deliver(found);
        for (const owner of this.owners.values()) this.cleanMarkers(owner);
    }

    protected async processLineInternal(line: string): Promise<void> {
        const markerMatch = this.tryFindMarker(line);
        if (markerMatch === null) return;
        const owner = this.ownerOf(markerMatch.description);
        const resource = (await markerMatch.resource).toString();
        owner.toClean.delete(resource);
        if (!this.shouldApplyMatch(markerMatch.description.applyTo, resource)) return;
        const found = this.recordMarker(markerMatch.marker, owner.name, resource);
        if (this.current === found) return;
        this.deliverCurrent();
        this.current = found;
    }

    protected ownerOf({ owner: name, applyTo }: IProblemMatcher): IProblemOwner {
        let owner = this.owners.get(name);
        if (owner === undefined) {
            owner = { name, applyTo, toClean: new Set() };
            this.owners.set(name, owner);
        }
        return owner;
    }

    /** The resources the owner has markers on now are to be cleaned, unless the output mentions them again. */
    protected recordResourcesToClean(owner: IProblemOwner): void {
        // Stryker disable next-line ObjectLiteral: equivalent: clearing another owner's resource for this owner changes nothing
        for (const { resource } of this.host.markers.read({ owner: owner.name })) owner.toClean.add(resource);
    }

    protected recordAllResourcesToClean(): void {
        for (const owner of this.owners.values()) this.recordResourcesToClean(owner);
    }

    protected cleanMarkers(owner: IProblemOwner): void {
        for (const resource of owner.toClean) {
            if (this.shouldApplyMatch(owner.applyTo, resource)) this.host.markers.changeOne(owner.name, resource, []);
        }
        owner.toClean.clear();
    }

    protected deliverCurrent(): void {
        if (this.current !== undefined) this.deliver(this.current);
    }

    /** Forgets what was found, undelivered markers included. */
    protected cleanMarkerCaches(): void {
        this.matches = 0;
        this.maxSeverity = undefined;
        this.found.clear();
        this.current = undefined;
    }

    private tryFindMarker(line: string): IProblemMatch | null {
        if (this.activeMatcher !== null) {
            const result = this.activeMatcher.next(line);
            if (result !== null) {
                this.captureMatch(result);
                return result;
            }
            this.buffer = [];
            this.activeMatcher = null;
        }
        // Stryker disable next-line MethodExpression: equivalent: a longer buffer offers the matchers the same tails; the slice bounds memory
        this.buffer = [...this.buffer, line].slice(-this.bufferLength);
        const result = this.tryMatchers();
        if (result !== null) this.buffer = [];
        return result;
    }

    /** The longest pattern that fits the buffered lines first. */
    private tryMatchers(): IProblemMatch | null {
        this.activeMatcher = null;
        const length = this.buffer.length;
        // Stryker disable next-line EqualityOperator: equivalent: there are no matchers of zero lines
        for (let startIndex = 0; startIndex < length; startIndex++) {
            for (const matcher of this.matchers.get(length - startIndex) ?? []) {
                const result = matcher.handle(this.buffer, startIndex);
                if (result.match !== null) {
                    this.captureMatch(result.match);
                    // Stryker disable next-line ConditionalExpression: equivalent: a single-line matcher never continues, and dropping it resets nothing a match did not
                    if (result.continue) this.activeMatcher = matcher;
                    return result.match;
                }
            }
        }
        return null;
    }

    private captureMatch(match: IProblemMatch): void {
        this.matches++;
        this.maxSeverity = Math.max(this.maxSeverity ?? 0, match.marker.severity);
    }

    private shouldApplyMatch(applyTo: ApplyToKind, resource: string): boolean {
        if (applyTo === "openDocuments") return this.host.isOpen(resource);
        if (applyTo === "closedDocuments") return !this.host.isOpen(resource);
        return true;
    }

    /** The first of equal problems (the message aside) stays. */
    private recordMarker(marker: IMarkerData, owner: string, resource: string): IResourceMarkers {
        const id = JSON.stringify([owner, resource]);
        let found = this.found.get(id);
        if (found === undefined) {
            found = { owner, resource, markers: new Map(), delivered: 0 };
            this.found.set(id, found);
        }
        const key = markerKey(marker);
        if (!found.markers.has(key)) found.markers.set(key, marker);
        return found;
    }

    /** Only when the set grew since the last delivery. */
    private deliver(found: IResourceMarkers): void {
        if (found.markers.size === found.delivered) return;
        this.host.markers.changeOne(found.owner, found.resource, [...found.markers.values()]);
        found.delivered = found.markers.size;
    }
}

/**
 * On start remembers the resources the owners already have markers on. A resource the output mentions again
 * gets the new set; one it doesn't is cleared by {@link done}.
 */
export class StartStopProblemCollector extends AbstractProblemCollector {
    public constructor(problemMatchers: readonly IProblemMatcher[], host: IProblemCollectorHost) {
        super(problemMatchers, host);
        this.recordAllResourcesToClean();
    }
}

export interface IProblemCollectorEvent {
    readonly kind: "backgroundProcessingBegins" | "backgroundProcessingEnds";
    /** Named groups of the end pattern, if it has any. */
    readonly capturedVariables?: ReadonlyMap<string, string>;
}

interface IBackground {
    readonly matcher: IProblemMatcher;
    readonly owner: IProblemOwner;
    readonly watching: IWatchingMatcher;
    /** Between a begin line and an end line. */
    active: boolean;
}

/**
 * For a task that works in cycles and doesn't end. A cycle's begin remembers what to clean: the resource its
 * line names or all of the owner's; the end clears those the cycle's output didn't mention again.
 */
export class WatchingProblemCollector extends AbstractProblemCollector {
    private readonly backgrounds: readonly IBackground[];
    private readonly onDidStateChangeEmitter = new Emitter<IProblemCollectorEvent>();
    public readonly onDidStateChange = this.onDidStateChangeEmitter.event;

    public constructor(problemMatchers: readonly IProblemMatcher[], host: IProblemCollectorHost) {
        super(problemMatchers, host);
        this.backgrounds = problemMatchers.flatMap((matcher) =>
            matcher.watching === undefined
                ? []
                : [{ matcher, owner: this.ownerOf(matcher), watching: matcher.watching, active: false }],
        );
    }

    /** Whether any matcher has a background part. */
    public isWatching(): boolean {
        return this.backgrounds.length > 0;
    }

    /** Before the first line: `activeOnStart` matchers begin their first cycle. */
    public aboutToStart(): void {
        for (const background of this.backgrounds) {
            if (!background.watching.activeOnStart) continue;
            background.active = true;
            this.onDidStateChangeEmitter.fire({ kind: "backgroundProcessingBegins" });
            this.recordResourcesToClean(background.owner);
        }
    }

    /** Delivers the markers of the resource the output is at now, without waiting for it to move on. */
    public forceDelivery(): void {
        this.deliverCurrent();
    }

    /** The watcher is gone, and so are the markers it delivered. */
    public override async done(): Promise<void> {
        await this.tail;
        this.recordAllResourcesToClean();
        await super.done();
    }

    protected override async processLineInternal(line: string): Promise<void> {
        if ((await this.tryBegin(line)) || this.tryFinish(line)) return;
        await super.processLineInternal(line);
    }

    /** A begin line inside a cycle is an ordinary line. */
    private async tryBegin(line: string): Promise<boolean> {
        let result = false;
        for (const background of this.backgrounds) {
            const { matcher, owner, watching } = background;
            if (background.active) continue;
            const matches = watching.beginsPattern.regexp.exec(line);
            if (matches === null) continue;
            background.active = true;
            result = true;
            this.onDidStateChangeEmitter.fire({ kind: "backgroundProcessingBegins" });
            this.cleanMarkerCaches();
            const file = captureOf(matches, watching.beginsPattern.file);
            if (isSet(file)) {
                const resource = await getResource(file, matcher, this.host.files);
                owner.toClean.add(resource.toString());
            } else {
                this.recordResourcesToClean(owner);
            }
        }
        return result;
    }

    /** An end line outside a cycle is an ordinary line. */
    private tryFinish(line: string): boolean {
        let result = false;
        for (const background of this.backgrounds) {
            if (!background.active) continue;
            const matches = background.watching.endsPattern.regexp.exec(line);
            if (matches === null) continue;
            background.active = false;
            result = true;
            this.deliverCurrent();
            this.onDidStateChangeEmitter.fire({
                kind: "backgroundProcessingEnds",
                ...(matches.groups !== undefined ? { capturedVariables: new Map(Object.entries(matches.groups)) } : {}),
            });
            this.cleanMarkers(background.owner);
            this.cleanMarkerCaches();
        }
        return result;
    }
}
