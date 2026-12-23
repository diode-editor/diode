import { BoxConstraints, Point } from "@tuidom/core/common/geometryPromitives";
import { TUIKeyboardEvent } from "@tuidom/core/dom/events/tuiKeyboardEvent";
import { TUIMouseEvent } from "@tuidom/core/dom/events/tuiMouseEvent";
import type { TUIElement } from "@tuidom/core/dom/tuiElement";
import { InputElement } from "@tuidom/elements/inputbox/inputElement";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { renderElement } from "../../../../../TestUtils/renderElement.ts";
import { Emitter } from "../../../../base/common/event.ts";
import { CommandRegistry } from "../../../../platform/commands/common/commandRegistry.ts";
import { ConfigurationRegistry } from "../../../../platform/configuration/common/configurationRegistry.ts";
import { InMemoryConfigurationService } from "../../../../platform/configuration/common/inMemoryConfigurationService.ts";
import { ContextKeyService } from "../../../../platform/contextkey/common/contextKeyService.ts";
import { KeybindingRegistry, parseKeybinding } from "../../../../platform/keybinding/common/keybindingRegistry.ts";
import { ProgressService } from "../../../../platform/progress/common/progressService.ts";
import type { IStateDescriptor, IStateService } from "../../../../platform/state/common/iStateService.ts";
import { computeThemeVars } from "../../../../platform/theme/browser/themeStyleVars.ts";
import {
    type IProductIconService,
    NERD_FONT_SETTING,
    ProductIconService,
} from "../../../../platform/theme/common/productIconService.ts";
import { WorkbenchTheme } from "../../../../platform/theme/common/workbenchTheme.ts";
import type { WorkspaceId } from "../../../../platform/workspace/common/iWorkspaceContextService.ts";
import { ExtensionViewProgressAdapter } from "../../../api/browser/extensionViewProgressAdapter.ts";
import { makeViewsHarness, testView } from "../../../browser/parts/views/viewsService.testUtils.ts";
import { CONFIGURATION_CONTRIBUTIONS } from "../../../common/configuration/configurationContributions.ts";
import { SCM_INPUT_MESSAGE_STATE } from "../../../common/stateKeys.ts";
import { darkPlusTheme } from "../../../services/themes/common/themes/darkPlus.ts";
import { SCM_CHANGES_VIEW_ID } from "../common/scmViews.ts";

import { PUBLISH_CHANGES_COMMAND, ScmChangesService } from "./changesService.ts";
import { PUBLISH_REPO_STATE_COMMAND, ScmRepoStateService } from "./repoStateService.ts";
import {
    computeActionButton,
    SCM_INPUT_HEIGHT,
    ScmCommitInputElement,
    ScmInputComponent,
} from "./scmInputComponent.ts";

const THEME = WorkbenchTheme.fromThemeFile(darkPlusTheme);

function fakeState(): { service: IStateService; stored: Map<string, unknown> } {
    const stored = new Map<string, unknown>();
    const openWorkspaceEmitter = new Emitter<WorkspaceId>();
    const service: IStateService = {
        get<T>(descriptor: IStateDescriptor<T>): T {
            return stored.has(descriptor.key) ? (stored.get(descriptor.key) as T) : descriptor.default;
        },
        store<T>(descriptor: IStateDescriptor<T>, value: T): void {
            stored.set(descriptor.key, value);
        },
        remove: () => undefined,
        enterWorkspace: () => undefined,
        discardWorkspace: () => undefined,
        openWorkspace: (workspaceId) => {
            openWorkspaceEmitter.fire(workspaceId);
        },
        flushSync: () => {},
        dispose: () => {},
        onDidOpenWorkspace: openWorkspaceEmitter.event,
    };
    return { service, stored };
}

const REPO_STATE = {
    root: "/repo",
    branch: "main",
    detached: false,
    // `null` is a branch without upstream (git.publish); the type must allow it.
    upstream: "origin/main" as string | null,
    ahead: 0,
    behind: 0,
    remotes: ["origin"],
    state: "idle",
};

