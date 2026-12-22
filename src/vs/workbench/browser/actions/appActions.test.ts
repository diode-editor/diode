import { describe, expect, it, vi } from "vitest";

import { registerAction } from "../../../platform/actions/common/commandAction.ts";
import { CommandRegistry } from "../../../platform/commands/common/commandRegistry.ts";
import { Container } from "../../../platform/instantiation/common/diContainer.ts";
import { KeybindingRegistry } from "../../../platform/keybinding/common/keybindingRegistry.ts";
import { DialogService } from "../../services/dialogs/browser/dialogService.ts";
import { LifecycleService, LifecycleServiceDIToken } from "../../services/lifecycle/browser/lifecycleService.ts";
import { HostProcessDIToken } from "../../services/lifecycle/common/hostProcess.ts";

import { quitAction, reloadWindow, reloadWindowAction } from "./appActions.ts";

function setup() {
    const accessor = new Container();
    const lifecycle = new LifecycleService(new DialogService());
    const host = { exit: vi.fn(), restart: vi.fn() };
    const reasons: string[] = [];
    lifecycle.onWillShutdown((event) => reasons.push(event.reason));
    accessor.bind(LifecycleServiceDIToken, () => lifecycle);
    accessor.bind(HostProcessDIToken, () => host);
    const commands = new CommandRegistry();
    const keybindings = new KeybindingRegistry();
    registerAction(commands, keybindings, accessor, quitAction);
    registerAction(commands, keybindings, accessor, reloadWindowAction);
    return { accessor, commands, host, reasons };
}

describe("AppActions — quit and window reload", () => {
    it("quit shuts down with reason quit and exits the process", async () => {
        const { commands, host, reasons } = setup();

        await commands.execute(quitAction.id);

        expect(reasons).toEqual(["quit"]);
        expect(host.exit).toHaveBeenCalledOnce();
        expect(host.restart).not.toHaveBeenCalled();
    });

    it("reload shuts down with reason reload and replaces the process with a new one", async () => {
        const { commands, host, reasons } = setup();

        await commands.execute(reloadWindowAction.id);

        expect(reasons).toEqual(["reload"]);
        expect(host.restart).toHaveBeenCalledOnce();
        expect(host.exit).not.toHaveBeenCalled();
    });

    it("a reload with another profile keeps the workspace, one with a workspace is a load", async () => {
        const { accessor, host, reasons } = setup();
        await reloadWindow(accessor, { profile: "Work" });
        expect(reasons).toEqual(["reload"]);
        expect(host.restart).toHaveBeenCalledWith({ profile: "Work" });

        const other = setup();
        await reloadWindow(other.accessor, { workspace: "/w" });
        expect(other.reasons).toEqual(["load"]);
        expect(other.host.restart).toHaveBeenCalledWith({ workspace: "/w" });
    });
});
