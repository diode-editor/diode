// `dependsOn`/`dependsOrder` of tasks.json: what starts, in which order, and what a failure stops.

import { afterEach, describe, expect, it, vi } from "vitest";

import { makeTask } from "../../../../../TestUtils/taskFixtures.ts";
import {
    buildTaskServiceHarness,
    type ITaskServiceHarnessOptions,
    tasksJsonOf,
} from "../../../../../TestUtils/taskServiceHarness.ts";
import { describeTaskEvent } from "../../../../../TestUtils/terminalTaskSystemHarness.ts";
import { settle } from "../../../../../TestUtils/timing.ts";
import { Uri } from "../../../../base/common/uri.ts";
import type { ITask } from "../common/tasks.ts";

import type { ITaskSummary } from "./taskService.ts";

type Entry = Record<string, unknown>;

const NPM = {
    extensionId: "pub.ext",
    taskType: "npm",
    required: ["script"],
    properties: { script: { type: "string" } },
    when: undefined,
};
const WATCH = {
    label: "watch",
    command: "watch",
    isBackground: true,
    problemMatcher: {
        owner: "w",
        pattern: { regexp: "^(.*):(\\d+) (.*)$", file: 1, line: 2, message: 3 },
        background: { beginsPattern: "^begin$", endsPattern: "^end$" },
    },
};

const cleanups: (() => void)[] = [];
afterEach(() => {
    for (const cleanup of cleanups.splice(0)) cleanup();
});

/** Tasks without a `command` key run `run <label>`; `null` leaves the command out. */
function build(entries: readonly Entry[], options: ITaskServiceHarnessOptions = {}, inputs?: readonly Entry[]) {
    const tasks = entries.map(({ command, ...entry }) => ({
        ...entry,
        ...(command === null ? {} : { type: "shell", command: command ?? `run ${String(entry.label)}` }),
    }));
    const h = buildTaskServiceHarness({
        tasksJson: JSON.stringify({ version: "2.0.0", tasks, inputs }),
        ...options,
    });
    h.service.registerTaskDefinitions([NPM]);
    const events: string[] = [];
    h.service.onDidStateChange((event) => {
        if (event.kind !== "changed") events.push(describeTaskEvent(event));
    });
    cleanups.push(() => {
        h.dispose();
    });
    /** Command lines in the order of start, reused terminals included. */
    const started: string[] = [];
    const originalCreate = h.terminals.createInstance.bind(h.terminals);
    vi.spyOn(h.terminals, "createInstance").mockImplementation((o) => {
        started.push(String(o?.shellArgs?.at(-1)));
        return originalCreate(o);
    });
    const originalRelaunch = h.terminals.relaunchInstance.bind(h.terminals);
    vi.spyOn(h.terminals, "relaunchInstance").mockImplementation((id, o) => {
        started.push(String(o?.shellArgs?.at(-1)));
        return originalRelaunch(id, o);
    });
    const taskOf = async (label: string): Promise<ITask> => {
        const found = (await h.service.groupedTasks()).find((task) => task._label === label);
        if (found === undefined) throw new Error(`no task ${label}`);
        return found;
    };
    const run = async (label: string): Promise<{ outcome: Promise<ITaskSummary | undefined> }> => {
        const outcome = h.service.run(await taskOf(label));
        outcome.catch(() => undefined);
        await settle(0);
        return { outcome };
    };
    const running = (): string[] => h.service.getActiveTasks().map((task) => task._label);
    const exit = async (label: string, code: number): Promise<void> => {
        const title = h.terminals.getInstances().findLast((instance) => instance.title === label);
        if (title === undefined) throw new Error(`no terminal of ${label}`);
        h.sessions[h.terminals.getInstances().indexOf(title)].emitExit(code);
        await settle(0);
    };
    const feed = async (label: string, line: string): Promise<void> => {
        const index = h.terminals.getInstances().findIndex((instance) => instance.title === label);
        h.sessions[index].emitLines(line);
        await settle(0);
    };
    const errors = (): string[] => h.logger.error.mock.calls.map(([message]) => String(message));
    return { ...h, events, started, taskOf, run, running, exit, feed, errors };
}