interface IHarness {
    component: ScmInputComponent;
    commands: CommandRegistry;
    contextKeys: ContextKeyService;
    executed: string[];
    stored: Map<string, unknown>;
    progress: ProgressService;
    publishChanges(count: number): void;
    publishRepoState(overrides?: Partial<typeof REPO_STATE>): void;
}

function make(icons?: IProductIconService): IHarness {
    const commands = new CommandRegistry();
    const { service, stored } = fakeState();
    const changes = new ScmChangesService(commands);
    const repoState = new ScmRepoStateService(commands, new ContextKeyService());
    const progress = new ProgressService();
    // Alt+Enter works everywhere, canonical mod+Enter sits behind the tier gate (in legacy
    // Ctrl+Enter is plain Enter): the placeholder names the one that works.
    const keybindings = new KeybindingRegistry();
    keybindings.register(parseKeybinding("alt+enter"), "git.commit", "scmInputFocus");
    keybindings.register(parseKeybinding("mod+enter"), "git.commit", "scmInputFocus && tier != 'legacy'");
    const contextKeys = new ContextKeyService();
    const component = new ScmInputComponent(
        service,
        changes,
        repoState,
        commands,
        progress,
        keybindings,
        contextKeys,
        icons,
    );

    const executed: string[] = [];
    for (const id of ["git.commit", "git.publish", "git.sync"]) {
        commands.register(id, () => executed.push(id));
    }
    return {
        component,
        commands,
        contextKeys,
        executed,
        stored,
        progress,
        publishChanges: (count) => {
            commands.execute(
                PUBLISH_CHANGES_COMMAND,
                Array.from({ length: count }, (_, i) => ({
                    uri: `file:///repo/f${String(i)}.ts`,
                    status: "M",
                    colorId: "gitDecoration.modifiedResourceForeground",
                    path: `f${String(i)}.ts`,
                    group: "worktree",
                })),
            );
        },
        publishRepoState: (overrides = {}) => {
            commands.execute(PUBLISH_REPO_STATE_COMMAND, { ...REPO_STATE, ...overrides });
        },
    };
}

describe("computeActionButton (VS Code rules)", () => {
    const repo = { hasRepository: true, branch: "main", upstream: "origin/main", ahead: 0, behind: 0 };

    it("outside a repository: hidden; with changes: Commit", () => {
        expect(computeActionButton(true, { ...repo, hasRepository: false }).visible).toBe(false);
        expect(computeActionButton(true, repo)).toEqual({ visible: true, label: "Commit", command: "git.commit" });
    });

    it("clean: without upstream Publish Branch; diverged Sync; in sync disabled Commit", () => {
        expect(computeActionButton(false, { ...repo, upstream: null })).toEqual({
            visible: true,
            label: "Publish Branch",
            command: "git.publish",
        });
        expect(computeActionButton(false, { ...repo, ahead: 2, behind: 1 })).toEqual({
            visible: true,
            label: "Sync Changes ↓1 ↑2",
            command: "git.sync",
        });
        expect(computeActionButton(false, repo)).toEqual({ visible: true, label: "Commit", command: null });
    });

    it("detached without upstream: not Publish (there is no branch) but disabled Commit", () => {
        expect(computeActionButton(false, { ...repo, branch: null, upstream: null })).toEqual({
            visible: true,
            label: "Commit",
            command: null,
        });
    });
});

