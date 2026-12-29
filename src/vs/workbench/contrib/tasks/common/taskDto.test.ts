import { describe, expect, it, vi } from "vitest";

import { makeTask, TASK_FOLDER } from "../../../../../TestUtils/taskFixtures.ts";
import { Uri } from "../../../../base/common/uri.ts";
import type { ITaskDefinitionSchema } from "../../../api/common/taskIdentity.ts";
import type { IWireTask } from "../../../api/common/taskWireTypes.ts";

import { getBuiltinProblemMatcher } from "./problemMatcher.ts";
import { type ITaskFromWireContext, taskFromWire, taskToWire } from "./taskDto.ts";
import { DEFAULT_PRESENTATION, DEFAULT_RUN_OPTIONS, workspaceFileTaskSource } from "./tasks.ts";

const other = { uri: Uri.file("/other"), name: "other", index: 1 };
const schema: ITaskDefinitionSchema = {
    extensionId: "pub.ext",
    taskType: "demo",
    required: ["target"],
    properties: { target: { type: "string" } },
    when: undefined,
};

function context(overrides: Partial<ITaskFromWireContext> = {}): ITaskFromWireContext {
    return {
        folders: [TASK_FOLDER, other],
        isWorkspace: false,
        schemaOf: (type) => (type === "demo" ? schema : undefined),
        report: () => undefined,
        ...overrides,
    };
}

const wire = (overrides: Partial<IWireTask> = {}): IWireTask => ({
    name: "build",
    execution: { commandLine: "make" },
    definition: { type: "demo", target: "a", extra: 1 },
    isBackground: false,
    source: { label: "demo", extensionId: "pub.ext", scope: 2 },
    problemMatchers: [],
    hasDefinedMatchers: false,
    ...overrides,
});

