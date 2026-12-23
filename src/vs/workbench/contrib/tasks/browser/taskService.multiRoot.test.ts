// A `.code-workspace` window: tasks of every folder and of the workspace file, each run in its own folder.

import { describe, expect, it, vi } from "vitest";

import { makeTask } from "../../../../../TestUtils/taskFixtures.ts";
import { buildTaskServiceHarness, tasksJsonOf } from "../../../../../TestUtils/taskServiceHarness.ts";
import { Uri } from "../../../../base/common/uri.ts";
import type { IWorkspaceFolder } from "../../../../platform/workspace/common/iWorkspaceContextService.ts";
import { getBuiltinProblemMatcher } from "../common/problemMatcher.ts";
import type { ITask } from "../common/tasks.ts";

import { CREATE_TASKS_JSON, OPEN_TASKS_JSON } from "./configureTask.ts";
import { configureTaskAction, runTaskAction } from "./taskActions.ts";

const A: IWorkspaceFolder = { uri: Uri.file("/w/a"), name: "a", index: 0 };
const B: IWorkspaceFolder = { uri: Uri.file("/w/b"), name: "backend", index: 1 };
const FILE = "/w/x.code-workspace";
const A_TASKS = "/w/a/.diode/tasks.json";
const B_TASKS = "/w/b/.diode/tasks.json";

const NPM = {
    extensionId: "pub.ext",
    taskType: "npm",
    required: ["script"],
    properties: { script: { type: "string" } },
    when: undefined,
};

function build(
    files: Record<string, string>,
    folders: readonly IWorkspaceFolder[] = [A, B],
    settings: Record<string, unknown> = {},
) {
    const h = buildTaskServiceHarness({ settings, workspace: { file: FILE, folders, files } });
    h.service.registerTaskDefinitions([NPM]);
    const npm = (script: string, folder: IWorkspaceFolder | null): ITask =>
        makeTask({
            label: script,
            extension: { type: "npm", extensionId: "pub.ext", source: "npm" },
            definition: { script },
            command: { name: `npm run ${script}` },
            folder,
        });
    const provide = (...tasks: ITask[]): void => {
        h.service.registerTaskProvider({ provideTasks: () => Promise.resolve(tasks) }, "npm");
    };
    const launched = (): string[] => h.terminals.getInstances().map((i) => i.title);
    const cwds = (): (string | undefined)[] => h.factoryCalls.map((call) => call.cwd);
    /** The command lines the shell was given. */
    const launches = (): (string | undefined)[] => h.factoryCalls.map((call) => call.args?.at(-1));
    /** The rows of the last picker: label and description. */
    const rows = (): (string | undefined)[][] =>
        (h.picks.at(-1)?.items ?? []).map((item) => [item.label, item.description]);
    const start = async (task: ITask): Promise<void> => {
        const count = h.service.getActiveTasks().length;
        void h.service.run(task).catch(() => undefined);
        await vi.waitFor(() => {
            expect(h.service.getActiveTasks()).toHaveLength(count + 1);
        });
    };
    return { ...h, npm, provide, launched, cwds, launches, rows, start };
}

const BUILD = { label: "build", type: "shell", command: "make" };
const workspaceFile = (tasks: Record<string, unknown>): string => JSON.stringify({ folders: [], tasks });

const asGlobal = (task: ITask): ITask => ({ ...task, source: { ...task.source, scope: "global" } }) as ITask;

