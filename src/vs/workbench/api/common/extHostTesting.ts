import type * as vscode from "vscode";

import type { ICancellationToken } from "../../../base/common/cancellation.ts";
import { Uri } from "../../../base/common/uri.ts";

import type { SubprocessRpc } from "./extHostProtocol.ts";
import { TestItemImpl, TestItemRootImpl } from "./extHostTestItem.ts";
import { ExtHostTestItemCollection } from "./extHostTestItemCollection.ts";
import { testIdOfItem, TestRunCoordinator, type TestRunTracker } from "./extHostTestRun.ts";
import { toVscodeRange } from "./extHostTypeConverters.ts";
import { TestMessage, TestRunProfileKind, TestRunRequest } from "./testingTypes.ts";
import {
    type IWireCancelTestRun,
    type IWireRunControllerTests,
    type IWireRunControllerTestsResult,
    type IWireStartControllerTests,
    type IWireTestItemArg,
    type IWireTestMessage,
    type IWireTestMessageArg,
    type IWireTestRunProfile,
    type IWireTestRunProfileId,
    type IWireTestRunProfileUpdate,
    namespaceTestTag,
    TEST_ID_DELIMITER,
    TestId,
    TestRunProfileBitset,
    type TestRunProfileGroup,
} from "./testingWireTypes.ts";
import { callWithVscodeToken, toVscodeCancellationToken } from "./vscodeCancellation.ts";
import { EventEmitter, Location, MarkdownString } from "./vscodeTypes.ts";

// Upstream `ExtHostTesting` (`api/common/extHostTesting.ts`): the controllers live here, the host mirrors their
// trees (`testing.publishDiff`) and profiles, and asks back to expand (`testing.expandTest`), to refresh
// (`testing.refreshTests`), to run (`testing.runControllerTests`, the profile's `runHandler`) and to configure a profile
// (`testing.configureRunProfile`, its `configureHandler`); a run's reports go through `TestRunCoordinator`.

const OUTPUT_CHANNEL = "extensions";
const OUTPUT_LABEL = "Extensions";

const PROFILE_GROUPS: Readonly<Record<vscode.TestRunProfileKind, TestRunProfileGroup>> = {
    [TestRunProfileKind.Run]: TestRunProfileBitset.Run,
    [TestRunProfileKind.Debug]: TestRunProfileBitset.Debug,
    [TestRunProfileKind.Coverage]: TestRunProfileBitset.Coverage,
};

interface IControllerInfo {
    readonly controller: vscode.TestController;
    readonly collection: ExtHostTestItemCollection;
    readonly profiles: ReadonlyMap<number, TestRunProfileImpl>;
}

/** Upstream's `hash(label)`: the same profile tends to keep its id across reloads. */
function labelHash(label: string): number {
    let hash = 0;
    for (let i = 0; i < label.length; i++) hash = (Math.imul(hash, 31) + label.charCodeAt(i)) | 0;
    return hash;
}

/** Upstream `TestRunProfileImpl`; `isDefault` is the host's: the extension's own change holds until its next sync. */
class TestRunProfileImpl implements vscode.TestRunProfile {
    private readonly onDidChangeDefaultEmitter = new EventEmitter<boolean>();
    public readonly onDidChangeDefault = this.onDidChangeDefaultEmitter.event;
    private disposed = false;
    private configureHandlerValue: (() => void) | undefined;

    public constructor(
        private readonly publish: (update: IWireTestRunProfileUpdate["update"]) => void,
        private readonly remove: () => void,
        private readonly controllerId: string,
        public readonly profileId: number,
        public readonly kind: vscode.TestRunProfileKind,
        private labelValue: string,
        public runHandler: (request: vscode.TestRunRequest, token: vscode.CancellationToken) => Thenable<void> | void,
        private isDefaultValue: boolean,
        private tagValue: vscode.TestTag | undefined,
        private supportsContinuousRunValue: boolean,
    ) {}

    public get configureHandler(): (() => void) | undefined {
        return this.configureHandlerValue;
    }

    public set configureHandler(handler: (() => void) | undefined) {
        if (handler === this.configureHandlerValue) return;
        this.configureHandlerValue = handler;
        this.update({ hasConfigurationHandler: handler !== undefined });
    }

