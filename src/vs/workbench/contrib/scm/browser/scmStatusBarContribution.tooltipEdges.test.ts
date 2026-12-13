import { describe, expect, it } from "vitest";

import { createSwitchableIcons } from "../../../../../TestUtils/switchableIcons.ts";
import { CommandRegistry } from "../../../../platform/commands/common/commandRegistry.ts";
import { ContextKeyService } from "../../../../platform/contextkey/common/contextKeyService.ts";
import { NULL_STATE_SERVICE } from "../../../../platform/state/common/nullStateService.ts";
import type { IProductIconService } from "../../../../platform/theme/common/productIconService.ts";
import { StatusBarService } from "../../../services/statusbar/common/statusBarService.ts";

import { PUBLISH_REPO_STATE_COMMAND, ScmRepoStateService } from "./repoStateService.ts";
import { ScmStatusBarContribution } from "./scmStatusBarContribution.ts";

const STATE = {
    branch: "main",
    detached: false,
    upstream: "origin/main",
    ahead: 1,
    behind: 2,
    remotes: ["origin"],
    state: "idle",
};

function setup(icons?: IProductIconService) {
    const commands = new CommandRegistry();
    const statusBar = new StatusBarService(NULL_STATE_SERVICE);
    const repoState = new ScmRepoStateService(commands, new ContextKeyService());
    new ScmStatusBarContribution(statusBar, repoState, commands, icons);
    return {
        publish: (s: unknown) => commands.execute(PUBLISH_REPO_STATE_COMMAND, s),
        tip: (id: string) => statusBar.entries().find((e) => e.id === id)?.tooltip,
    };
}

describe("ScmStatusBarContribution tooltip edges", () => {
    it("sync entry re-created after remotes vanish keeps the right tooltip", () => {
        const h = setup();
        h.publish({ ...STATE, remotes: [], upstream: null });
        expect(h.tip("status.scm.sync")).toBeUndefined();
        h.publish({ ...STATE, upstream: null, ahead: 0, behind: 0 });
        expect(h.tip("status.scm.sync")).toBe("Publish Branch");
        h.publish({ ...STATE, remotes: [], upstream: null });
        h.publish(STATE);
        expect(h.tip("status.scm.sync")).toBe("Pull 2 and push 1 commits between origin/main");
    });

    it("first publish without upstream: Publish Branch", () => {
        const h = setup();
        h.publish({ ...STATE, upstream: null, ahead: 0, behind: 0 });
        expect(h.tip("status.scm.sync")).toBe("Publish Branch");
        expect(h.tip("status.scm.branch")).toBe("main, Checkout Branch/Tag...");
    });

    it("no glyph in tooltip with either icon mode; unicode branch; cherry-picking detached", async () => {
        const { icons, set } = createSwitchableIcons(false);
        const h = setup(icons);
        h.publish({ ...STATE, branch: "фича/ü" });
        expect(h.tip("status.scm.branch")).toBe("фича/ü, Checkout Branch/Tag...");
        await set(true);
        expect(h.tip("status.scm.branch")).toBe("фича/ü, Checkout Branch/Tag...");
        h.publish({ ...STATE, branch: null, detached: true, state: "cherry-picking" });
        expect(h.tip("status.scm.branch")).toBe("detached (cherry-picking), Checkout Branch/Tag...");
    });

    it("upstream with slashes in branch name is kept verbatim", () => {
        const h = setup();
        h.publish({ ...STATE, ahead: 0, upstream: "fork/feat/x" });
        expect(h.tip("status.scm.sync")).toBe("Pull 2 commits from fork/feat/x");
    });
});
