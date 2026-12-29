// Run Build Task and Run Test Task: which task of the group runs at once and what the picker offers otherwise.

import { describe, expect, it, vi } from "vitest";

import { TASK_FOLDER } from "../../../../../TestUtils/taskFixtures.ts";
import { buildTaskServiceHarness, tasksJsonOf } from "../../../../../TestUtils/taskServiceHarness.ts";
import { settle } from "../../../../../TestUtils/timing.ts";
import { Uri } from "../../../../base/common/uri.ts";
import { taskToWire } from "../../../api/common/tasksNamespace.ts";
import { ShellExecution, Task, TaskGroup, TaskScope } from "../../../api/common/vscodeTypes.ts";
import { taskFromWire } from "../common/taskDto.ts";
import type { ITask } from "../common/tasks.ts";

import { runBuildTaskAction, runTestTaskAction } from "./taskActions.ts";

const NPM = {
    extensionId: "pub.ext",
    taskType: "npm",
    required: ["script"],
    properties: { script: { type: "string" } },
    when: undefined,
};

const BUILD = "Select the build task to run";
const NO_BUILD = "No build task to run found. Configure Build Task...";
const NO_TEST = "No test task to run found. Configure Tasks...";

/** A task of an extension as it comes to the core: the API object over the wire. */
function npm(script: string, group?: TaskGroup, isDefault?: boolean): ITask {
    const task = new Task({ type: "npm", script }, TaskScope.Workspace, script, "npm", new ShellExecution("x"));
    if (group !== undefined) {
        task.group = Object.assign(new TaskGroup(group.id, group.label), isDefault === undefined ? {} : { isDefault });
    }
    return taskFromWire(taskToWire(task, "pub.ext"), {
        folders: [TASK_FOLDER],
        isWorkspace: false,
        schemaOf: () => NPM,
        report: expect.unreachable,
    })!;
}

const task = (label: string, group?: unknown): Record<string, unknown> => ({ label, command: "x", group });
const glob = (label: string, isDefault: unknown, kind = "build") => task(label, { kind, isDefault });

function build(options: Parameters<typeof buildTaskServiceHarness>[0], provided: readonly ITask[] = []) {
    const h = buildTaskServiceHarness(options);
    h.service.registerTaskDefinitions([NPM]);
    const provideTasks = vi.fn(() => Promise.resolve(provided));
    h.service.registerTaskProvider({ provideTasks }, "npm");
    /** The launched tasks and the rows of the pickers shown. */
    const outcome = async (action = runBuildTaskAction): Promise<{ launched: string[]; rows: string[][] }> => {
        await action.run(h.accessor);
        // The run happens in the background after saving editors.
        await settle(0);
        return {
            launched: h.terminals.getInstances().map((i) => i.title),
            rows: h.picks.map((pick) => pick.items.map((item) => item.label)),
        };
    };
    return { ...h, provideTasks, outcome };
}

describe("Run Build Task — configured tasks", () => {
    it("the only default runs at once, the providers are not asked", async () => {
        const h = build({ tasksJson: tasksJsonOf([task("a", "build"), glob("make", true), glob("t", true, "test")]) }, [
            npm("other", TaskGroup.Build, true),
        ]);
        expect(await h.outcome()).toStrictEqual({ launched: ["make"], rows: [] });
        expect(h.provideTasks).not.toHaveBeenCalled();
        h.dispose();
    });

    it("no default: a picker with the tasks of the group; the chosen one runs", async () => {
        const h = build({
            tasksJson: tasksJsonOf([task("b", "build"), glob("a", false), task("t", "test"), task("none")]),
        });
        h.answerPicks("b");
        expect(await h.outcome()).toStrictEqual({ launched: ["b"], rows: [["a", "b"]] });
        expect(h.picks[0].placeholder).toBe(BUILD);
        h.dispose();
    });

    it("several defaults: a picker with them only; Escape runs nothing", async () => {
        const h = build({ tasksJson: tasksJsonOf([glob("b", true), glob("a", true), task("c", "build")]) });
        h.answerPicks(undefined);
        expect(await h.outcome()).toStrictEqual({ launched: [], rows: [["a", "b"]] });
        h.dispose();
    });

    it("task.quickOpen.skip: a single task of the group runs without the picker", async () => {
        const h = build({
            settings: { "task.quickOpen.skip": true },
            tasksJson: tasksJsonOf([task("a", "build"), task("none")]),
        });
        expect(await h.outcome()).toStrictEqual({ launched: ["a"], rows: [] });
        h.dispose();
    });

    it("no tasks of the group: the only row opens Configure Default Build Task", async () => {
        const h = build({ tasksJson: tasksJsonOf([task("none"), task("other")]) });
        h.answerPicks(NO_BUILD, undefined);
        const { launched, rows } = await h.outcome();
        expect([launched, rows[0]]).toStrictEqual([[], [NO_BUILD]]);
        expect(h.picks[1].placeholder).toBe("Select the task to be used as the default build task");
        h.dispose();
    });

    it("a failed run is told by the service, the command does not reject", async () => {
        const h = build({ tasksJson: tasksJsonOf([{ ...glob("a", true), command: "${workspaceFolder:nope}" }]) });
        expect(await h.outcome()).toStrictEqual({ launched: [], rows: [] });
        expect(h.notifications.passive().map((n) => n.severity)).toStrictEqual(["error"]);
        h.dispose();
    });
});