describe("TaskService — dependsOn in parallel", () => {
    it("all dependencies start at once; the command runs after the last of them", async () => {
        const h = build([{ label: "a" }, { label: "b" }, { label: "all", dependsOn: ["a", "b"] }]);
        const { outcome } = await h.run("all");
        expect(h.started).toStrictEqual(["run a", "run b"]);
        expect(h.running()).toStrictEqual(["all", "a", "b"]);
        await h.exit("a", 0);
        expect(h.started).toHaveLength(2);
        await h.exit("b", 0);
        expect(h.started).toStrictEqual(["run a", "run b", "run all"]);
        expect(h.running()).toStrictEqual(["all"]);
        h.sessions.find((session) => session.relaunches.length > 0)?.emitExit(3);
        await expect(outcome).resolves.toStrictEqual({ exitCode: 3 });
        expect(h.running()).toStrictEqual([]);
        expect(h.contextKeys.get("taskRunning")).toBe(false);
    });

    it("a failed dependency: its exit code is the task's, the command does not run, the other one is not stopped", async () => {
        const h = build([{ label: "a" }, { label: "b" }, { label: "all", dependsOn: ["a", "b"] }]);
        const { outcome } = await h.run("all");
        await h.exit("a", 2);
        expect(h.running()).toStrictEqual(["all", "b"]);
        await h.exit("b", 0);
        await expect(outcome).resolves.toStrictEqual({ exitCode: 2 });
        expect(h.started).toHaveLength(2);
        expect(h.events.at(-1)).toBe("end:all:undefined");
    });

    it("the failure of a later dependency counts as well", async () => {
        const h = build([{ label: "a" }, { label: "b" }, { label: "all", dependsOn: ["a", "b"] }]);
        const { outcome } = await h.run("all");
        await h.exit("a", 0);
        await h.exit("b", 2);
        await expect(outcome).resolves.toStrictEqual({ exitCode: 2 });
        expect(h.started).toHaveLength(2);
    });

    it("a composite task: no terminal of its own; DependsOnStarted per dependency, End after them", async () => {
        const h = build([{ label: "a" }, { label: "b" }, { label: "all", command: null, dependsOn: ["a", "b"] }]);
        const { outcome } = await h.run("all");
        expect(h.contextKeys.get("taskRunning")).toBe(true);
        expect(h.events.filter((event) => event.includes(":all"))).toStrictEqual([
            "dependsOnStarted:all",
            "dependsOnStarted:all",
        ]);
        await h.exit("a", 0);
        await h.exit("b", 0);
        await expect(outcome).resolves.toStrictEqual({ exitCode: 0 });
        expect(h.started).toStrictEqual(["run a", "run b"]);
        expect(h.events.at(-1)).toBe("end:all:undefined");
        expect(h.contextKeys.get("taskRunning")).toBe(false);
    });

    it("a dependency of two branches runs once", async () => {
        const h = build([
            { label: "base" },
            { label: "left", dependsOn: ["base"] },
            { label: "right", dependsOn: ["base"] },
            { label: "top", dependsOn: ["left", "right"] },
        ]);
        await h.run("top");
        expect(h.started).toStrictEqual(["run base"]);
        await h.exit("base", 0);
        expect([...h.started].sort()).toStrictEqual(["run base", "run left", "run right"]);
        expect(h.running()).toStrictEqual(["top", "left", "right"]);
    });

    it("a dependency that cannot start: one toast, the task does not run", async () => {
        const h = build([
            { label: "a", command: "echo ${file}" },
            { label: "b" },
            { label: "all", dependsOn: ["a", "b"] },
        ]);
        const { outcome } = await h.run("all");
        await expect(outcome).rejects.toThrow("Variable ${file} can not be resolved. Please open an editor.");
        expect(h.notifications.passive()).toHaveLength(1);
        expect(h.running()).toStrictEqual(["b"]);
    });

    it("a dependency that cannot start while the next one is looked up: the run fails, no unhandled rejection", async () => {
        const h = build([
            { label: "a", command: "echo ${file}" },
            { label: "all", dependsOn: ["a", "npm: lint"] },
        ]);
        const all = await h.taskOf("all");
        const lookup = Promise.withResolvers<ITask[]>();
        h.service.registerTaskProvider({ provideTasks: () => lookup.promise }, "npm");
        const unhandled = vi.fn();
        process.on("unhandledRejection", unhandled);
        try {
            const outcome = h.service.run(all);
            outcome.catch(() => undefined);
            await settle(10);
            expect(unhandled).not.toHaveBeenCalled();
            lookup.resolve([]);
            await expect(outcome).rejects.toThrow("Variable ${file} can not be resolved. Please open an editor.");
        } finally {
            process.off("unhandledRejection", unhandled);
        }
    });
});