describe("taskFromWire", () => {
    it("provider task: id by the definition key from the schema, label 'source: name', first folder", () => {
        const task = taskFromWire(wire(), context());
        expect(task).toStrictEqual({
            _id: "pub.ext.target,a,type,demo,",
            _label: "demo: build",
            name: "build",
            type: "demo",
            source: { kind: "extension", label: "demo", extensionId: "pub.ext", scope: "folder", folder: TASK_FOLDER },
            definition: { type: "demo", target: "a", _key: "target,a,type,demo," },
            command: { runtime: "shell", name: "make", args: [], presentation: DEFAULT_PRESENTATION },
            isBackground: false,
            problemMatchers: [],
            hasDefinedMatchers: false,
            runOptions: DEFAULT_RUN_OPTIONS,
        });
    });

    it("no execution — no task", () => {
        expect(taskFromWire(wire({ execution: undefined }), context())).toBeUndefined();
    });

    it("a `.code-workspace` window: Workspace and no scope are the workspace's own, a folder task keeps its folder [api:Task.scope]", () => {
        const inWorkspace = context({ isWorkspace: true });
        const own = taskFromWire(wire(), inWorkspace);
        expect(own?.source).toStrictEqual({
            kind: "extension",
            label: "demo",
            extensionId: "pub.ext",
            scope: "workspace",
            folder: undefined,
        });
        expect(taskToWire(own!).source.scope).toBe(2);
        const scoped = (scope: IWireTask["source"]["scope"]) =>
            taskFromWire(wire({ source: { label: "s", extensionId: "e", scope } }), inWorkspace);
        expect(scoped(1)?.source).toMatchObject({ scope: "global", folder: undefined });
        expect(scoped({ folder: "/other" })?.source).toMatchObject({ scope: "folder", folder: other });
        // One definition in two folders: two tasks.
        expect(scoped({ folder: "/other" })?._id).not.toBe(scoped({ folder: "/ws" })?._id);
        // A process gets `${workspaceFolder}` only where there is one.
        const process = (scope: IWireTask["source"]["scope"]) =>
            taskFromWire(
                wire({
                    source: { label: "s", extensionId: "e", scope },
                    execution: { process: "node", args: [], options: { env: { A: "1" } } },
                }),
                inWorkspace,
            )?.command.options;
        expect(process(2)).toStrictEqual({ env: { A: "1" } });
        expect(process(1)).toStrictEqual({ cwd: "${workspaceFolder}", env: { A: "1" } });
        expect(process({ folder: "/other" })).toStrictEqual({ cwd: "${workspaceFolder}", env: { A: "1" } });
    });

    it("scope: global — no folder; workspace without folders — global; folder — by path, unknown one — no folder", () => {
        expect(
            taskFromWire(wire({ source: { label: "s", extensionId: "e", scope: 1 } }), context())?.source,
        ).toMatchObject({
            scope: "global",
            folder: undefined,
        });
        expect(taskFromWire(wire(), context({ folders: [] }))?.source).toMatchObject({
            scope: "global",
            folder: undefined,
        });
        expect(
            taskFromWire(wire({ source: { label: "s", extensionId: "e", scope: { folder: "/other" } } }), context())
                ?.source,
        ).toMatchObject({
            kind: "extension",
            scope: "folder",
            folder: other,
        });
        expect(
            taskFromWire(wire({ source: { label: "s", extensionId: "e", scope: { folder: "/nope" } } }), context())
                ?.source,
        ).toMatchObject({
            scope: "folder",
            folder: undefined,
        });
    });

    it("definition fails the schema — 'execute only', with a random key and a message", () => {
        const report = vi.fn();
        const task = taskFromWire(
            wire({ definition: { type: "demo" } }),
            context({ schemaOf: () => ({ ...schema, properties: { target: { type: "object" } } }), report }),
        );
        expect(task?.definition.type).toBe("$executeOnly");
        expect(task?.definition._key).toMatch(/^[0-9a-f-]{36}$/u);
        expect(task?.type).toBe("$executeOnly");
        expect(report).toHaveBeenCalledTimes(1);
    });

    it("process: args, default cwd ${workspaceFolder}, env", () => {
        expect(
            taskFromWire(wire({ execution: { process: "node", args: ["a"], options: { env: { A: "1" } } } }), context())
                ?.command,
        ).toStrictEqual({
            runtime: "process",
            name: "node",
            args: ["a"],
            options: { cwd: "${workspaceFolder}", env: { A: "1" } },
            presentation: DEFAULT_PRESENTATION,
        });
        expect(
            taskFromWire(wire({ execution: { process: "node", args: [], options: { cwd: "/c" } } }), context())?.command
                .options,
        ).toStrictEqual({
            cwd: "/c",
        });
    });

    it("shell command: quoting rules as numbers; options.shell only with an executable", () => {
        const command = taskFromWire(
            wire({
                execution: {
                    command: { value: "my cmd", quoting: 3 },
                    args: ["a", { value: "b", quoting: 1 }, { value: "c", quoting: 9 }],
                    options: {
                        cwd: "/c",
                        env: { A: "1" },
                        executable: "/bin/zsh",
                        shellArgs: ["-l"],
                        shellQuoting: { strong: "'" },
                    },
                },
            }),
            context(),
        )?.command;
        expect(command).toStrictEqual({
            runtime: "shell",
            name: { value: "my cmd", quoting: "weak" },
            args: ["a", { value: "b", quoting: "escape" }, { value: "c", quoting: "strong" }],
            options: {
                cwd: "/c",
                env: { A: "1" },
                shell: { executable: "/bin/zsh", args: ["-l"], quoting: { strong: "'" } },
            },
            presentation: DEFAULT_PRESENTATION,
        });
        expect(
            taskFromWire(wire({ execution: { command: "c", options: { shellArgs: ["-l"] } } }), context())?.command
                .options,
        ).toStrictEqual({});
        expect(
            taskFromWire(wire({ execution: { command: "c", options: { executable: "sh" } } }), context())?.command
                .options,
        ).toStrictEqual({
            shell: { executable: "sh" },
        });
        expect(taskFromWire(wire({ execution: {} }), context())?.command.name).toBe("");
    });

    it("presentation — enum numbers over defaults; unknown numbers — default", () => {
        const presentation = (p: IWireTask["presentationOptions"]) =>
            taskFromWire(wire({ presentationOptions: p }), context())?.command.presentation;
        expect(
            presentation({
                reveal: 3,
                panel: 2,
                echo: false,
                focus: true,
                showReuseMessage: false,
                clear: true,
                group: "g",
                close: true,
            }),
        ).toStrictEqual({
            echo: false,
            reveal: "never",
            revealProblems: "never",
            focus: true,
            panel: "dedicated",
            showReuseMessage: false,
            clear: true,
            group: "g",
            close: true,
        });
        expect(presentation({ reveal: 2, panel: 3 })).toStrictEqual({
            ...DEFAULT_PRESENTATION,
            reveal: "silent",
            panel: "new",
        });
        expect(presentation({ reveal: 1, panel: 1 })).toStrictEqual(DEFAULT_PRESENTATION);
        expect(presentation({ reveal: 7, panel: 0 })).toStrictEqual(DEFAULT_PRESENTATION);
    });

    it("custom execution: the id from core is kept; other fields as is", () => {
        const task = taskFromWire(
            wire({
                id: "kept",
                execution: { customExecution: "customExecution" },
                detail: "d",
                group: { id: "build", isDefault: true },
                isBackground: true,
                problemMatchers: ["$m"],
                hasDefinedMatchers: true,
                runOptions: { reevaluateOnRerun: false },
            }),
            context(),
        );
        expect(task).toMatchObject({
            _id: "kept",
            command: { runtime: "custom", presentation: DEFAULT_PRESENTATION },
            detail: "d",
            group: { id: "build", isDefault: true },
            isBackground: true,
            problemMatchers: ["$m"],
            hasDefinedMatchers: true,
            runOptions: { ...DEFAULT_RUN_OPTIONS, reevaluateOnRerun: false },
        });
        // A non-customized task ignores the sent id; only the formula applies.
        expect(taskFromWire(wire({ id: "ignored" }), context())?._id).toBe("pub.ext.target,a,type,demo,");
    });
});