describe("Run Build Task — isDefault as a glob", () => {
    const TASKS = [glob("ts", "**/*.TS"), glob("src", "src/**"), glob("go", "*.go"), glob("make", true)];

    it.each([
        ["one match runs instead of the default task", "/ws/lib/a.ts", ["ts"], []],
        ["the case is ignored both ways", "/ws/MAIN.GO", ["go"], []],
        ["a segment glob does not match in a subfolder: the default task", "/ws/lib/main.go", ["make"], []],
        ["several matches: a picker with them", "/ws/src/a.ts", [], [["src", "ts"]]],
        ["no match: the default task", "/ws/README.md", ["make"], []],
        ["a file outside the folder: the default task", "/other/a.ts", ["make"], []],
        ["no active editor: the default task", null, ["make"], []],
    ])("%s", async (_name, file, launched, rows) => {
        const h = build({ tasksJson: tasksJsonOf(TASKS) });
        h.setActiveEditor(file);
        expect(await h.outcome()).toStrictEqual({ launched, rows });
        h.dispose();
    });

    it("a glob without a match is not a default; a glob of the other group does not count", async () => {
        const h = build({ tasksJson: tasksJsonOf([glob("a", "*.go"), glob("t", "*.ts", "test")]) });
        h.setActiveEditor("/ws/a.ts");
        expect(await h.outcome()).toStrictEqual({ launched: [], rows: [["a"]] });
        h.dispose();
    });

    it("several folders: the globs of the file's folder and of the workspace file count", async () => {
        const folders = [
            { uri: Uri.file("/w/a"), name: "a", index: 0 },
            { uri: Uri.file("/w/b"), name: "b", index: 1 },
        ];
        const files = {
            "/w/a/.diode/tasks.json": tasksJsonOf([glob("in-a", "*.ts")]),
            "/w/b/.diode/tasks.json": tasksJsonOf([glob("in-b", "*.ts")]),
            "/w/x.code-workspace": JSON.stringify({ folders: [], tasks: { tasks: [glob("shared", "*.md")] } }),
        };
        const run = async (file: string): Promise<unknown> => {
            const h = build({ workspace: { file: "/w/x.code-workspace", folders, files } });
            h.setActiveEditor(file);
            const { launched } = await h.outcome();
            h.dispose();
            return launched;
        };
        expect(await run("/w/b/x.ts")).toStrictEqual(["in-b (b)"]);
        expect(await run("/w/b/x.md")).toStrictEqual(["shared"]);
    });

    it("a file outside every folder: a glob of the workspace file does not match it", async () => {
        const h = build({
            workspace: {
                file: "/w/x.code-workspace",
                folders: [{ uri: Uri.file("/w/a"), name: "a", index: 0 }],
                files: {
                    "/w/x.code-workspace": JSON.stringify({
                        folders: [],
                        tasks: { tasks: [glob("shared", "*.md"), glob("make", true)] },
                    }),
                },
            },
        });
        h.setActiveEditor("/other/x.md");
        expect(await h.outcome()).toStrictEqual({ launched: ["make"], rows: [] });
        h.dispose();
    });
});