describe("ScmInputComponent — field", () => {
    it("scmInputFocus is the commit message field only", () => {
        const h = make();
        const keys = new ContextKeyService();
        const focusKey = (active: TUIElement | null): unknown => {
            h.component.updateContextKeys(keys, active);
            return keys.get("scmInputFocus");
        };
        expect(focusKey(h.component.input)).toBe(true);
        expect(focusKey(new InputElement())).toBe(false);
        expect(focusKey(h.component.actionButton)).toBe(false);
        expect(focusKey(null)).toBe(false);
    });

    it("borderless field with a placeholder and an id for e2e; the chrome has the sideBar background", () => {
        const h = make();
        expect(h.component.input).toBeInstanceOf(ScmCommitInputElement);
        expect(h.component.input.id).toBe("scmCommitInput");
        expect(h.component.input.showBorder).toBe(false);
        expect(h.component.input.placeholder).toBe("Message (Ctrl+Enter to commit)");
        expect(h.component.view.id).toBe("scmInputBox");
        expect(h.component.view.style.bg).toBe("sideBar.background");
    });

    it("the placeholder shows the effective commit keybinding and follows the keyboard", async () => {
        const h = make();
        h.contextKeys.set("macKeys", 1);
        await Promise.resolve();
        expect(h.component.input.placeholder).toBe("Message (Ctrl+Enter to commit)");
        h.contextKeys.set("isMac", true); // OS was refined after startup — by a single isMac change
        await Promise.resolve();
        expect(h.component.input.placeholder).toBe("Message (⌃Enter to commit)"); // mac-legacy: commit on Control
        h.contextKeys.set("macKeys", 3); // Cmd seen — by a single rung change
        await Promise.resolve();
        expect(h.component.input.placeholder).toBe("Message (⌘Enter to commit)");
    });

    it("on a legacy terminal the placeholder shows Alt+Enter, not the undeliverable Ctrl+Enter", async () => {
        // In the legacy stream Ctrl+Enter is plain Enter: the binding is behind the tier gate, and
        // the hint must name the path that works there.
        const h = make();
        h.contextKeys.set("tier", "legacy");
        await Promise.resolve();
        expect(h.component.input.placeholder).toBe("Message (Alt+Enter to commit)");
        h.contextKeys.set("tier", "kitty");
        await Promise.resolve();
        expect(h.component.input.placeholder).toBe("Message (Ctrl+Enter to commit)");
    });

    it("without a commit keybinding the placeholder is just 'Message'", () => {
        const commands = new CommandRegistry();
        const { service } = fakeState();
        const component = new ScmInputComponent(
            service,
            new ScmChangesService(commands),
            new ScmRepoStateService(commands, new ContextKeyService()),
            commands,
            new ProgressService(),
            new KeybindingRegistry(),
            new ContextKeyService(),
        );
        expect(component.input.placeholder).toBe("Message");
    });

    it("an empty line between the field and the button, the whole block fits in SCM_INPUT_HEIGHT", () => {
        const h = make();
        h.publishRepoState();
        renderElement(h.component.view, 20, SCM_INPUT_HEIGHT, { themeVars: true });

        const inputY = h.component.input.globalPosition.y;
        const buttonY = h.component.actionButton.globalPosition.y;
        expect(buttonY - inputY).toBe(2);
        expect(h.component.view.layoutSize.height).toBe(SCM_INPUT_HEIGHT);
    });

    it("the field starts on the first line of the block: no padding on top", () => {
        const h = make();
        h.publishRepoState();
        // Width with headroom: side paddings eat two columns, and at 30
        // the placeholder gets clipped.
        const screen = renderElement(h.component.view, 40, SCM_INPUT_HEIGHT, { themeVars: true });

        // Absolute position, not the offset from the button: relative offsets survive
        // an extra top padding.
        expect(h.component.input.globalPosition.y).toBe(0);
        expect(screen.screenToString().split("\n")[0]).toContain("Message (Ctrl+Enter to commit)");

        // Side paddings and the icon column are still in place. Without this pair the `y === 0` check
        // alone is not enough: it also passes when no paddings remain at all.
        expect(h.component.input.globalPosition.x).toBe(3);
        expect(h.component.input.layoutSize.width).toBe(40 - 4);
    });

    it("as in Search: a git-commit icon, a line under the field, the button right under the line", () => {
        const h = make();
        h.publishRepoState();
        h.publishChanges(1);
        const rows = renderElement(h.component.view, 28, SCM_INPUT_HEIGHT, { themeVars: true })
            .screenToString()
            .split("\n");
        expect(rows).toEqual([
            " \uEAFC Message (Ctrl+Enter to c ",
            ` ${"\u2500".repeat(26)} `,
            expect.stringMatching(/^ +Commit +$/u),
            " ".repeat(28),
        ]);
    });

    it("the field, its icon and the line follow the theme: no field fill, dim icon, panel.border line", () => {
        const h = make();
        h.publishRepoState();
        h.component.setMessage("fix");
        const backend = renderElement(h.component.view, 28, SCM_INPUT_HEIGHT, { styleVars: computeThemeVars(THEME) });
        expect(backend.getFgAt(new Point(1, 0))).toBe(THEME.getRequiredColor("descriptionForeground"));
        expect(backend.getFgAt(new Point(3, 0))).toBe(THEME.getRequiredColor("input.foreground"));
        expect(backend.getBgAt(new Point(3, 0))).toBe(THEME.getRequiredColor("sideBar.background"));
        expect(backend.getFgAt(new Point(1, 1))).toBe(THEME.getRequiredColor("panel.border"));
    });

    it("without a repository the button is gone, the field and its line stay", () => {
        const h = make();
        const rows = renderElement(h.component.view, 28, SCM_INPUT_HEIGHT, { themeVars: true })
            .screenToString()
            .split("\n");
        expect(h.component.actionButton.hidden).toBe(true);
        expect(rows[0]).toContain("Message");
        expect(rows[1]).toBe(` ${"\u2500".repeat(26)} `);
        expect(rows[2]).toBe(" ".repeat(28));
    });

    it("the icon follows the Nerd Font setting live", async () => {
        const config = new InMemoryConfigurationService(new ConfigurationRegistry(CONFIGURATION_CONTRIBUTIONS));
        await config.updateValue(NERD_FONT_SETTING, "off");
        const h = make(new ProductIconService(config, "xterm-256color"));
        const firstRow = (): string =>
            renderElement(h.component.view, 28, SCM_INPUT_HEIGHT, { themeVars: true }).screenToString().split("\n")[0];
        expect(firstRow()).toMatch(/^ \u25cf Message/u);
        await config.updateValue(NERD_FONT_SETTING, "on");
        expect(firstRow()).toMatch(/^ \uEAFC Message/u);
    });

    it("typing writes the draft write-through, setMessage replaces the value and persists", () => {
        const h = make();
        h.component.input.inputState.insert("fix: typo");
        h.component.input.onChange?.(h.component.input.inputState.value);
        expect(h.component.message).toBe("fix: typo");
        expect(h.stored.get(SCM_INPUT_MESSAGE_STATE.key)).toBe("fix: typo");

        h.component.setMessage("");
        expect(h.component.message).toBe("");
        expect(h.stored.get(SCM_INPUT_MESSAGE_STATE.key)).toBe("");
    });

    it("focus() delegates to the input field", () => {
        const h = make();
        const focus = vi.spyOn(h.component.input, "focus").mockImplementation(() => {});
        h.component.focus();
        expect(focus).toHaveBeenCalledTimes(1);
    });

    it("opening the project store restores the draft without an external call", () => {
        const { service, stored } = fakeState();
        const commands = new CommandRegistry();
        const component = new ScmInputComponent(
            service,
            new ScmChangesService(commands),
            new ScmRepoStateService(commands, new ContextKeyService()),
            commands,
            new ProgressService(),
            new KeybindingRegistry(),
            new ContextKeyService(),
        );
        stored.set(SCM_INPUT_MESSAGE_STATE.key, "draft message");

        service.openWorkspace("project" as WorkspaceId);

        expect(component.message).toBe("draft message");
    });

    it("restoreDraft reads the workspace store without write-through; a match is a no-op", () => {
        const { service, stored } = fakeState();
        stored.set(SCM_INPUT_MESSAGE_STATE.key, "draft message");
        const commands = new CommandRegistry();
        const component = new ScmInputComponent(
            service,
            new ScmChangesService(commands),
            new ScmRepoStateService(commands, new ContextKeyService()),
            commands,
            new ProgressService(),
            new KeybindingRegistry(),
            new ContextKeyService(),
        );
        expect(component.message).toBe("");

        const writes = vi.spyOn(service, "store");
        component.restoreDraft();
        expect(component.message).toBe("draft message");
        expect(writes).not.toHaveBeenCalled();

        component.restoreDraft(); // repeat is a no-op
        expect(component.message).toBe("draft message");
    });
});