    public get label(): string {
        return this.labelValue;
    }

    public set label(label: string) {
        if (label === this.labelValue) return;
        this.labelValue = label;
        this.update({ label });
    }

    public get isDefault(): boolean {
        return this.isDefaultValue;
    }

    public set isDefault(isDefault: boolean) {
        if (isDefault === this.isDefaultValue) return;
        this.isDefaultValue = isDefault;
        this.update({ isDefault });
    }

    /** The host's value; whether it is news. The event is apart: its listener sees every profile synced. */
    public syncDefault(isDefault: boolean): boolean {
        const changed = isDefault !== this.isDefaultValue;
        this.isDefaultValue = isDefault;
        return changed;
    }

    public fireDidChangeDefault(): void {
        this.onDidChangeDefaultEmitter.fire(this.isDefaultValue);
    }

    public get tag(): vscode.TestTag | undefined {
        return this.tagValue;
    }

    public set tag(tag: vscode.TestTag | undefined) {
        if (tag?.id === this.tagValue?.id) return;
        this.tagValue = tag;
        this.update({ tag: tag === undefined ? null : namespaceTestTag(this.controllerId, tag.id) });
    }

    public get supportsContinuousRun(): boolean {
        return this.supportsContinuousRunValue;
    }

    public set supportsContinuousRun(supports: boolean) {
        if (supports === this.supportsContinuousRunValue) return;
        this.supportsContinuousRunValue = supports;
        this.update({ supportsContinuousRun: supports });
    }

    public dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.remove();
    }

    private update(update: IWireTestRunProfileUpdate["update"]): void {
        if (!this.disposed) this.publish(update);
    }
}

export interface IExtHostTesting {
    readonly tests: typeof vscode.tests;
    /**
     * Upstream's argument processor for `MarshalledId.TestItemContext`: a Test Explorer row ({@link IWireTestItemArg})
     * becomes the extension's own `TestItem`, `undefined` once the test is gone; and for
     * `MarshalledId.TestMessageMenuArgs`: a message ({@link IWireTestMessageArg}) becomes `{ test, message }`.
     */
    processArgument(arg: unknown): unknown;
}

