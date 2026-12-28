import type { MenuEntry } from "@tuidom/elements/menu/popupMenuElement";

import { onUnexpectedError } from "../../../../base/common/errors.ts";
import { joinMenuGroups } from "../../../../platform/actions/common/menuRegistry.ts";
import type { CommandRegistry } from "../../../../platform/commands/common/commandRegistry.ts";
import { TestRunProfileBitset } from "../../../api/common/testingWireTypes.ts";
import type { ITestRunProfile, OfferedTestRunGroup, TestProfileService } from "../common/testProfileService.ts";
import type { TestService } from "../common/testService.ts";

export const RUN_SELECTED_COMMAND = "testing.runSelected";
export const DEBUG_SELECTED_COMMAND = "testing.debugSelected";

/** The title's buttons with a dropdown of their group's profiles. */
const GROUP_COMMANDS: Readonly<Record<OfferedTestRunGroup, string>> = {
    [TestRunProfileBitset.Run]: RUN_SELECTED_COMMAND,
    [TestRunProfileBitset.Debug]: DEBUG_SELECTED_COMMAND,
};

export interface ITestProfilesDropdownServices {
    readonly tests: Pick<TestService, "testControllers">;
    readonly profiles: TestProfileService;
    readonly commands: CommandRegistry;
    readonly runWith: (profile: ITestRunProfile) => Promise<void>;
}

/**
 * Upstream `getTestConfigGroupActions` and `getRunGroupDropdown`: the profiles of the button's group under their
 * controllers' names, then Select Default Profile and Configure Test Profiles. None with fewer than two profiles: a
 * plain button. Not here: `testing/profiles/context` items (we have no such menu).
 */
export function testProfilesDropdown(
    commandId: string,
    services: ITestProfilesDropdownServices,
): (() => MenuEntry[]) | undefined {
    const group = services.profiles.getGroupsWithChoice().find((candidate) => GROUP_COMMANDS[candidate] === commandId);
    return group === undefined ? undefined : () => profilesMenu(group, services);
}

function profilesMenu(
    group: OfferedTestRunGroup,
    { tests, profiles, commands, runWith }: ITestProfilesDropdownServices,
): MenuEntry[] {
    const controllers = tests.testControllers
        .map(({ id, label }) => ({
            label,
            offered: profiles.getControllerProfiles(id).filter((profile) => profile.group === group),
        }))
        .filter(({ offered }) => offered.length > 0);
    const defaults = profiles.getGroupDefaultProfiles(group);
    const command = (label: string, id: string): MenuEntry => ({
        label,
        onSelect: () => {
            void Promise.resolve(commands.execute(id, group)).catch(onUnexpectedError);
        },
    });
    const profileEntries = controllers.flatMap(({ label, offered }): MenuEntry[] => [
        { label, disabled: true },
        ...offered.map((profile) => ({
            label: defaults.includes(profile) ? `${profile.label} (Default)` : profile.label,
            onSelect: () => {
                void runWith(profile).catch(onUnexpectedError);
            },
        })),
    ]);
    const post = [command("Select Default Profile", "testing.selectDefaultTestProfiles")];
    if (controllers.some(({ offered }) => offered.some((profile) => profile.hasConfigurationHandler))) {
        post.push(command("Configure Test Profiles", "testing.configureProfile"));
    }
    return joinMenuGroups([{ entries: profileEntries }, { entries: post }]);
}