describe("Run Build Task — tasks of extensions", () => {
    it("the only default of a provider runs [api:Task.group] [api:TaskGroup.isDefault]", async () => {
        const h = build({ tasksJson: tasksJsonOf([task("a", "build")]) }, [
            npm("lint"),
            npm("watch", TaskGroup.Build, false),
            npm("compile", TaskGroup.Build, true),
        ]);
        expect(await h.outcome()).toStrictEqual({ launched: ["compile"], rows: [] });
        h.dispose();
    });

    it("no default: they are in the picker next to the configured ones [api:TaskGroup.Build]", async () => {
        const h = build({ tasksJson: tasksJsonOf([task("a", "build")]) }, [
            npm("compile", TaskGroup.Build),
            npm("test", TaskGroup.Test),
        ]);
        h.answerPicks("npm: compile");
        expect(await h.outcome()).toStrictEqual({ launched: ["compile"], rows: [["a", "npm: compile"]] });
        h.dispose();
    });

    it("a tasks.json entry makes the provider's task the default or gives it a glob", async () => {
        const entry = (script: string, isDefault: unknown) => ({
            type: "npm",
            script,
            group: { kind: "build", isDefault },
        });
        const h = build({ tasksJson: tasksJsonOf([entry("compile", true), entry("docs", "*.md")]) }, [
            npm("compile"),
            npm("docs"),
        ]);
        expect((await h.outcome()).launched).toStrictEqual(["compile"]);
        h.setActiveEditor("/ws/a.md");
        expect((await h.outcome()).launched).toStrictEqual(["compile", "docs"]);
        h.dispose();
    });

    it("several globs match, the provider gave one of the tasks: it runs", async () => {
        const entry = (script: string) => ({ type: "npm", script, group: { kind: "build", isDefault: "*.md" } });
        const h = build({ tasksJson: tasksJsonOf([entry("docs"), entry("gone")]) }, [npm("docs")]);
        h.setActiveEditor("/ws/a.md");
        expect(await h.outcome()).toStrictEqual({ launched: ["docs"], rows: [] });
        h.dispose();
    });

    it("the provider did not give the default task: a message, the picker is not shown", async () => {
        const h = build({
            tasksJson: tasksJsonOf([{ type: "npm", script: "gone", group: { kind: "build", isDefault: true } }]),
        });
        expect(await h.outcome()).toStrictEqual({ launched: [], rows: [] });
        expect(h.notifications.passive()).toMatchObject([
            { severity: "info", message: "Task to execute is undefined" },
        ]);
        h.dispose();
    });
});

describe("Run Test Task", () => {
    it("runs the default of its own group; without one — its picker [api:TaskGroup.Test]", async () => {
        const h = build({ tasksJson: tasksJsonOf([glob("make", true), glob("check", true, "test")]) });
        expect(await h.outcome(runTestTaskAction)).toStrictEqual({ launched: ["check"], rows: [] });
        h.dispose();

        const picker = build({ tasksJson: tasksJsonOf([glob("make", true)]) }, [npm("test", TaskGroup.Test)]);
        picker.answerPicks("npm: test");
        expect(await picker.outcome(runTestTaskAction)).toStrictEqual({ launched: ["test"], rows: [["npm: test"]] });
        expect(picker.picks[0].placeholder).toBe("Select the test task to run");
        picker.dispose();
    });

    it("no test tasks: its own row opens Configure Default Test Task", async () => {
        const h = build({ tasksJson: tasksJsonOf([glob("make", true)]) });
        h.answerPicks(NO_TEST, undefined);
        expect(await h.outcome(runTestTaskAction)).toStrictEqual({ launched: [], rows: [[NO_TEST], ["make"]] });
        expect(h.picks[1].placeholder).toBe("Select the task to be used as the default test task");
        h.dispose();
    });
});

it.each([
    [runBuildTaskAction, "Fetching build tasks..."],
    [runTestTaskAction, "Fetching test tasks..."],
])(
    "the status bar says that tasks are fetched while a provider is slow, not while the picker is open",
    async (action, title) => {
        const h = buildTaskServiceHarness();
        const provided = Promise.withResolvers<ITask[]>();
        h.service.registerTaskProvider({ provideTasks: () => provided.promise }, "npm");
        h.quickPick.mockImplementationOnce(() => {
            expect(h.progress.isBusy()).toBe(false);
            return Promise.resolve(undefined);
        });
        const done = action.run(h.accessor);
        await vi.waitFor(() => {
            expect(h.progress.windowProgress()?.title).toBe(title);
        });
        provided.resolve([]);
        await done;
        expect(h.quickPick).toHaveBeenCalledTimes(1);
        h.dispose();
    },
);