describe("ScmInputComponent — action button", () => {
    it("hidden before repo-state is published; with changes Commit, a click runs git.commit", () => {
        const h = make();
        expect(h.component.actionButton.hidden).toBe(true);

        h.publishRepoState();
        h.publishChanges(2);
        expect(h.component.actionButton.hidden).toBe(false);
        expect(h.component.actionButton.getLabel()).toBe("Commit");
        expect(h.component.actionButton.isDisabled()).toBe(false);

        h.component.actionButton.onActivate?.();
        expect(h.executed).toEqual(["git.commit"]);
    });

    it("clean and without upstream Publish Branch; diverged Sync Changes with counters", () => {
        const h = make();
        h.publishRepoState({ upstream: null });
        expect(h.component.actionButton.getLabel()).toBe("Publish Branch");
        h.component.actionButton.onActivate?.();
        expect(h.executed).toEqual(["git.publish"]);

        h.executed.length = 0;
        h.publishRepoState({ ahead: 3, behind: 1 });
        expect(h.component.actionButton.getLabel()).toBe("Sync Changes ↓1 ↑3");
        h.component.actionButton.onActivate?.();
        expect(h.executed).toEqual(["git.sync"]);
    });

    it("clean and in sync: Commit is disabled, neither a click nor Enter activates it", () => {
        const h = make();
        h.publishRepoState();
        expect(h.component.actionButton.getLabel()).toBe("Commit");
        expect(h.component.actionButton.isDisabled()).toBe(true);
        expect(h.component.actionButton.focusable).toBe(false);

        h.component.actionButton.onActivate?.(); // null command is a no-op
        h.component.actionButton.dispatchEvent(new TUIKeyboardEvent("keydown", { key: "Enter" }));
        expect(h.executed).toEqual([]);
    });

    it("transitions: Commit → (after commit) Sync → (after sync) disabled Commit", () => {
        const h = make();
        h.publishRepoState();
        h.publishChanges(1);
        expect(h.component.actionButton.getLabel()).toBe("Commit");

        h.publishChanges(0);
        h.publishRepoState({ ahead: 1 });
        expect(h.component.actionButton.getLabel()).toBe("Sync Changes ↓0 ↑1");

        h.publishRepoState({ ahead: 0 });
        expect(h.component.actionButton.getLabel()).toBe("Commit");
        expect(h.component.actionButton.isDisabled()).toBe(true);
    });

    it("render: label centered across the full width; header renders with the field and the button", () => {
        const h = make();
        h.publishRepoState();
        h.publishChanges(1);
        const screen = renderElement(h.component.view, 30, SCM_INPUT_HEIGHT, { themeVars: true }).screenToString();
        expect(screen).toContain("Message (Ctrl+Enter to c"); // borderless input, clipped by width
        const buttonLine = screen.split("\n").find((l) => l.includes("Commit"))!;
        expect(buttonLine.indexOf("Commit")).toBeGreaterThan(3);

        h.publishChanges(0);
        expect(h.component.actionButton.isDisabled()).toBe(true);
        expect(renderElement(h.component.view, 30, SCM_INPUT_HEIGHT, { themeVars: true }).screenToString()).toContain(
            "Commit",
        );
    });

    it("a mouse click activates an enabled button and ignores a disabled one", () => {
        const h = make();
        h.publishRepoState();
        h.publishChanges(1);
        const click = () =>
            h.component.actionButton.dispatchEvent(
                new TUIMouseEvent("click", { button: "left", screenX: 1, screenY: 0, localX: 1, localY: 0 }),
            );
        click();
        expect(h.executed).toEqual(["git.commit"]);

        h.executed.length = 0;
        h.publishChanges(0); // synced and clean → disabled
        click();
        h.component.actionButton.dispatchEvent(new TUIKeyboardEvent("keydown", { key: " " }));
        expect(h.executed).toEqual([]);

        // Space activates the enabled button (the second performDefaultAction key).
        h.publishChanges(1);
        h.component.actionButton.dispatchEvent(new TUIKeyboardEvent("keydown", { key: " " }));
        expect(h.executed).toEqual(["git.commit"]);
    });

    it("metrics: height is always 1; without a width limit layout falls back to minWidth", () => {
        const h = make();
        expect(h.component.actionButton.getMinIntrinsicHeight(10)).toBe(1);
        expect(h.component.actionButton.getMaxIntrinsicHeight(10)).toBe(1);
        const size = h.component.actionButton.layout(
            new BoxConstraints(12, Number.POSITIVE_INFINITY, 0, Number.POSITIVE_INFINITY),
        );
        expect(size.width).toBe(12);
        expect(size.height).toBe(1);
    });

    it("button inspectState returns label/disabled/hidden; Enter activates an enabled one", () => {
        const h = make();
        h.publishRepoState();
        h.publishChanges(1);
        expect(h.component.actionButton.inspectState()).toEqual({
            label: "Commit",
            disabled: false,
            hidden: false,
        });

        h.component.actionButton.dispatchEvent(new TUIKeyboardEvent("keydown", { key: "Enter" }));
        expect(h.executed).toEqual(["git.commit"]);
    });
});