describe("TaskService — dependsOrder: sequence", () => {
    const SEQUENCE = { label: "all", command: null, dependsOn: ["a", "b"], dependsOrder: "sequence" };

    it("one after another", async () => {
        const h = build([{ label: "a" }, { label: "b" }, SEQUENCE]);
        const { outcome } = await h.run("all");
        expect(h.started).toStrictEqual(["run a"]);
        await h.exit("a", 0);
        expect(h.started).toStrictEqual(["run a", "run b"]);
        h.sessions[0].emitExit(0);
        await expect(outcome).resolves.toStrictEqual({ exitCode: 0 });
    });

    it("a failure ends the chain with its code", async () => {
        const h = build([{ label: "a" }, { label: "b" }, SEQUENCE]);
        const { outcome } = await h.run("all");
        await h.exit("a", 1);
        await expect(outcome).resolves.toStrictEqual({ exitCode: 1 });
        expect(h.started).toStrictEqual(["run a"]);
    });

    it("a closed terminal of a dependency ends the chain without a code", async () => {
        const h = build([{ label: "a" }, { label: "b" }, SEQUENCE]);
        const { outcome } = await h.run("all");
        await h.service.terminateAll();
        await expect(outcome).resolves.toStrictEqual({ exitCode: undefined });
        expect(h.started).toStrictEqual(["run a"]);
    });
});

describe("TaskService — cycles and missing dependencies", () => {
    const CYCLE = (label: string): string => `There is a dependency cycle. See task "${label}".`;

    it("a cycle: the message in the Tasks output, which is shown; nothing on the cycle runs", async () => {
        const h = build([
            { label: "a", dependsOn: ["b"] },
            { label: "b", dependsOn: ["a"] },
        ]);
        const openView = vi.spyOn(h.views.service, "openView");
        const { outcome } = await h.run("a");
        await expect(outcome).resolves.toStrictEqual({ exitCode: undefined });
        expect(h.errors()).toStrictEqual([CYCLE("a")]);
        expect(openView).toHaveBeenCalledWith("workbench.panel.output", false, false);
        expect(h.output.showChannel).toHaveBeenCalledWith("tasks");
        expect(h.started).toStrictEqual([]);
        expect(h.running()).toStrictEqual([]);
    });

    it("a definition without a required property names no task", async () => {
        const h = build([{ label: "a" }, { label: "all", dependsOn: [{ type: "multi" }, "a"] }]);
        const properties = { targets: { type: "array" } };
        h.service.registerTaskDefinitions([{ ...NPM, taskType: "multi", required: ["targets"], properties }]);
        await h.run("all");
        expect(h.errors()).toStrictEqual([
            expect.stringContaining(`Couldn't resolve dependent task '{"type":"multi"}' in workspace folder`),
        ]);
        expect(h.started).toStrictEqual(["run a"]);
    });

    it("a task that depends on itself", async () => {
        const h = build([{ label: "a", dependsOn: "a" }]);
        const { outcome } = await h.run("a");
        await expect(outcome).resolves.toStrictEqual({ exitCode: undefined });
        expect(h.errors()).toStrictEqual([CYCLE("a")]);
    });

    it("two parallel dependencies on each other do not wait forever", async () => {
        const h = build([
            { label: "x", dependsOn: ["y"] },
            { label: "y", dependsOn: ["x"] },
            { label: "all", command: null, dependsOn: ["x", "y"] },
        ]);
        const { outcome } = await h.run("all");
        await expect(outcome).resolves.toStrictEqual({ exitCode: undefined });
        expect(h.errors()).toHaveLength(1);
        expect(h.running()).toStrictEqual([]);
    });

    it("not found: the message with the folder, the output is shown; the rest runs without it", async () => {
        const h = build([
            { label: "a" },
            { label: "all", dependsOn: ["nope", { type: "npm", script: "gone" }, { type: "npm" }, "a"] },
        ]);
        await h.run("all");
        const folder = "in workspace folder 'file:///ws'";
        expect(h.errors()).toStrictEqual([
            `Couldn't resolve dependent task 'nope' ${folder}`,
            `Couldn't resolve dependent task '{"type":"npm","script":"gone"}' ${folder}`,
            `Couldn't resolve dependent task '{"type":"npm"}' ${folder}`,
        ]);
        expect(h.output.showChannel).toHaveBeenCalledWith("tasks");
        expect(h.started).toStrictEqual(["run a"]);
        await h.exit("a", 0);
        expect(h.started).toStrictEqual(["run a", "run all"]);
    });
});