describe("taskToWire", () => {
    it("group: isDefault as a boolean, a glob of tasks.json is left out", () => {
        const groupOf = (isDefault?: boolean | string) =>
            taskToWire({ ...makeTask(), group: { id: "build", ...(isDefault === undefined ? {} : { isDefault }) } })
                .group;
        expect([groupOf(true), groupOf(false), groupOf("**/*.ts"), groupOf()]).toStrictEqual([
            { id: "build", isDefault: true },
            { id: "build", isDefault: false },
            { id: "build" },
            { id: "build" },
        ]);
        expect(taskToWire(makeTask())).not.toHaveProperty("group");
    });

    it("matchers: names only, as upstream's TaskDTO.from; an inline matcher is left out", () => {
        const inline = getBuiltinProblemMatcher("$go")!;
        const wire = taskToWire(makeTask({ problemMatchers: ["$go", inline, "eslint-stylish"] }));
        expect([wire.problemMatchers, wire.hasDefinedMatchers]).toStrictEqual([["$go", "eslint-stylish"], true]);
    });

    it("tasks.json task: $core, folder, command line, presentation as numbers, no _key", () => {
        expect(taskToWire(makeTask({ label: "a", command: { name: "make" } }))).toStrictEqual({
            id: "$core.a",
            name: "a",
            execution: { commandLine: "make" },
            definition: { type: "shell" },
            isBackground: false,
            source: { label: "Workspace", extensionId: "$core", scope: { folder: "/ws" } },
            presentationOptions: {
                echo: true,
                reveal: 1,
                focus: false,
                panel: 1,
                showReuseMessage: true,
                clear: false,
            },
            problemMatchers: [],
            hasDefinedMatchers: false,
            runOptions: { reevaluateOnRerun: true },
        });
    });

    it("shell with args and shell options; process; custom", () => {
        expect(
            taskToWire(
                makeTask({
                    command: {
                        name: { value: "c", quoting: "weak" },
                        args: ["a", { value: "b", quoting: "escape" }],
                        options: {
                            cwd: "/c",
                            env: { A: "1" },
                            shell: { executable: "zsh", args: ["-l"], quoting: { strong: "'" } },
                        },
                    },
                    presentation: { reveal: "never", panel: "new", group: "g", close: true },
                    detail: "d",
                }),
            ),
        ).toMatchObject({
            execution: {
                command: { value: "c", quoting: 3 },
                args: ["a", { value: "b", quoting: 1 }],
                options: {
                    cwd: "/c",
                    env: { A: "1" },
                    executable: "zsh",
                    shellArgs: ["-l"],
                    shellQuoting: { strong: "'" },
                },
            },
            presentationOptions: { reveal: 3, panel: 3, group: "g", close: true },
            detail: "d",
        });
        expect(taskToWire(makeTask({ command: { name: { value: "c", quoting: "strong" } } })).execution).toStrictEqual({
            command: { value: "c", quoting: 2 },
            args: [],
        });
        expect(taskToWire(makeTask({ command: { name: "c", args: ["x"] } })).execution).toStrictEqual({
            command: "c",
            args: ["x"],
        });
        expect(taskToWire(makeTask({ command: { options: {} } })).execution).toStrictEqual({
            commandLine: "echo build",
            options: {},
        });
        expect(
            taskToWire(
                makeTask({
                    command: {
                        runtime: "process",
                        name: { value: "node", quoting: "strong" },
                        args: ["a", { value: "b", quoting: "weak" }],
                        options: { cwd: "/c" },
                    },
                }),
            ).execution,
        ).toStrictEqual({ process: "node", args: ["a", "b"], options: { cwd: "/c" } });
        expect(
            taskToWire(makeTask({ command: { runtime: "process", name: "x", args: undefined } })).execution,
        ).toStrictEqual({
            process: "x",
            args: [],
        });
        // A composite task (`dependsOn` alone).
        expect(taskToWire(makeTask({ command: { name: undefined } })).execution).toBeUndefined();
        expect(taskToWire(makeTask({ command: { runtime: "custom" } })).execution).toStrictEqual({
            customExecution: "customExecution",
        });
    });

    it("provider task: extension and scope — folder, workspace without a folder, global; group", () => {
        const ext = { type: "demo", extensionId: "pub.ext", source: "demo" };
        expect(taskToWire(makeTask({ extension: ext, definition: { target: "x" } })).source).toStrictEqual({
            label: "demo",
            extensionId: "pub.ext",
            scope: { folder: "/ws" },
        });
        expect(taskToWire(makeTask({ extension: ext, folder: null })).source.scope).toBe(2);
        const global = { ...makeTask({ extension: ext, folder: null }) };
        expect(
            taskToWire({ ...global, source: { ...global.source, scope: "global" } as typeof global.source }).source
                .scope,
        ).toBe(1);
        const workspace = makeTask();
        const file = Uri.file("/w.code-workspace");
        expect(
            taskToWire({
                ...workspace,
                source: workspaceFileTaskSource(file),
            }).source,
        ).toStrictEqual({ label: "Workspace", extensionId: "$core", scope: 2 });
        expect(taskToWire({ ...workspace, group: { id: "test" } }).group).toStrictEqual({ id: "test" });
        expect(taskToWire(makeTask({ extension: ext, definition: { target: "x" } })).definition).toStrictEqual({
            type: "demo",
            target: "x",
        });
    });
});