describe("ScmInputComponent — button during an operation", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("disables at once, while the spinner in the label appears only for a long operation", async () => {
        const h = make();
        h.publishRepoState();
        h.publishChanges(1);
        expect(h.component.actionButton.inspectState()).toMatchObject({ label: "Commit", disabled: false });

        let done!: () => void;
        const running = h.progress.withProgress(
            { location: "view", viewId: SCM_CHANGES_VIEW_ID, title: "Committing…" },
            () =>
                new Promise<void>((resolve) => {
                    done = resolve;
                }),
        );

        // The click stopped working immediately; the label is still the old one.
        expect(h.component.actionButton.inspectState()).toMatchObject({ label: "Commit", disabled: true });

        vi.advanceTimersByTime(300);
        expect(h.component.actionButton.inspectState()).toMatchObject({
            label: "⠋ Committing…",
            disabled: true,
        });

        done();
        await running;
        vi.advanceTimersByTime(500);
        expect(h.component.actionButton.inspectState()).toMatchObject({ label: "Commit", disabled: false });
    });

    it("an operation of another section leaves the button alone", () => {
        const h = make();
        h.publishRepoState();
        h.publishChanges(1);

        void h.progress.withProgress(
            { location: "view", viewId: "workbench.scm.graph", title: "Loading History…" },
            () => new Promise<void>(() => {}),
        );
        vi.advanceTimersByTime(1000);
        expect(h.component.actionButton.inspectState()).toMatchObject({ label: "Commit", disabled: false });
    });
});

