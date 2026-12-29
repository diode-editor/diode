// Configure Default Build Task and Configure Default Test Task: the picker, the edits of tasks.json, the opened file.

import { parse } from "jsonc-parser";
import { describe, expect, it } from "vitest";

import { makeTask } from "../../../../../TestUtils/taskFixtures.ts";
import { buildTaskServiceHarness, tasksJsonOf } from "../../../../../TestUtils/taskServiceHarness.ts";
import { settle } from "../../../../../TestUtils/timing.ts";
import { Uri } from "../../../../base/common/uri.ts";
import type { IWorkspaceFolder } from "../../../../platform/workspace/common/iWorkspaceContextService.ts";
import type { ITask, ITaskGroup } from "../common/tasks.ts";

import { CREATE_TASKS_JSON } from "./configureTask.ts";
import { configureDefaultBuildTaskAction, configureDefaultTestTaskAction, runBuildTaskAction } from "./taskActions.ts";

const NPM = {
    extensionId: "pub.ext",
    taskType: "npm",
    required: ["script"],
    properties: { script: { type: "string" } },
    when: undefined,
};

const DEFAULT_BUILD = { kind: "build", isDefault: true };
const DEFAULT_TEST = { kind: "test", isDefault: true };

const task = (label: string, group?: unknown): Record<string, unknown> => ({ label, command: "x", group });

function npm(script: string, group?: ITaskGroup, folder?: IWorkspaceFolder | null): ITask {
    const extension = { type: "npm", extensionId: "pub.ext", source: "npm" };
    return { ...makeTask({ label: script, extension, definition: { script }, folder }), group };
}

function build(options: Parameters<typeof buildTaskServiceHarness>[0], ...provided: ITask[]) {
    const h = buildTaskServiceHarness(options);
    h.service.registerTaskDefinitions([NPM]);
    h.service.registerTaskProvider({ provideTasks: () => Promise.resolve(provided) }, "npm");
    /** Label and group of the entries of a file. */
    const groups = (text = h.tasksJson()): unknown[][] => {
        const root = parse(text ?? "") as { tasks: Record<string, unknown>[] };
        return root.tasks.map(({ label, group }) => [label, group]);
    };
    const messages = (): unknown[][] => h.notifications.passive().map((n) => [n.severity, n.message]);
    const cursorAt = (path: string, entry: string): void => {
        const before = (h.fileText(path) ?? "").split(entry)[0].split("\n");
        expect(h.opened()?.uri.fsPath).toBe(path);
        expect(h.opened()?.goToPosition).toHaveBeenCalledWith(before.length - 1, before.at(-1)?.length);
    };
    return { ...h, groups, messages, cursorAt };
}

describe("Configure Default Build Task — picker", () => {
    it("all tasks by label, the current default first and named so", async () => {
        const h = build(
            {
                tasksJson: tasksJsonOf([
                    { ...task("make", DEFAULT_BUILD), detail: "All" },
                    task("check", DEFAULT_TEST),
                    { ...task("a"), hide: true },
                ]),
            },
            npm("lint"),
        );
        h.answerPicks(undefined);
        await configureDefaultBuildTaskAction.run(h.accessor);
        expect(h.picks).toHaveLength(1);
        expect(h.picks[0].placeholder).toBe("Select the task to be used as the default build task");
        expect(h.picks[0].items.map(({ label, description }) => [label, description])).toStrictEqual([
            ["make (ws) is already marked as the default build task", "All"],
            ["a", undefined],
            ["check", undefined],
            ["npm: lint", undefined],
        ]);
        expect(h.writeFile).not.toHaveBeenCalled();
        expect(h.openUri).not.toHaveBeenCalled();
        h.dispose();
    });

    it.each([
        ["the glob of the active file goes before isDefault: true", "/ws/a.md", "docs (ws)"],
        ["the glob does not match: isDefault: true", "/ws/a.ts", "make (ws)"],
        ["no active editor: isDefault: true", null, "make (ws)"],
    ])("%s", async (_name, file, current) => {
        const h = build({
            tasksJson: tasksJsonOf([
                task("docs", { kind: "build", isDefault: "*.md" }),
                task("make", DEFAULT_BUILD),
                task("notes", { kind: "test", isDefault: "*.md" }),
            ]),
        });
        h.setActiveEditor(file);
        h.answerPicks(undefined);
        await configureDefaultBuildTaskAction.run(h.accessor);
        expect(h.lastPickLabels()[0]).toBe(`${current} is already marked as the default build task`);
        expect(h.lastPickLabels()).toHaveLength(3);
        h.dispose();
    });

    it("several defaults: none is the current one, none is demoted", async () => {
        const h = build({ tasksJson: tasksJsonOf([task("b", DEFAULT_BUILD), task("a", DEFAULT_BUILD), task("c")]) });
        h.answerPicks("c");
        await configureDefaultBuildTaskAction.run(h.accessor);
        expect(h.lastPickLabels()).toStrictEqual(["a", "b", "c"]);
        expect(h.groups()).toStrictEqual([
            ["b", DEFAULT_BUILD],
            ["a", DEFAULT_BUILD],
            ["c", DEFAULT_BUILD],
        ]);
        h.dispose();
    });

    it("no tasks at all — Configure Task", async () => {
        const h = build({});
        h.answerPicks(undefined);
        await configureDefaultBuildTaskAction.run(h.accessor);
        expect(h.lastPickLabels()).toStrictEqual([CREATE_TASKS_JSON]);
        h.dispose();
    });
});