describe("TaskService — several folders", () => {
    it("the tasks of every folder in order, then of the workspace file; same labels are different tasks", async () => {
        const h = build({
            [A_TASKS]: tasksJsonOf([BUILD]),
            [B_TASKS]: tasksJsonOf([BUILD]),
            [FILE]: workspaceFile({ tasks: [BUILD] }),
        });
        const tasks = await h.service.getWorkspaceTasks();
        expect(tasks.map((t) => [t._label, t.source.kind, t.source.folder?.name])).toStrictEqual([
            ["build", "workspace", "a"],
            ["build", "workspace", "backend"],
            ["build", "workspaceFile", undefined],
        ]);
        expect(new Set(tasks.map((t) => t._id)).size).toBe(3);
        for (const task of tasks) expect(await h.service.getTaskById(task._id)).toStrictEqual(task);
        h.dispose();
    });

    it("an error in one file does not hide the others' tasks; one toast for all files, once per text", async () => {
        const h = build({
            [A_TASKS]: '{ "version": ',
            [B_TASKS]: tasksJsonOf([BUILD]),
            [FILE]: workspaceFile({ tasks: [{ command: "x" }] }),
        });
        expect((await h.service.getWorkspaceTasks()).map((t) => t.source.folder?.name)).toStrictEqual(["backend"]);
        await h.service.getWorkspaceTasks();
        expect(h.logger.warn.mock.calls.map(([m]) => String(m).split("\n")[0])).toStrictEqual([
            "Error: The content of the tasks.json file has syntax errors. Please correct them before executing a task.",
            expect.stringMatching(/ at offset /u),
            "Error: a task must provide a label property. The task will be ignored.",
        ]);
        expect(h.notifications.current()?.message).toBe("There are task errors. See the output for details.");
        expect(h.notifications.queuedCount()).toBe(0);
        h.dispose();
    });

    it("Run Task: rows name the folder or the file, then the detail; the chosen one runs in its folder", async () => {
        const h = build({
            [A_TASKS]: tasksJsonOf([{ ...BUILD, detail: "all of a" }]),
            [B_TASKS]: tasksJsonOf([BUILD, { type: "npm", script: "lint", detail: "eslint" }]),
            [FILE]: workspaceFile({ tasks: [{ ...BUILD, label: "ship" }] }),
        });
        h.quickPick.mockImplementationOnce((options) => {
            h.picks.push(options);
            return Promise.resolve(options.items[1]);
        });
        await runTaskAction.run(h.accessor);
        expect(h.rows().slice(0, 4)).toStrictEqual([
            ["build", "a • all of a"],
            ["build", "backend"],
            ["npm: lint", "backend • eslint"],
            ["ship", "x.code-workspace"],
        ]);
        await vi.waitFor(() => {
            expect(h.launched()).toStrictEqual(["build (backend)"]);
        });
        expect(h.cwds()).toStrictEqual(["/w/b"]);
        h.dispose();
    });

    it("the detail is not shown with task.quickOpen.detail off; a workspace task of an extension names nothing", () => {
        const h = build({}, [A, B], { "task.quickOpen.detail": false });
        expect(h.service.taskEntryBase(makeTask({ label: "a", detail: "D", folder: B }))).toStrictEqual({
            label: "a",
            description: "backend",
        });
        expect(h.service.taskEntryBase(h.npm("x", null))).toStrictEqual({ label: "npm: x" });
        h.dispose();
    });

    it("the same label in two folders runs side by side; restart and terminate touch only their own", async () => {
        const h = build({ [A_TASKS]: tasksJsonOf([BUILD]), [B_TASKS]: tasksJsonOf([BUILD]) });
        const [a, b] = await h.service.getWorkspaceTasks();
        await h.start(a);
        await h.start(b);
        expect(h.launched()).toStrictEqual(["build (a)", "build (backend)"]);
        expect(h.picks).toHaveLength(0);

        h.setFileText(B_TASKS, tasksJsonOf([{ ...BUILD, command: "ninja" }]));
        await h.service.restart(b);
        await vi.waitFor(() => {
            expect(h.service.getActiveTasks()).toHaveLength(2);
        });
        // Restarted in the current form of its own file.
        expect(h.service.getActiveTasks().map((t) => [t.source.folder?.name, t.command.name])).toStrictEqual([
            ["a", "make"],
            ["backend", "ninja"],
        ]);
        await h.service.terminate(b);
        expect(h.service.getActiveTasks().map((t) => t.source.folder?.name)).toStrictEqual(["a"]);
        h.dispose();
    });

    it("a second run asks only about the instances of the same folder's task; Rerun repeats the last one", async () => {
        const h = build({ [A_TASKS]: tasksJsonOf([BUILD]), [B_TASKS]: tasksJsonOf([BUILD]) });
        const [a, b] = await h.service.getWorkspaceTasks();
        await h.start(a);
        await h.start(b);
        void h.service.run(b);
        await vi.waitFor(() => {
            expect(h.rows()).toStrictEqual([["build", "backend"]]);
        });
        // The terminal of the finished task is reused by the rerun.
        h.sessions[1].emitExit(0);
        await h.service.rerun(() => Promise.reject(new Error("unreachable")));
        expect(h.service.getActiveTasks().map((t) => t.source.folder?.name)).toStrictEqual(["a", "backend"]);
        expect(h.launched()).toStrictEqual(["build (a)", "build (backend)"]);
        h.dispose();
    });

    it("inputs and ${workspaceFolder} are of the task's own folder", async () => {
        const file = (value: string): string =>
            JSON.stringify({
                version: "2.0.0",
                tasks: [{ ...BUILD, command: "echo ${workspaceFolder} ${input:x}" }],
                inputs: [{ id: "x", type: "promptString", description: value }],
            });
        const h = build({
            [A_TASKS]: file("of a"),
            [B_TASKS]: file("of b"),
            [FILE]: workspaceFile({
                tasks: [{ ...BUILD, command: "echo ${workspaceFolder:backend} ${input:x}" }],
                inputs: [{ id: "x", type: "promptString", description: "of the file" }],
            }),
        });
        const [, b, own] = await h.service.getWorkspaceTasks();
        h.answerInputs("1", "2", "3", "4");
        await h.start(b);
        await h.start(own);
        await h.start(h.npm("${input:x}", B));
        await h.start(h.npm("p-${input:x}", null));
        expect(h.inputs.map((i) => i.prompt)).toStrictEqual(["of b", "of the file", "of b", "of the file"]);
        expect(h.launches()).toStrictEqual(["echo /w/b 1", "echo /w/b 2", "npm run 3", "npm run p-4"]);
        h.dispose();
    });

    it("a task of the workspace file runs in the first folder; a bare ${workspaceFolder} among several is an error", async () => {
        const files = {
            [FILE]: workspaceFile({
                tasks: [
                    BUILD,
                    { ...BUILD, label: "sub", options: { cwd: "sub" } },
                    { ...BUILD, label: "bad", command: "${workspaceFolder}" },
                ],
            }),
        };
        const h = build(files);
        const [plain, sub, bad] = await h.service.getWorkspaceTasks();
        await h.start(plain);
        await h.start(sub);
        expect(h.launched()).toStrictEqual(["build", "sub"]);
        expect(h.cwds()).toStrictEqual(["/w/a", "/w/a/sub"]);
        await expect(h.service.run(bad)).rejects.toThrow(
            "Variable workspaceFolder can not be resolved in a multi folder workspace. Scope this variable using ':' and a workspace folder name.",
        );
        h.dispose();
        // A single folder leaves no doubt.
        const single = build(files, [A]);
        await single.start((await single.service.getWorkspaceTasks())[2]);
        expect(single.launches()).toStrictEqual(["/w/a"]);
        single.dispose();
    });

    it("a matcher without a location looks in the folder the task runs in, also for a task of no folder", async () => {
        const inline = { pattern: { regexp: "^(.*):(\\d+): (.*)$", file: 1, line: 2, message: 3 } };
        const h = build({
            [FILE]: workspaceFile({
                tasks: [
                    { ...BUILD, problemMatcher: inline },
                    { ...BUILD, label: "go", problemMatcher: "$go" },
                ],
            }),
        });
        const [inlined, go] = await h.service.getWorkspaceTasks();
        await h.start(inlined);
        h.sessions[0].emitLines("x.ts:3: broken");
        h.sessions[0].emitExit(1);
        await vi.waitFor(() => {
            expect(h.markers.read().map((marker) => Uri.parse(marker.resource).fsPath)).toStrictEqual(["/w/a/x.ts"]);
        });
        await h.start(go);
        expect(h.launched()).toStrictEqual(["go"]);
        h.dispose();
    });

    it("a global task of an extension resolves ${workspaceFolder} in the first folder, a workspace one refuses", async () => {
        const h = build({});
        const own = h.npm("${workspaceFolder}", null);
        await expect(h.service.run(own)).rejects.toThrow("multi folder workspace");
        await h.start(asGlobal(own));
        expect(h.launches()).toStrictEqual(["npm run /w/a"]);
        h.dispose();
    });

    it("with one folder the inputs of the file stay the file's; a global task takes the first folder's", async () => {
        const inputs = (description: string) => [{ id: "x", type: "promptString", description }];
        const h = build(
            {
                [A_TASKS]: JSON.stringify({ version: "2.0.0", tasks: [], inputs: inputs("of a") }),
                [FILE]: workspaceFile({
                    tasks: [{ ...BUILD, command: "echo ${input:x}" }],
                    inputs: inputs("of the file"),
                }),
            },
            [A],
        );
        h.answerInputs("1", "2");
        const [own] = await h.service.getWorkspaceTasks();
        await h.start(own);
        await h.start(asGlobal(h.npm("${input:x}", null)));
        expect(h.inputs.map((i) => i.prompt)).toStrictEqual(["of the file", "of a"]);
        expect(h.launches()).toStrictEqual(["echo 1", "npm run 2"]);
        h.dispose();
    });

    it("a searching matcher given ${workspaceFolder} searches the folder the task runs in", async () => {
        const matcher = (fileLocation: unknown) => ({
            fileLocation,
            pattern: { regexp: "^(.*):(\\d+): (.*)$", file: 1, line: 2, message: 3 },
        });
        const list = { include: ["${workspaceFolder}"], exclude: "${workspaceFolder}" };
        const h = build({
            [FILE]: workspaceFile({
                tasks: [
                    { ...BUILD, problemMatcher: matcher("search") },
                    { ...BUILD, label: "list", problemMatcher: matcher(["search", list]) },
                ],
            }),
        });
        for (const task of await h.service.getWorkspaceTasks()) await h.start(task);
        expect(h.launched()).toStrictEqual(["build", "list"]);
        h.dispose();
    });
});