describe("ScmInputComponent — an extension's progress in Source Control", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    // Upstream `withProgress({ location: SourceControl })` is only an indicator on the SCM view; the commit
    // button belongs to git and keeps working. Here it turned into a disabled "⠋ Indexing" for the whole task.
    it("[api:window.withProgress] SourceControl progress leaves Commit enabled, labeled Commit, and clickable", () => {
        const h = make();
        h.publishRepoState();
        h.publishChanges(1);
        const views = makeViewsHarness();
        views.service.registerContainer({ id: "scm", title: "SOURCE CONTROL", location: "sidebar" });
        views.service.registerView(testView(SCM_CHANGES_VIEW_ID, "scm", 10));
        const adapter = new ExtensionViewProgressAdapter(
            views.service,
            h.progress,
            { error: () => undefined },
            SCM_CHANGES_VIEW_ID,
        );

        adapter.start(1, "sourceControl", "Indexing");
        vi.advanceTimersByTime(1000);
        // The header spins (the indicator is there)…
        expect(h.progress.viewProgress().has(SCM_CHANGES_VIEW_ID)).toBe(true);

        // …but the button is still git's Commit.
        expect(h.component.actionButton.inspectState()).toMatchObject({ label: "Commit", disabled: false });
        h.component.actionButton.dispatchEvent(
            new TUIMouseEvent("click", { button: "left", screenX: 1, screenY: 0, localX: 1, localY: 0 }),
        );
        expect(h.executed).toEqual(["git.commit"]);

        adapter.end(1);
    });
});