export function createExtHostTesting(rpc: SubprocessRpc): IExtHostTesting {
    const controllers = new Map<string, IControllerInfo>();
    const runTracker = new TestRunCoordinator(rpc);
    const logError = (message: string): void => {
        rpc.notify("output.append", { channel: OUTPUT_CHANNEL, label: OUTPUT_LABEL, level: "error", value: message });
    };

    /** Upstream `runControllerTestRequest`. */
    async function runControllerTestRequest(
        req: IWireStartControllerTests,
        token: ICancellationToken,
    ): Promise<IWireRunControllerTestsResult> {
        const lookup = controllers.get(req.controllerId);
        if (lookup === undefined) return {};
        const profile = lookup.profiles.get(req.profileId);
        if (profile === undefined) return {};
        const { collection, controller } = lookup;
        const include = req.testIds.flatMap((testId) => collection.tree.get(testId) ?? []);
        if (include.length === 0) return {};
        // Only the exclusions under an included test matter.
        const exclude = req.excludeExtIds
            .flatMap((testId) => collection.tree.get(testId) ?? [])
            .filter((test) => include.some((inc) => test.fullId.startsWith(inc.fullId + TEST_ID_DELIMITER)));
        const request = new TestRunRequest(
            include.some((test) => test.actual instanceof TestItemRootImpl) ? undefined : include.map((t) => t.actual),
            exclude.map((test) => test.actual),
            profile,
            false,
        );
        const tracker: TestRunTracker = runTracker.prepareForMainThreadTestRun(
            request,
            req.runId,
            { controllerId: req.controllerId, root: collection.root, defaultTaskName: controller.label },
            token,
        );
        // The handler's token lives as long as the request: its runs go on after it has returned.
        const handlerToken = toVscodeCancellationToken(token);
        try {
            await profile.runHandler(request, handlerToken.token);
            return {};
        } catch (error) {
            return { error: String(error) };
        } finally {
            if (tracker.hasRunningTasks && !token.isCancellationRequested) {
                await new Promise<void>((resolve) => {
                    tracker.onEnd(() => {
                        resolve();
                    });
                });
            }
            runTracker.disposeTestRun(tracker);
            // Stryker disable next-line CallExpression: hygiene — the request's token is gone with the reply, its link only leaks a listener
            handlerToken.dispose();
        }
    }

    rpc.handleRequest("testing.runControllerTests", (params, token) => {
        const { requests } = params;
        return Promise.all(requests.map((req) => runControllerTestRequest(req, token)));
    });
    rpc.handleNotification("testing.cancelExtensionTestRun", (params) => {
        const { runId, taskId } = params;
        if (runId === undefined) runTracker.cancelAllRuns();
        else runTracker.cancelRunById(runId, taskId);
    });

    /** Upstream `$configureRunProfile`; a profile or a handler gone meanwhile is nothing. */
    async function configureRunProfile({ controllerId, profileId }: IWireTestRunProfileId): Promise<void> {
        try {
            const profile = controllers.get(controllerId)?.profiles.get(profileId);
            // Typed `() => void`, yet extensions pass async functions: their rejection is awaited too.
            await (profile?.configureHandler as (() => unknown) | undefined)?.();
        } catch (error) {
            logError(`Unhandled error in configureHandler of test controller "${controllerId}": ${String(error)}`);
        }
    }
    rpc.handleNotification("testing.configureRunProfile", (params) => {
        void configureRunProfile(params);
    });

    rpc.handleNotification("testing.setDefaultRunProfiles", ({ controllerId, profileIds }) => {
        const profiles = [...(controllers.get(controllerId)?.profiles.values() ?? [])];
        const changed = profiles.filter((profile) => profile.syncDefault(profileIds.includes(profile.profileId)));
        for (const profile of changed) profile.fireDidChangeDefault();
    });

    rpc.handleRequest("testing.expandTest", async (params) => {
        const { testId, levels } = params as { testId: string; levels: number };
        const collection = controllers.get(TestId.root(testId))?.collection;
        if (collection === undefined) return null;
        await collection.expand(testId, levels < 0 ? Infinity : levels);
        collection.flushDiff();
        return null;
    });
    rpc.handleRequest("testing.refreshTests", async (params, token) => {
        const { controllerId } = params as { controllerId: string };
        const handler = controllers.get(controllerId)?.controller.refreshHandler;
        if (handler === undefined) return null;
        await callWithVscodeToken(token, (t) => handler(t));
        return null;
    });

    function createTestController(controllerId: string, label: string): vscode.TestController {
        if (controllers.has(controllerId)) {
            throw new Error(`Attempt to insert a duplicate controller with ID "${controllerId}"`);
        }
        let refresh: ((token: vscode.CancellationToken) => Thenable<void> | void) | undefined;
        const profiles = new Map<number, TestRunProfileImpl>();
        // Registered before the collection's first diff, which carries the root.
        rpc.notify("testing.registerController", { controllerId, label, canRefresh: false });
        const collection = new ExtHostTestItemCollection({
            root: new TestItemRootImpl(controllerId, label),
            publishDiff: (diff) => {
                rpc.notify("testing.publishDiff", { controllerId, diff });
            },
            logError,
        });

        const controller: vscode.TestController = {
            get id() {
                return controllerId;
            },
            get label() {
                return collection.root.label;
            },
            set label(value: string) {
                collection.root.label = value;
                rpc.notify("testing.updateController", { controllerId, label: value });
            },
            items: collection.root.children,
            get refreshHandler() {
                return refresh;
            },
            set refreshHandler(value) {
                refresh = value;
                rpc.notify("testing.updateController", { controllerId, canRefresh: value !== undefined });
            },
            get resolveHandler() {
                return collection.resolveHandler as
                    | ((item: vscode.TestItem | undefined) => Thenable<void> | void)
                    | undefined;
            },
            set resolveHandler(handler) {
                collection.resolveHandler = handler as
                    | ((item: TestItemImpl | undefined) => Thenable<void> | void)
                    | undefined;
            },
            createRunProfile: (
                profileLabel,
                kind,
                runHandler,
                isDefault = false,
                tag,
                supportsContinuousRun = false,
            ) => {
                let profileId = labelHash(profileLabel);
                while (profiles.has(profileId)) profileId++;
                let unpublished: IWireTestRunProfile | undefined = {
                    controllerId,
                    profileId,
                    label: profileLabel,
                    group: PROFILE_GROUPS[kind],
                    isDefault,
                    tag: tag === undefined ? null : namespaceTestTag(controllerId, tag.id),
                    hasConfigurationHandler: false,
                    supportsContinuousRun,
                };
                // As upstream: what the extension sets right after the creation is the profile's initial state, an
                // `isDefault` among it doesn't overwrite the user's choice.
                queueMicrotask(() => {
                    if (unpublished !== undefined && controllers.get(controllerId)?.profiles === profiles) {
                        rpc.notify("testing.publishProfile", unpublished);
                    }
                    unpublished = undefined;
                });
                const profile = new TestRunProfileImpl(
                    (update) => {
                        if (unpublished !== undefined) unpublished = { ...unpublished, ...update };
                        else rpc.notify("testing.updateProfile", { controllerId, profileId, update });
                    },
                    () => {
                        profiles.delete(profileId);
                        if (unpublished !== undefined) unpublished = undefined;
                        else rpc.notify("testing.removeProfile", { controllerId, profileId });
                    },
                    controllerId,
                    profileId,
                    kind,
                    profileLabel,
                    runHandler,
                    isDefault,
                    tag,
                    supportsContinuousRun,
                );
                profiles.set(profileId, profile);
                return profile;
            },
            createTestItem: (id, itemLabel, uri) => new TestItemImpl(controllerId, id, itemLabel, uri),
            createTestRun: (request, name, persist = true) => {
                const { profile } = request;
                if (profile !== undefined && !(profile instanceof TestRunProfileImpl)) {
                    throw new Error(
                        "TestRunRequest.profile is not an instance created from TestController.createRunProfile",
                    );
                }
                return runTracker.createTestRun(
                    { controllerId, root: collection.root, defaultTaskName: collection.root.label },
                    request,
                    profile?.profileId ?? null,
                    name,
                    persist,
                );
            },
            invalidateTestResults: (items) => {
                rpc.notify("testing.markTestRetired", {
                    testIds: [items ?? collection.root].flat().map((item) => testIdOfItem(item, controllerId)),
                });
            },
            dispose: () => {
                if (controllers.get(controllerId)?.controller !== controller) return;
                controllers.delete(controllerId);
                collection.dispose();
                rpc.notify("testing.unregisterController", { controllerId });
            },
        };
        controllers.set(controllerId, { controller, collection, profiles });
        return controller;
    }

    return {
        tests: { createTestController },
        processArgument: (arg) => {
            const testItem = (testId: string) =>
                controllers.get(TestId.root(testId))?.collection.tree.get(testId)?.actual;
            if (isTestItemArg(arg)) return testItem(arg.$testId);
            if (isTestMessageArg(arg))
                return { test: testItem(arg.$testMessageTestId), message: messageTo(arg.message) };
            return arg;
        },
    };
}

function isTestItemArg(arg: unknown): arg is IWireTestItemArg {
    return typeof (arg as Partial<Record<keyof IWireTestItemArg, unknown>> | null | undefined)?.$testId === "string";
}

function isTestMessageArg(arg: unknown): arg is IWireTestMessageArg {
    return (
        typeof (arg as Partial<Record<keyof IWireTestMessageArg, unknown>> | null | undefined)?.$testMessageTestId ===
        "string"
    );
}

/** Upstream `Convert.TestMessage.to`: the stack trace stays behind, as upstream's. */
function messageTo(wire: IWireTestMessage): vscode.TestMessage {
    const message = new TestMessage(wire.markdown === true ? new MarkdownString(wire.message) : wire.message);
    message.expectedOutput = wire.expected;
    message.actualOutput = wire.actual;
    message.contextValue = wire.contextValue;
    message.location =
        wire.location === undefined
            ? undefined
            : new Location(Uri.parse(wire.location.uri), toVscodeRange(wire.location.range));
    return message;
}