describe("TaskService — a dependency that already runs", () => {
    it("is waited for, not started again; no DependsOnStarted", async () => {
        const h = build([{ label: "a" }, { label: "all", dependsOn: "a" }]);
        await h.run("a");
        await h.run("all");
        expect(h.started).toStrictEqual(["run a"]);
        expect(h.events).not.toContain("dependsOnStarted:all");
        await h.exit("a", 0);
        expect(h.started).toStrictEqual(["run a", "run all"]);
    });

    it("one that waits for its own dependencies is waited for too", async () => {
        const h = build([{ label: "a" }, { label: "mid", dependsOn: "a" }, { label: "all", dependsOn: "mid" }]);
        await h.run("mid");
        await h.run("all");
        await h.exit("a", 0);
        expect(h.started).toStrictEqual(["run a", "run mid"]);
        expect(h.running()).toStrictEqual(["all", "mid"]);
    });

    it("a composite one is waited for, not run beside itself", async () => {
        const h = build([
            { label: "a" },
            { label: "mid", command: null, dependsOn: "a" },
            { label: "all", dependsOn: "mid" },
        ]);
        await h.run("mid");
        await h.run("all");
        await h.exit("a", 0);
        expect(h.events.filter((event) => event.includes(":mid"))).toStrictEqual([
            "dependsOnStarted:mid",
            "end:mid:undefined",
        ]);
        expect(h.started).toStrictEqual(["run a", "run all"]);
    });
});

describe("TaskService — a background dependency", () => {
    const TASKS = [WATCH, { label: "all", dependsOn: ["watch"] }];

    it("is ready at the end of its first cycle and goes on running", async () => {
        const h = build(TASKS);
        await h.run("all");
        await h.feed("watch", "begin");
        expect(h.started).toStrictEqual(["watch"]);
        await h.feed("watch", "end");
        expect(h.started).toStrictEqual(["watch", "run all"]);
        expect(h.running()).toStrictEqual(["watch", "all"]);
    });

    it("already running: between cycles it is ready at once, inside one or before the first it is waited for", async () => {
        const h = build(TASKS);
        await h.run("watch");
        await h.run("all");
        expect(h.started).toStrictEqual(["watch"]);
        await h.feed("watch", "begin");
        await h.feed("watch", "end");
        expect(h.started).toStrictEqual(["watch", "run all"]);
        await h.exit("all", 0);

        await h.run("all");
        expect(h.started).toStrictEqual(["watch", "run all", "run all"]);
        await h.exit("all", 0);

        await h.feed("watch", "begin");
        await h.run("all");
        expect(h.started).toHaveLength(3);
        await h.feed("watch", "end");
        expect(h.started).toHaveLength(4);
    });

    it("the cycle of another watcher does not count", async () => {
        const h = build([...TASKS, { ...WATCH, label: "other", command: "other" }]);
        await h.run("other");
        await h.run("all");
        await h.feed("other", "begin");
        await h.feed("other", "end");
        expect(h.started).toStrictEqual(["other", "watch"]);
    });

    it("that waits for its own dependencies is ready at the end of its first cycle too", async () => {
        const h = build([{ label: "a" }, { ...WATCH, dependsOn: "a" }, { label: "all", dependsOn: ["watch"] }]);
        await h.run("all");
        await h.exit("a", 0);
        expect(h.started).toStrictEqual(["run a", "watch"]);
        await h.feed("watch", "begin");
        await h.feed("watch", "end");
        expect(h.started).toStrictEqual(["run a", "watch", "run all"]);
    });

    it("that ends before a cycle, or has no background matcher, is ready at its end", async () => {
        const failed = build(TASKS);
        const { outcome } = await failed.run("all");
        await failed.exit("watch", 127);
        await expect(outcome).resolves.toStrictEqual({ exitCode: 127 });

        const plain = build([
            { label: "server", isBackground: true },
            { label: "all", dependsOn: ["server"] },
        ]);
        await plain.run("all");
        expect(plain.started).toStrictEqual(["run server"]);
        await plain.exit("server", 0);
        expect(plain.started).toStrictEqual(["run server", "run all"]);
    });
});

