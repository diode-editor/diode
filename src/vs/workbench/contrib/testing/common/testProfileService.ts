import { Emitter, type Event } from "../../../../base/common/event.ts";
import { Disposable } from "../../../../base/common/lifecycle.ts";
import {
    type ContextKeyService,
    ContextKeyServiceDIToken,
} from "../../../../platform/contextkey/common/contextKeyService.ts";
import { token } from "../../../../platform/instantiation/common/diContainer.ts";
import {
    type IStateDescriptor,
    type IStateService,
    StateServiceDIToken,
} from "../../../../platform/state/common/iStateService.ts";
import {
    type IWireTestRunProfile,
    type IWireTestRunProfileId,
    type IWireTestRunProfileUpdate,
    TestId,
    TestRunProfileBitset,
    type TestRunProfileGroup,
} from "../../../api/common/testingWireTypes.ts";

import type { ITestNode } from "./testService.ts";

export type ITestRunProfile = IWireTestRunProfile;

// Stryker disable next-line StringLiteral: token() returns a unique Token matched by reference; the string is a label
export const TestProfileServiceDIToken = token<TestProfileService>("TestProfileService");

/** Controller id → profile id → `isDefault`. */
type PreferredProfiles = Readonly<Partial<Record<string, Readonly<Partial<Record<string, boolean>>>>>>;

/** Upstream key and format; only what differs from the extension's own value. */
const PREFERRED_PROFILES_STATE: IStateDescriptor<PreferredProfiles> = {
    key: "testingPreferredProfiles2",
    scope: "workspace",
    default: {},
};

/** Upstream `IExtendedTestRunProfile`. */
interface IExtendedTestRunProfile extends ITestRunProfile {
    /** The extension's own `isDefault`, as published. */
    readonly wasInitiallyDefault: boolean;
}

/** What the capabilities need of a test: its controller and its item. */
export type ITestCapabilitySubject = Pick<ITestNode, "controllerId" | "item">;

/** Upstream `canUseProfileWithTest`: the profile is of the test's controller, its tag is on the test (a root takes any). */
export function canRunTest(profile: ITestRunProfile, test: ITestCapabilitySubject): boolean {
    return (
        profile.controllerId === test.controllerId &&
        (TestId.parentId(test.item.extId) === undefined || profile.tag === null || test.item.tags.includes(profile.tag))
    );
}

/** Upstream `sorter`: defaults first, then by label. */
function compareProfiles(a: ITestRunProfile, b: ITestRunProfile): number {
    if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
    return a.label.localeCompare(b.label);
}

/** Upstream `capabilityToContextKey` of the groups offered: Coverage is a later wave. */
export const CAPABILITY_CONTEXT_KEY = {
    [TestRunProfileBitset.Run]: "testing.hasRunnableTests",
    [TestRunProfileBitset.Debug]: "testing.hasDebuggableTests",
} as const;

/** The groups the UI offers. */
export type OfferedTestRunGroup = keyof typeof CAPABILITY_CONTEXT_KEY;

const OFFERED_GROUPS = [TestRunProfileBitset.Run, TestRunProfileBitset.Debug] as const;

export function isOfferedGroup(group: unknown): group is OfferedTestRunGroup {
    return OFFERED_GROUPS.some((offered) => offered === group);
}

/** Upstream `TestRunProfileBitset.HasNonDefaultProfile`: a capability next to the groups' bits, not a group. */
export const HAS_NON_DEFAULT_PROFILE = 16;

/** Upstream `capabilityContextKeys`: a test's menus see what it can do. */
export function capabilityContextKeys(capabilities: number): Record<string, boolean> {
    return {
        ...Object.fromEntries(
            OFFERED_GROUPS.map((group) => [CAPABILITY_CONTEXT_KEY[group], (capabilities & group) !== 0]),
        ),
        "testing.hasNonDefaultProfile": (capabilities & HAS_NON_DEFAULT_PROFILE) !== 0,
    };
}