describe("TaskService — a window without folders", () => {
    it("a global task runs; what needs a folder or its tasks.json is refused with the reason", async () => {
        const h = buildTaskServiceHarness({ folder: null });
        const global = (script: string, problemMatchers: ITask["problemMatchers"] = []): ITask =>
            asGlobal(
                makeTask({
                    label: script,
                    extension: { type: "npm", extensionId: "pub.ext", source: "npm" },
                    definition: { script },
                    command: { name: `npm run ${script}` },
                    folder: null,
                    problemMatchers,
                }),
            );
        void h.service.run(global("lint"));
        await vi.waitFor(() => {
            expect(h.terminals.getInstances().map((i) => i.title)).toStrictEqual(["lint"]);
        });
        await expect(h.service.run(global("${input:x}"))).rejects.toThrow(
            "Variable 'x' must be defined in an 'inputs' section of the debug or task configuration.",
        );
        const matcher = { ...getBuiltinProblemMatcher("$go")!, filePrefix: "${workspaceFolder}" };
        await expect(h.service.run(global("build", [matcher]))).rejects.toThrow("Please open a folder");
        h.dispose();
    });
});

describe("TaskService — customized provider tasks of several folders", () => {
    it("an entry customizes the task of its own folder; the file's — the first folder's and tasks of no folder", async () => {
        const h = build({
            [B_TASKS]: tasksJsonOf([{ type: "npm", script: "lint", label: "B lint" }]),
            [FILE]: workspaceFile({ tasks: [{ type: "npm", script: "ship", label: "Ship" }] }),
        });
        h.provide(h.npm("lint", A), h.npm("lint", B), h.npm("ship", A), h.npm("ship", B), h.npm("ship", null));
        expect((await h.service.groupedTasks()).map((t) => [t._label, t.source.folder?.name])).toStrictEqual([
            ["npm: lint", "a"],
            ["B lint", "backend"],
            ["Ship", "a"],
            ["npm: ship", "backend"],
            ["Ship", undefined],
        ]);
        expect(h.logger.warn).not.toHaveBeenCalled();
        h.dispose();
    });

    it("entries of two files for the same definition: each resolves to its own task", async () => {
        const entry = (label: string) => [{ type: "npm", script: "lint", label }];
        const h = build({ [A_TASKS]: tasksJsonOf(entry("in a")), [B_TASKS]: tasksJsonOf(entry("in b")) });
        h.provide(h.npm("lint", A), h.npm("lint", B));
        const { configuring } = await h.service.getWorkspaceConfiguration();
        const resolved = await Promise.all(configuring.map((c) => h.service.resolveConfiguringTask(c)));
        expect(resolved.map((t) => [t?._label, t?.source.folder?.name])).toStrictEqual([
            ["in a", "a"],
            ["in b", "backend"],
        ]);
        h.dispose();
    });

    it("an entry whose folder has no such task is reported, though another folder has it", async () => {
        const h = build({ [B_TASKS]: tasksJsonOf([{ type: "npm", script: "lint" }]) });
        h.provide(h.npm("lint", A));
        expect((await h.service.groupedTasks()).map((t) => t._label)).toStrictEqual(["npm: lint"]);
        expect(h.logger.warn).toHaveBeenCalledTimes(1);
        h.dispose();
    });
});