describe("TaskService — where a dependency is looked up", () => {
    const provided = (script: string, folder?: { uri: Uri; name: string; index: number } | null): ITask =>
        makeTask({
            label: script,
            extension: { type: "npm", extensionId: "pub.ext", source: "npm" },
            definition: { script },
            command: { name: `npm run ${script}` },
            ...(folder === undefined ? {} : { folder }),
        });

    it("a provider task by label and by definition; the providers are not asked for a tasks.json one", async () => {
        const h = build([
            { label: "a" },
            { label: "own", dependsOn: "a" },
            { label: "all", dependsOn: ["npm: lint", { type: "npm", script: "test" }] },
        ]);
        const provideTasks = vi.fn(() => Promise.resolve([provided("lint"), provided("test")]));
        h.service.registerTaskProvider({ provideTasks }, "npm");
        const own = await h.taskOf("own");
        const all = await h.taskOf("all");
        provideTasks.mockClear();
        void h.service.run(own);
        await settle(0);
        expect(h.started).toStrictEqual(["run a"]);
        expect(provideTasks).not.toHaveBeenCalled();
        void h.service.run(all);
        await settle(0);
        expect(h.started).toStrictEqual(["run a", "npm run lint", "npm run test"]);
    });

    it("an entry that customizes a provider task, by its label and by the definition: with its options and dependencies", async () => {
        const entry = { label: "Lint", script: "lint", options: { env: { CI: "1" } }, dependsOn: "a" };
        const tasksJson = tasksJsonOf([
            { label: "Test", type: "npm", script: "test" },
            { ...entry, type: "npm" },
            { label: "a", type: "shell", command: "run a" },
            { label: "byLabel", dependsOn: "Lint" },
            { label: "byDefinition", dependsOn: { type: "npm", script: "lint" } },
        ]);
        for (const label of ["byLabel", "byDefinition"]) {
            const h = build([], { tasksJson });
            const tasks = [provided("test"), provided("lint")];
            h.service.registerTaskProvider({ provideTasks: () => Promise.resolve(tasks) }, "npm");
            await h.run(label);
            expect(h.started).toStrictEqual(["run a"]);
            await h.exit("a", 0);
            expect(h.started).toStrictEqual(["run a", "npm run lint"]);
            expect(h.sessions[0].relaunches.at(-1)?.env).toStrictEqual({ CI: "1" });
        }
    });

    it("several folders: a dependency is of the file it is written in", async () => {
        const A = { uri: Uri.file("/w/a"), name: "a", index: 0 };
        const B = { uri: Uri.file("/w/b"), name: "b", index: 1 };
        const file = (name: string): string =>
            tasksJsonOf([
                { label: "build", type: "shell", command: `build ${name}` },
                { label: `all-${name}`, dependsOn: ["build", "npm: test", "npm: global", "only-a"] },
                ...(name === "a" ? [{ label: "only-a", type: "shell", command: "x" }] : []),
            ]);
        const h = build([], {
            workspace: {
                file: "/w/x.code-workspace",
                folders: [A, B],
                files: {
                    "/w/a/.diode/tasks.json": file("a"),
                    "/w/b/.diode/tasks.json": file("b"),
                    "/w/x.code-workspace": JSON.stringify({ folders: [], tasks: JSON.parse(file("file")) as unknown }),
                },
            },
        });
        const tasks = [provided("test", A), provided("test", B), provided("global", null)];
        h.service.registerTaskProvider({ provideTasks: () => Promise.resolve(tasks) }, "npm");
        await h.run("all-b");
        expect(h.started).toStrictEqual(["build b", "npm run test", "npm run global"]);
        expect(h.factoryCalls.map(({ cwd }) => cwd)).toStrictEqual(["/w/b", "/w/b", "/w/a"]);
        await h.run("all-file");
        expect(h.started.slice(3)).toStrictEqual(["build file"]);
        expect(h.errors()).toStrictEqual([
            "Couldn't resolve dependent task 'only-a' in workspace folder 'file:///w/b'",
            "Couldn't resolve dependent task 'npm: test' in workspace folder 'file:///w/x.code-workspace'",
            "Couldn't resolve dependent task 'only-a' in workspace folder 'file:///w/x.code-workspace'",
        ]);
    });
});