/** The groups of one controller's profiles; a second profile of an offered group is one to choose. */
function capabilitiesOf(profiles: readonly ITestRunProfile[]): number {
    let capabilities = 0;
    for (const { group } of profiles) {
        const chooses = isOfferedGroup(group) && (capabilities & group) !== 0;
        capabilities |= chooses ? HAS_NON_DEFAULT_PROFILE : group;
    }
    return capabilities;
}

/**
 * Upstream `TestProfileService`: the run profiles of every controller, `testing.hasRunnableTests`,
 * `testing.hasDebuggableTests`, `testing.hasNonDefaultProfile` and `testing.hasConfigurableProfile`, and the user's
 * choice of the defaults, kept in the workspace's state. Deviations:
 * Coverage profiles are kept but not run from anywhere, `testing.hasCoverableTests` stays `false` (coverage is a later
 * wave); the global `testing.hasNonDefaultProfile` counts each controller's profiles apart, while upstream's is on for
 * two controllers with a Run profile each; `testing.hasConfigurableProfile` follows `hasConfigurationHandler`, while
 * upstream's `refreshContextKeys` never sets its bit, so the key stays off; a choice in one group keeps the stored ones
 * of other groups and of controllers not registered now, and same-named profiles of two controllers are chosen apart,
 * while upstream's `setGroupDefaultProfiles` drops the former and goes by the profile id alone.
 */
export class TestProfileService extends Disposable {
    public static dependencies = [ContextKeyServiceDIToken, StateServiceDIToken] as const;

    private readonly profiles = new Map<string, IExtendedTestRunProfile[]>();
    private readonly onDidChangeEmitter = this.register(new Emitter<void>());
    public readonly onDidChange: Event<void> = this.onDidChangeEmitter.event;

    public constructor(
        private readonly contextKeys: ContextKeyService,
        private readonly state: Pick<IStateService, "get" | "store" | "onDidOpenWorkspace">,
    ) {
        super();
        contextKeys.set("testing.hasCoverableTests", false);
        this.refreshContextKeys();
        this.register(
            state.onDidOpenWorkspace(() => {
                this.replaceProfiles((profile) => this.withChosenDefault(profile));
                this.changed();
            }),
        );
    }

    public addProfile(profile: ITestRunProfile): void {
        const list = this.profiles.get(profile.controllerId) ?? [];
        list.push(this.withChosenDefault({ ...profile, wasInitiallyDefault: profile.isDefault }));
        list.sort(compareProfiles);
        this.profiles.set(profile.controllerId, list);
        this.changed();
    }

    public updateProfile({ controllerId, profileId, update }: IWireTestRunProfileUpdate): void {
        // Stryker disable next-line ArrayDeclaration: equivalent — a controller without profiles has none with the id either way
        const list = this.profiles.get(controllerId) ?? [];
        const index = list.findIndex((profile) => profile.profileId === profileId);
        if (index === -1) return;
        list[index] = { ...list[index], ...update };
        list.sort(compareProfiles);
        // As upstream: stored as if the user chose it, which they might have in the extension's own UI.
        if (update.isDefault !== undefined) this.storeDefaults();
        this.changed();
    }

    /** Without `profileId` — all of the controller's profiles. */
    public removeProfile(controllerId: string, profileId?: number): void {
        const list = this.profiles.get(controllerId) ?? [];
        const next = profileId === undefined ? [] : list.filter((profile) => profile.profileId !== profileId);
        if (next.length === list.length) return;
        this.profiles.set(controllerId, next);
        this.changed();
    }

    public getControllerProfiles(controllerId: string): readonly ITestRunProfile[] {
        return this.profiles.get(controllerId) ?? [];
    }

    /** Upstream `getGroupDefaultProfiles`, of every controller; without a default the group's first profile is one. */
    public getGroupDefaultProfiles(group: TestRunProfileGroup): readonly ITestRunProfile[] {
        const profiles = [...this.profiles.values()].flat().filter((profile) => profile.group === group);
        const defaults = profiles.filter((profile) => profile.isDefault);
        return defaults.length > 0 ? defaults : profiles.slice(0, 1);
    }

