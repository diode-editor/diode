import { describe, expect, it } from "vitest";

import { FakeTerminalSurface } from "../../../../../TestUtils/FakeTerminalSurface.ts";
import { createTestConfigurationService } from "../../../../../TestUtils/testConfigurationService.ts";
import { makeViewsHarness } from "../../../browser/parts/views/viewsService.testUtils.ts";

import { type ITerminalCreateOptions, TerminalService } from "./terminalService.ts";

function setup(options: ITerminalCreateOptions) {
    const session = new FakeTerminalSurface(options.shellPath ?? "/bin/bash");
    const service = new TerminalService(makeViewsHarness().service, createTestConfigurationService({}), () => session);
    const instance = service.createInstance(options);
    const titles: string[] = [];
    service.onDidChangeInstanceTitle((i) => titles.push(i.title));
    return { service, session, instance, titles };
}

describe("TerminalService — the title follows the foreground process", () => {
    it.each([[{}], [{ name: "" }]])(
        "a terminal without a name (%o): trimmed title, reported on change only",
        (options) => {
            const h = setup(options);
            expect(h.instance.title).toBe("bash");
            for (const title of ["/bin/bash", "/usr/bin/vim", "vim notes.txt", "/bin/bash"]) {
                h.session.emitProcessTitle(title);
            }
            expect(h.titles).toStrictEqual(["vim", "bash"]);
            h.service.dispose();
        },
    );

    it("a given name, a rename and a task's title stay", () => {
        const named = setup({ name: "Build" });
        const task = setup({ isFeatureTerminal: true });
        const renamed = setup({});
        // Renamed to what it already shows: static from now on, though nothing changed on screen.
        renamed.service.renameInstance(renamed.instance.id, "bash");
        for (const h of [named, task, renamed]) {
            h.session.emitProcessTitle("top");
            expect(h.titles).toStrictEqual([]);
            h.service.dispose();
        }
        expect([named, task, renamed].map((h) => h.instance.title)).toStrictEqual(["Build", "bash", "bash"]);
    });

    it("a relaunch decides anew: without a name the title follows the process, with one it does not", () => {
        const h = setup({ name: "Build", waitOnExit: true });
        const exit = (): void => {
            h.session.isExited = true;
            h.session.emitExit(0);
        };
        exit();
        h.service.relaunchInstance(h.instance.id, { waitOnExit: true });
        h.session.emitProcessTitle("top");
        exit();
        h.service.relaunchInstance(h.instance.id, { name: "Test", waitOnExit: true });
        h.session.emitProcessTitle("vim");
        expect(h.titles).toStrictEqual(["bash", "top", "Test"]);
        h.service.dispose();
    });
});