describe("TaskService — inputs of a task and its dependencies", () => {
    const NAME = { id: "name", type: "promptString", description: "Name" };

    it("an input used by several tasks is asked once per run, for parallel ones too", async () => {
        const h = build(
            [
                { label: "a", command: "a ${input:name}" },
                { label: "b", command: "b ${input:name}" },
                { label: "all", command: "all ${input:name}", dependsOn: ["a", "b"] },
            ],
            {},
            [NAME],
        );
        h.answerInputs("Ann", "Bob");
        await h.run("all");
        await h.exit("a", 0);
        await h.exit("b", 0);
        expect(h.started).toStrictEqual(["a Ann", "b Ann", "all Ann"]);
        expect(h.inputs).toHaveLength(1);

        h.sessions.find((session) => session.relaunches.length > 0)?.emitExit(0);
        await settle(0);
        await h.run("all");
        expect(h.inputs).toHaveLength(2);
        expect(h.started.slice(3)).toStrictEqual(["a Bob", "b Bob"]);
    });

    it("a dependency that asks for nothing does not wait for the input of another", async () => {
        const h = build(
            [{ label: "a", command: "a ${input:name}" }, { label: "b" }, { label: "all", dependsOn: ["a", "b"] }],
            {},
            [NAME],
        );
        const typed = Promise.withResolvers<string>();
        vi.spyOn(h.quickInput, "input").mockReturnValue(typed.promise);
        await h.run("all");
        expect(h.started).toStrictEqual(["run b"]);
        typed.resolve("Ann");
        await settle(0);
        expect(h.started).toStrictEqual(["run b", "a Ann"]);
    });

    it("the same input id in the files of two folders is two inputs", async () => {
        const folders = ["a", "b"].map((name, index) => ({ uri: Uri.file(`/w/${name}`), name, index }));
        const file = (name: string): string =>
            JSON.stringify({
                version: "2.0.0",
                tasks: [
                    { label: `build-${name}`, type: "shell", command: "build ${input:name}" },
                    { label: `all-${name}`, dependsOn: [`build-${name}`, "npm: global"] },
                ],
                inputs: [{ ...NAME, description: `Name of ${name}` }],
            });
        const files = { "/w/b/.diode/tasks.json": file("b") };
        const workspace = { file: "/w/x.code-workspace", folders, files };
        const h = build([], { tasksJson: file("a"), workspace });
        // A global task takes the inputs of the first folder.
        const task = makeTask({
            label: "global",
            extension: { type: "npm", extensionId: "pub.ext", source: "npm" },
            command: { name: "global ${input:name}" },
            folder: null,
        });
        const global: ITask = { ...task, source: { ...task.source, scope: "global" } as ITask["source"] };
        h.service.registerTaskProvider({ provideTasks: () => Promise.resolve([global]) }, "npm");
        h.answerInputs("Bob", "Ann");
        await h.run("all-b");
        expect(h.inputs).toHaveLength(2);
        expect(h.started).toStrictEqual(["build Bob", "global Ann"]);
    });

    it("a cancelled input is a success without a run, as upstream; End for the task itself", async () => {
        const h = build(
            [
                { label: "a", command: "a ${input:name}" },
                { label: "all", command: "all ${input:name}", dependsOn: "a" },
            ],
            {},
            [NAME],
        );
        h.answerInputs(undefined, undefined);
        const { outcome } = await h.run("all");
        await expect(outcome).resolves.toStrictEqual({ exitCode: 0 });
        expect(h.inputs).toHaveLength(2);
        expect(h.started).toStrictEqual([]);
        expect(h.events).toStrictEqual(["dependsOnStarted:all", "end:all:undefined"]);
    });
});