    /**
     * Upstream `setGroupDefaultProfiles`: the user's choice for the group. A profile of another group follows the
     * same-named one of its controller.
     */
    public setGroupDefaultProfiles(group: TestRunProfileGroup, chosen: readonly IWireTestRunProfileId[]): void {
        this.replaceProfiles((profile, siblings) => {
            const source =
                profile.group === group
                    ? profile
                    : siblings.find((other) => other.group === group && other.label === profile.label);
            if (source === undefined) return profile;
            const isDefault = chosen.some(
                ({ controllerId, profileId }) => controllerId === source.controllerId && profileId === source.profileId,
            );
            return { ...profile, isDefault };
        });
        this.storeDefaults();
        this.changed();
    }

    /** The offered groups with several profiles over all controllers: the defaults are there to choose. */
    public getGroupsWithChoice(): readonly OfferedTestRunGroup[] {
        const profiles = [...this.profiles.values()].flat();
        return OFFERED_GROUPS.filter((group) => profiles.filter((profile) => profile.group === group).length > 1);
    }

    /** The controller's profiles that can run the test, the defaults first. */
    public getProfilesForTest(test: ITestCapabilitySubject): readonly ITestRunProfile[] {
        return this.getControllerProfiles(test.controllerId).filter((profile) => canRunTest(profile, test));
    }

    /** Upstream `getDefaultProfileForTest`: the controller's first profile of the group that can run the test. */
    public getDefaultProfileForTest(group: TestRunProfileGroup, test: ITestNode): ITestRunProfile | undefined {
        return this.getProfilesForTest(test).find((profile) => profile.group === group);
    }

    /**
     * Upstream `capabilitiesForTest`: the groups of the test's controller's profiles whose tag it has, and whether
     * some group has several. Unlike `canRunTest`, a root takes no tagged profile: its own tags are what count, as
     * upstream.
     */
    public capabilitiesForTest(test: ITestCapabilitySubject): number {
        return capabilitiesOf(
            this.getControllerProfiles(test.controllerId).filter(
                (profile) => profile.tag === null || test.item.tags.includes(profile.tag),
            ),
        );
    }

    private withChosenDefault(profile: IExtendedTestRunProfile): IExtendedTestRunProfile {
        const chosen = this.state.get(PREFERRED_PROFILES_STATE)[profile.controllerId]?.[profile.profileId];
        return { ...profile, isDefault: chosen ?? profile.wasInitiallyDefault };
    }

    private replaceProfiles(
        replace: (
            profile: IExtendedTestRunProfile,
            siblings: readonly IExtendedTestRunProfile[],
        ) => IExtendedTestRunProfile,
    ): void {
        for (const [controllerId, list] of this.profiles) {
            const next = list.map((profile) => replace(profile, list));
            this.profiles.set(controllerId, next.sort(compareProfiles));
        }
    }

    private storeDefaults(): void {
        const stored = { ...this.state.get(PREFERRED_PROFILES_STATE) };
        for (const [controllerId, list] of this.profiles) {
            const own = new Map(Object.entries(stored[controllerId] ?? {}));
            for (const { profileId, isDefault, wasInitiallyDefault } of list) {
                if (isDefault === wasInitiallyDefault) own.delete(String(profileId));
                else own.set(String(profileId), isDefault);
            }
            stored[controllerId] = Object.fromEntries(own);
        }
        this.state.store(PREFERRED_PROFILES_STATE, stored);
    }

    private changed(): void {
        this.refreshContextKeys();
        this.onDidChangeEmitter.fire();
    }

    private refreshContextKeys(): void {
        const controllers = [...this.profiles.values()];
        const capabilities = controllers.reduce((bits, profiles) => bits | capabilitiesOf(profiles), 0);
        for (const [key, value] of Object.entries(capabilityContextKeys(capabilities))) {
            this.contextKeys.setRaw(key, value);
        }
        this.contextKeys.set("testing.canSelectDefaultProfile", this.getGroupsWithChoice().length > 0);
        this.contextKeys.set(
            "testing.hasConfigurableProfile",
            controllers.flat().some((profile) => profile.hasConfigurationHandler),
        );
    }
}