describe("Configure Default Build Task — tasks.json", () => {
    it("the chosen task becomes the default, the old one stays in the group; the file opens at the chosen one", async () => {
        const text = [
            "{",
            '    "version": "2.0.0", // mine',
            '    "tasks": [',
            "        {",
            '            "label": "make",',
            '            "command": "x",',
            '            "group": {',
            '                "kind": "build",',
            '                "isDefault": true',
            "            }",
            "        },",
            '        { "label": "docs", "command": "y" } // docs',
            "    ]",
            "}",
        ].join("\n");
        const h = build({ tasksJson: text });
        h.answerPicks("docs");
        await configureDefaultBuildTaskAction.run(h.accessor);
        expect(h.tasksJson()).toBe(
            [
                "{",
                '    "version": "2.0.0", // mine',
                '    "tasks": [',
                "        {",
                '            "label": "make",',
                '            "command": "x",',
                '            "group": "build"',
                "        },",
                '        { "label": "docs", "command": "y", "group": { "kind": "build", "isDefault": true } } // docs',
                "    ]",
                "}",
            ].join("\n"),
        );
        expect(h.openUri).toHaveBeenCalledTimes(1);
        h.cursorAt("/ws/.diode/tasks.json", '{ "label": "docs"');

        await runBuildTaskAction.run(h.accessor);
        await settle(0);
        expect(h.terminals.getInstances().map((i) => i.title)).toStrictEqual(["docs"]);
        expect(h.picks).toHaveLength(1);
        h.dispose();
    });

    it("the current default is chosen: the file opens at it, nothing is written", async () => {
        const h = build({ tasksJson: tasksJsonOf([task("a"), task("make", DEFAULT_BUILD)]) });
        h.answerPicks("make (ws) is already marked as the default build task");
        await configureDefaultBuildTaskAction.run(h.accessor);
        expect(h.writeFile).not.toHaveBeenCalled();
        h.cursorAt("/ws/.diode/tasks.json", '{"label":"make"');
        h.dispose();
    });

    it("tasks of an extension: both get entries, the old default as a plain one of the group", async () => {
        const h = build({}, npm("compile", { id: "build", isDefault: true }), npm("bundle"));
        h.answerPicks("npm: bundle");
        await configureDefaultBuildTaskAction.run(h.accessor);
        expect(parse(h.tasksJson() ?? "")).toStrictEqual({
            version: "2.0.0",
            tasks: [
                { type: "npm", script: "bundle", problemMatcher: [], group: DEFAULT_BUILD, label: "npm: bundle" },
                { type: "npm", script: "compile", problemMatcher: [], group: "build", label: "npm: compile" },
            ],
        });
        h.cursorAt("/ws/.diode/tasks.json", '{\n            "type": "npm",\n            "script": "bundle"');
        h.dispose();
    });

    it("the default of an extension is chosen: it gets an entry", async () => {
        const h = build({}, npm("compile", { id: "build", isDefault: true }));
        h.answerPicks("npm: compile (ws) is already marked as the default build task");
        await configureDefaultBuildTaskAction.run(h.accessor);
        expect(h.groups()).toStrictEqual([["npm: compile", DEFAULT_BUILD]]);
        h.dispose();
    });

    it("a customized task of an extension: its entry is edited, no second one", async () => {
        const h = build({ tasksJson: tasksJsonOf([{ type: "npm", script: "lint", label: "L" }]) }, npm("lint"));
        h.answerPicks("L");
        await configureDefaultBuildTaskAction.run(h.accessor);
        expect(h.groups()).toStrictEqual([["L", DEFAULT_BUILD]]);
        h.dispose();
    });

    it("unsaved edits in tasks.json — the error of Configure Task, one; nothing is written or opened", async () => {
        const h = build({ tasksJson: tasksJsonOf([task("a"), task("make", DEFAULT_BUILD)]) });
        h.openTasksJsonModel(true);
        h.answerPicks("a");
        await configureDefaultBuildTaskAction.run(h.accessor);
        expect(h.writeFile).not.toHaveBeenCalled();
        expect(h.openUri).not.toHaveBeenCalled();
        expect(h.messages()).toStrictEqual([["error", expect.stringContaining("has unsaved changes")]]);
        h.dispose();
    });

    it("broken tasks.json — the warning of Configure Task", async () => {
        const h = build({ tasksJson: "{ oops" }, npm("lint"));
        h.answerPicks("npm: lint");
        await configureDefaultBuildTaskAction.run(h.accessor);
        expect(h.tasksJson()).toBe("{ oops");
        expect(h.messages()).toContainEqual(["warn", expect.stringContaining("Please fix the errors first")]);
        h.dispose();
    });
});

