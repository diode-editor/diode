import { Size } from "@tuidom/core/common/geometryPromitives";
import { TerminalViewElement } from "@tuidom/elements/terminal/terminalViewElement";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { typeText } from "../../../TestUtils/domQueries.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../TestUtils/TempWorkspace.ts";
import { createTestConfigurationService } from "../../../TestUtils/testConfigurationService.ts";
import { TerminalProfileServiceDIToken } from "../contrib/terminal/browser/terminalProfileService.ts";
import {
    type ITerminalInstance,
    type TerminalService,
    TerminalServiceDIToken,
} from "../contrib/terminal/browser/terminalService.ts";

const NEW = "workbench.action.terminal.new";
const NEW_WITH_PROFILE = "workbench.action.terminal.newWithProfile";
const FOLDER_QUESTION = "Select current working directory for new terminal";
const PROFILE_QUESTION = "Select the terminal profile to create";

describe("Workbench — the folder of a new terminal", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;
    let terminal: TerminalService;

    function boot(folders: readonly string[], settings: Readonly<Record<string, unknown>> = {}): void {
        ws = createTempWorkspace({
            prefix: "diode-terminal-folder-",
            files: { "web/a.txt": "alpha\n", "api/b.txt": "b\n", "docs/c.txt": "c\n" },
        });
        h = createAppTestHarness({
            size: new Size(120, 30),
            configurationService: createTestConfigurationService(settings),
        });
        terminal = h.container.get(TerminalServiceDIToken);
        h.workbench.openWorkspaceFile(ws.path("w.code-workspace"), contents(folders));
        h.commands.execute("workbench.openFile", ws.path("web/a.txt"));
    }

    afterEach(() => {
        h.dispose();
        ws.dispose();
    });

    const contents = (folders: readonly string[]) => ({
        folders: folders.map((name) => ({ path: ws.path(name), name })),
    });
    const run = (id: string): Promise<unknown> => Promise.resolve(h.commands.execute(id));
    const cwds = (instances: readonly ITerminalInstance[]): string[] => instances.map(({ launch }) => launch.cwd);
    const panelVisible = (): boolean => h.workbench.workbenchLayout.getBottomPanelVisible();

    function screen(): string {
        h.testApp.render();
        return h.testApp.backend.screenToString();
    }

    async function asked(question: string): Promise<void> {
        await vi.waitFor(() => {
            expect(screen()).toContain(question);
        });
    }

    function pick(text: string): void {
        h.testApp.render();
        typeText(h.testApp, text);
        h.testApp.sendKey("Enter");
    }

    it("Create New Terminal asks, and opens the terminal in the picked folder, focused", async () => {
        boot(["web", "api"]);
        const done = run(NEW);
        expect(screen()).toContain(FOLDER_QUESTION);
        expect(terminal.getInstances()).toHaveLength(0);
        pick("api");
        await done;
        h.testApp.render();
        expect(cwds(terminal.getInstances())).toEqual([ws.path("api")]);
        expect(panelVisible()).toBe(true);
        expect(h.testApp.focusedElement).toBeInstanceOf(TerminalViewElement);
    });

    it.each([NEW, NEW_WITH_PROFILE])("%s: Escape creates nothing, the panel and the focus stay", async (command) => {
        boot(["web", "api"]);
        screen();
        const focused = h.testApp.focusedElement;
        const done = run(command);
        expect(screen()).toContain(FOLDER_QUESTION);
        h.testApp.sendKey("Escape");
        await done;
        expect(screen()).not.toContain(PROFILE_QUESTION);
        expect(terminal.getInstances()).toHaveLength(0);
        expect(panelVisible()).toBe(false);
        expect(h.testApp.focusedElement).toBe(focused);
    });

    it.each([[["web"]], [[]]])("with the folders %j nothing is asked", async (folders) => {
        boot(folders);
        await run(NEW);
        expect(screen()).not.toContain(FOLDER_QUESTION);
        expect(cwds(terminal.getInstances())).toEqual([folders.length === 0 ? process.cwd() : ws.path("web")]);
    });

    it("the command run twice creates one terminal from one answer", async () => {
        boot(["web", "api"]);
        const both = [run(NEW), run(NEW)];
        pick("api");
        await Promise.all(both);
        expect(cwds(terminal.getInstances())).toEqual([ws.path("api")]);
    });

    it("a terminal in the editor area asks the same", async () => {
        boot(["web", "api"], { "terminal.integrated.defaultLocation": "editor" });
        const done = run(NEW);
        expect(screen()).toContain(FOLDER_QUESTION);
        pick("api");
        await done;
        expect(cwds(terminal.getEditorInstances())).toEqual([ws.path("api")]);
        expect(panelVisible()).toBe(false);
    });

    it("the first showing of the panel does not ask: the first folder", async () => {
        boot(["web", "api"]);
        await run("workbench.action.terminal.toggleTerminal");
        expect(screen()).not.toContain(FOLDER_QUESTION);
        expect(cwds(terminal.getInstances())).toEqual([ws.path("web")]);
    });

    it("Create New Terminal of the terminal switcher asks", async () => {
        boot(["web", "api"]);
        const done = run("workbench.action.quickOpenTerm");
        pick("Create New Terminal");
        await asked(FOLDER_QUESTION);
        pick("api");
        await done;
        expect(cwds(terminal.getInstances())).toEqual([ws.path("api")]);
    });

    it("the first folder removed: new terminals start in the one that is first now, the live one stays", async () => {
        boot(["web", "api", "docs"]);
        const live = terminal.newTerminal();
        h.workbench.updateWorkspaceFolders(ws.path("w.code-workspace"), contents(["api", "docs"]));
        expect(terminal.getInstances()).toEqual([live]);
        terminal.newTerminal();
        expect(cwds(terminal.getInstances())).toEqual([ws.path("web"), ws.path("api")]);
    });

    describe("with a profile", () => {
        it("the folder is asked first, then the profile; the default shell starts there", async () => {
            boot(["web", "api"]);
            const done = run(NEW_WITH_PROFILE);
            expect(screen()).toContain(FOLDER_QUESTION);
            pick("api");
            await asked(PROFILE_QUESTION);
            h.testApp.sendKey("Enter");
            await done;
            // Not asked again.
            expect(screen()).not.toContain(FOLDER_QUESTION);
            expect(cwds(terminal.getInstances())).toEqual([ws.path("api")]);
        });

        it("an extension's profile gets the picked folder", async () => {
            boot(["web", "api"]);
            const profiles = h.container.get(TerminalProfileServiceDIToken);
            profiles.setContributedProfiles([{ extensionIdentifier: "test.ext", id: "debug", title: "Debug Shell" }]);
            const created: unknown[] = [];
            profiles.registerProvider("debug", (target, cwd) => {
                created.push([target, cwd]);
                return Promise.resolve();
            });
            const done = run(NEW_WITH_PROFILE);
            pick("api");
            await asked(PROFILE_QUESTION);
            pick("Debug");
            await done;
            expect(created).toEqual([["panel", ws.path("api")]]);
        });

        it("a profile named by the argument: only the folder is asked", async () => {
            boot(["web", "api"]);
            const done = h.commands.execute(NEW_WITH_PROFILE, { profileName: "bash" }) as Promise<void>;
            expect(screen()).toContain(FOLDER_QUESTION);
            pick("api");
            await done;
            expect(screen()).not.toContain(PROFILE_QUESTION);
            expect(cwds(terminal.getInstances())).toEqual([ws.path("api")]);
        });

        it("an unknown name fails before the folder is asked", async () => {
            boot(["web", "api"]);
            await h.commands.execute(NEW_WITH_PROFILE, { profileName: "nope" });
            expect(screen()).not.toContain(FOLDER_QUESTION);
            expect(screen()).toContain("Could not find terminal profile");
        });
    });
});