describe("Configure Task — several folders", () => {
    const pickFolder = "Select workspace folder";

    it("a configured task opens its own file at the entry, also the block of the workspace file", async () => {
        const text = '{\n  "folders": [],\n  "tasks": { "tasks": [\n    { "label": "ship", "command": "x" }\n  ] }\n}';
        const h = build({ [A_TASKS]: tasksJsonOf([BUILD]), [B_TASKS]: tasksJsonOf([BUILD]), [FILE]: text });
        h.quickPick.mockImplementationOnce((options) => Promise.resolve(options.items[1]));
        await configureTaskAction.run(h.accessor);
        expect(h.opened()?.uri.fsPath).toBe(B_TASKS);
        h.answerPicks("ship");
        await configureTaskAction.run(h.accessor);
        expect(h.opened()?.uri.fsPath).toBe(FILE);
        expect(h.opened()?.goToPosition).toHaveBeenCalledWith(3, 4);
        h.dispose();
    });

    it("the file row asks for the folder; cancelling opens nothing", async () => {
        const h = build({ [B_TASKS]: tasksJsonOf([]) });
        h.answerPicks(OPEN_TASKS_JSON, undefined);
        await configureTaskAction.run(h.accessor);
        expect(h.picks.map((p) => p.placeholder).at(-1)).toBe(pickFolder);
        expect(h.openUri).not.toHaveBeenCalled();
        h.answerPicks(OPEN_TASKS_JSON, "backend", "Others");
        await configureTaskAction.run(h.accessor);
        expect(h.opened()?.uri.fsPath).toBe(B_TASKS);
        expect(h.fileText(A_TASKS)).toBeUndefined();
        h.dispose();
    });

    it("no file anywhere — 'Create…'; one folder is not asked about", async () => {
        const h = build({}, [B]);
        h.answerPicks(CREATE_TASKS_JSON, "Others");
        await configureTaskAction.run(h.accessor);
        expect(h.picks.map((p) => p.placeholder)).not.toContain(pickFolder);
        expect(h.fileText(B_TASKS)).toContain('"version": "2.0.0"');
        h.dispose();
    });

    it("a provider task is customized in its folder's file; one of no folder — in the chosen folder's", async () => {
        const h = build({});
        h.provide(h.npm("lint", B), h.npm("ship", null));
        h.answerPicks("npm: lint");
        await configureTaskAction.run(h.accessor);
        expect(h.fileText(B_TASKS)).toContain('"script": "lint"');
        h.answerPicks("npm: ship", "a");
        await configureTaskAction.run(h.accessor);
        expect(h.fileText(A_TASKS)).toContain('"script": "ship"');
        expect((await h.service.groupedTasks()).map((t) => t.config?.source.folder?.name)).toStrictEqual([
            "backend",
            "a",
        ]);
        h.dispose();
    });
});