describe("TaskService — running, rerunning and stopping a task with dependencies", () => {
    it("a second run while it waits: its instancePolicy; it has no terminal to stop, so no restart, as upstream", async () => {
        const policy = { instancePolicy: "terminateNewest" };
        const h = build([{ label: "a" }, { label: "all", dependsOn: "a", runOptions: policy }]);
        await h.run("all");
        await h.run("all");
        expect(h.notifications.passive()).toMatchObject([
            { severity: "warn", message: "Failed to terminate and restart task all" },
        ]);
        expect(await h.service.terminate(await h.taskOf("all"))).toBe(false);
        expect(h.started).toStrictEqual(["run a"]);
        await h.exit("a", 0);
        expect(h.started).toStrictEqual(["run a", "run all"]);
    });

    it("a composite one runs again beside itself: no prompt, the running dependency is shared", async () => {
        const h = build([{ label: "a" }, { label: "all", command: null, dependsOn: "a" }]);
        const first = await h.run("all");
        const second = await h.run("all");
        expect(h.picks).toHaveLength(0);
        expect(h.started).toStrictEqual(["run a"]);
        await h.exit("a", 0);
        await expect(first.outcome).resolves.toStrictEqual({ exitCode: 0 });
        await expect(second.outcome).resolves.toStrictEqual({ exitCode: 0 });
        expect(h.running()).toStrictEqual([]);
    });

    it("the end of one copy of a composite task leaves the other one running", async () => {
        const h = build([
            { label: "a" },
            { label: "b" },
            { label: "all", command: null, dependsOn: ["a", "b"], dependsOrder: "sequence" },
        ]);
        const first = await h.run("all");
        await h.exit("a", 0);
        await h.run("all");
        await h.exit("b", 0);
        await expect(first.outcome).resolves.toStrictEqual({ exitCode: 0 });
        expect(h.running()).toStrictEqual(["all", "a"]);
    });

    it("Rerun Last Task does not repeat a run whose input was cancelled", async () => {
        const h = build([{ label: "a", command: "a ${input:name}" }], {}, [
            { id: "name", type: "promptString", description: "Name" },
        ]);
        const openRunTask = vi.fn(() => Promise.resolve());
        h.answerInputs(undefined, "Ann");
        await h.run("a");
        await h.service.rerun(openRunTask);
        expect(openRunTask).toHaveBeenCalledTimes(1);
        expect(h.started).toStrictEqual([]);
    });

    it("Rerun Last Task repeats the whole tree, with the same variables without reevaluateOnRerun", async () => {
        const h = build(
            [
                { label: "a", command: "a ${input:name}" },
                { label: "all", command: null, dependsOn: "a", runOptions: { reevaluateOnRerun: false } },
            ],
            {},
            [{ id: "name", type: "promptString", description: "Name" }],
        );
        const openRunTask = vi.fn(() => Promise.resolve());
        h.answerInputs("Ann", "Bob");
        await h.run("all");
        await h.exit("a", 0);
        await h.service.rerun(openRunTask);
        await settle(0);
        expect(h.started).toStrictEqual(["a Ann", "a Ann"]);
        expect(h.inputs).toHaveLength(1);
        expect(openRunTask).not.toHaveBeenCalled();
    });

    it("Rerun Last Task: a dependency that fails to start is a toast", async () => {
        const h = build([
            { label: "a", command: "echo ${file}" },
            { label: "all", dependsOn: "a" },
        ]);
        h.setActiveEditor("/ws/x.ts");
        await h.run("all");
        await h.exit("a", 1);
        h.setActiveEditor(null);
        await h.service.rerun(() => Promise.reject(new Error("unreachable")));
        await settle(0);
        expect(h.running()).toStrictEqual([]);
        expect(h.contextKeys.get("taskRunning")).toBe(false);
        expect(h.notifications.passive().map(({ message }) => message)).toStrictEqual([
            "Variable ${file} can not be resolved. Please open an editor.",
        ]);
    });
});