describe("Configure Default Build Task — several folders", () => {
    const A: IWorkspaceFolder = { uri: Uri.file("/w/a"), name: "a", index: 0 };
    const B: IWorkspaceFolder = { uri: Uri.file("/w/b"), name: "b", index: 1 };
    const FILE = "/w/x.code-workspace";
    const A_TASKS = "/w/a/.diode/tasks.json";
    const B_TASKS = "/w/b/.diode/tasks.json";
    const inWorkspace = (files: Record<string, string>, ...provided: ITask[]) =>
        build({ workspace: { file: FILE, folders: [A, B], files } }, ...provided);

    it("each task is edited in its own file; the chosen one's opens", async () => {
        const h = inWorkspace({
            [A_TASKS]: tasksJsonOf([task("in-a", DEFAULT_BUILD)]),
            [B_TASKS]: tasksJsonOf([task("other"), task("in-b")]),
        });
        h.answerPicks("in-b");
        await configureDefaultBuildTaskAction.run(h.accessor);
        expect(h.lastPickLabels()[0]).toBe("in-a (a) is already marked as the default build task");
        expect(h.groups(h.fileText(A_TASKS))).toStrictEqual([["in-a", "build"]]);
        expect(h.groups(h.fileText(B_TASKS))).toStrictEqual([
            ["other", undefined],
            ["in-b", DEFAULT_BUILD],
        ]);
        h.cursorAt(B_TASKS, '{"label":"in-b"');
        h.dispose();
    });

    it("a task of the workspace file is edited in it", async () => {
        const h = inWorkspace({ [FILE]: JSON.stringify({ folders: [], tasks: { tasks: [task("shared")] } }) });
        h.answerPicks("shared");
        await configureDefaultBuildTaskAction.run(h.accessor);
        expect(h.picks).toHaveLength(1);
        expect(parse(h.fileText(FILE) ?? "")).toStrictEqual({
            folders: [],
            tasks: { tasks: [task("shared", DEFAULT_BUILD)] },
        });
        h.cursorAt(FILE, '{"label":"shared"');
        h.dispose();
    });

    it("an extension's task of no folder: the folder is asked once; the old default of no folder goes to the first", async () => {
        const h = inWorkspace({}, npm("old", { id: "build", isDefault: true }, null), npm("new", undefined, null));
        h.answerPicks("npm: new", "b");
        await configureDefaultBuildTaskAction.run(h.accessor);
        expect(h.picks.map((pick) => pick.placeholder)).toStrictEqual([
            "Select the task to be used as the default build task",
            "Select workspace folder",
        ]);
        expect(h.groups(h.fileText(B_TASKS))).toStrictEqual([["npm: new", DEFAULT_BUILD]]);
        expect(h.groups(h.fileText(A_TASKS))).toStrictEqual([["npm: old", "build"]]);
        h.dispose();
    });

    it("an extension's old default of a folder gets the entry there", async () => {
        const h = inWorkspace(
            { [A_TASKS]: tasksJsonOf([task("in-a")]) },
            npm("old", { id: "build", isDefault: true }, B),
        );
        h.answerPicks("in-a");
        await configureDefaultBuildTaskAction.run(h.accessor);
        expect(h.groups(h.fileText(B_TASKS))).toStrictEqual([["npm: old", "build"]]);
        h.dispose();
    });

    it("no folder is chosen, or there is none — nothing is written or opened", async () => {
        const cancelled = inWorkspace({}, npm("new", undefined, null));
        const empty = build({ folder: null }, npm("new", undefined, null));
        for (const h of [cancelled, empty]) {
            h.answerPicks("npm: new", undefined);
            await configureDefaultBuildTaskAction.run(h.accessor);
            expect(h.writeFile).not.toHaveBeenCalled();
            expect(h.openUri).not.toHaveBeenCalled();
            h.dispose();
        }
    });
});

it("Configure Default Test Task: its own group, texts and default", async () => {
    const h = build({
        tasksJson: tasksJsonOf([task("make", DEFAULT_BUILD), task("check", DEFAULT_TEST), task("e2e")]),
    });
    h.answerPicks("e2e");
    await configureDefaultTestTaskAction.run(h.accessor);
    expect(h.picks[0].placeholder).toBe("Select the task to be used as the default test task");
    expect(h.lastPickLabels()).toStrictEqual(["check (ws) is already marked as the default test task.", "e2e", "make"]);
    expect(h.groups()).toStrictEqual([
        ["make", DEFAULT_BUILD],
        ["check", "test"],
        ["e2e", DEFAULT_TEST],
    ]);
    h.dispose();
});
