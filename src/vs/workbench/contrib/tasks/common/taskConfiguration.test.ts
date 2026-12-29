import { describe, expect, it } from "vitest";

import { Uri } from "../../../../base/common/uri.ts";

import { currentTaskPlatform, parseTasksJson } from "./taskConfiguration.ts";
import { DEFAULT_PRESENTATION, DEFAULT_RUN_OPTIONS, folderTaskSource, workspaceFileTaskSource } from "./tasks.ts";

const source = folderTaskSource({ uri: Uri.file("/ws"), name: "ws", index: 0 });

function parse(json: unknown, platform: "linux" | "osx" | "windows" = "linux") {
    return parseTasksJson(JSON.stringify(json), source, platform);
}

function one(task: unknown, extra: Record<string, unknown> = {}) {
    const { tasks, problems } = parse({ version: "2.0.0", ...extra, tasks: [task] });
    return { task: tasks.at(0), problems };
}

describe("parseTasksJson — shell/process task", () => {
    it("full form of a tasks.json task", () => {
        const { task, problems } = one({
            label: "build",
            type: "shell",
            command: "make",
            args: ["all", { value: "a b", quoting: "escape" }],
            options: { cwd: "sub", env: { A: "1", N: 2 }, shell: { executable: "/bin/zsh", args: ["-c"] } },
            presentation: {
                echo: false,
                reveal: "Silent",
                revealProblems: "OnProblem",
                focus: true,
                panel: "dedicated",
                showReuseMessage: false,
                clear: true,
                group: "g",
                close: true,
            },
            detail: "Builds it",
            hide: false,
            isBackground: true,
            group: "build",
            problemMatcher: "$tsc",
            runOptions: { reevaluateOnRerun: false, instancePolicy: "silent" },
        });
        expect(problems).toStrictEqual([]);
        expect(task).toStrictEqual({
            _id: "$core.build",
            _label: "build",
            name: "build",
            type: "shell",
            source,
            definition: { type: "shell", _key: "$core.build", id: "$core.build" },
            command: {
                runtime: "shell",
                name: "make",
                args: ["all", { value: "a b", quoting: "escape" }],
                options: { cwd: "sub", env: { A: "1" }, shell: { executable: "/bin/zsh", args: ["-c"] } },
                presentation: {
                    echo: false,
                    reveal: "silent",
                    revealProblems: "onProblem",
                    focus: true,
                    panel: "dedicated",
                    showReuseMessage: false,
                    clear: true,
                    group: "g",
                    close: true,
                },
            },
            isBackground: true,
            detail: "Builds it",
            hide: false,
            group: { id: "build" },
            problemMatchers: ["$tsc"],
            hasDefinedMatchers: true,
            runOptions: { reevaluateOnRerun: false, instanceLimit: 1, instancePolicy: "silent" },
            config: { source, index: 0 },
        });
    });

    it("minimal: no type — process; default cwd — ${workspaceFolder}; presentation and runOptions defaults", () => {
        const { task } = one({ label: "t", command: "node" });
        expect(task?.type).toBe("process");
        expect(task?.command).toStrictEqual({
            runtime: "process",
            name: "node",
            args: [],
            options: { cwd: "${workspaceFolder}" },
            presentation: DEFAULT_PRESENTATION,
        });
        expect(task?.runOptions).toBe(DEFAULT_RUN_OPTIONS);
        expect(task?.problemMatchers).toStrictEqual([]);
        expect(task?.hasDefinedMatchers).toBe(false);
        expect(task?.isBackground).toBe(false);
        expect(task).not.toHaveProperty("detail");
        expect(task).not.toHaveProperty("hide");
        expect(task).not.toHaveProperty("group");
    });

    it("type: process and null — process; isWatching (deprecated) — background", () => {
        expect(one({ label: "t", type: "process", command: "x" }).task?.type).toBe("process");
        expect(one({ label: "t", type: null, command: "x", isWatching: true }).task?.isBackground).toBe(true);
    });

    it("command as an array and {value: array} — space-joined; unknown quoting — strong", () => {
        expect(one({ label: "t", command: ["a", "b"] }).task?.command.name).toBe("a b");
        expect(one({ label: "t", command: ["a", 1] }).task).toBeUndefined();
        expect(one({ label: "t", command: { value: ["a", "b"], quoting: "weak" } }).task?.command.name).toStrictEqual({
            value: "a b",
            quoting: "weak",
        });
        expect(one({ label: "t", command: { value: "a", quoting: "loud" } }).task?.command.name).toStrictEqual({
            value: "a",
            quoting: "strong",
        });
    });

    it("invalid argument — upstream error and the argument is skipped", () => {
        const { task, problems } = one({ label: "t", command: "x", args: ["ok", 5, { value: "" }] });
        expect(task?.command.args).toStrictEqual(["ok"]);
        expect(problems).toStrictEqual([
            "Error: command argument must either be a string or a quoted string. Provided value is:\n5",
            'Error: command argument must either be a string or a quoted string. Provided value is:\n{\n    "value": ""\n}',
        ]);
    });

    it("non-string options.cwd — a warning, the default cwd stays", () => {
        const { task, problems } = one({ label: "t", command: "x", options: { cwd: 3 } });
        expect(task?.command.options).toStrictEqual({ cwd: "${workspaceFolder}" });
        expect(problems).toStrictEqual(["Warning: options.cwd must be of type string. Ignoring value 3"]);
    });

    it("presentation: unknown reveal/panel — always/shared; fields of wrong types are skipped", () => {
        const { task } = one({
            label: "t",
            command: "x",
            presentation: { reveal: "x", panel: "Y", echo: "no", group: 1 },
        });
        expect(task?.command.presentation).toStrictEqual({
            ...DEFAULT_PRESENTATION,
            reveal: "always",
            panel: "shared",
        });
        expect(
            one({ label: "t", command: "x", presentation: { reveal: "NEVER", panel: "New" } }).task?.command
                .presentation,
        ).toMatchObject({
            reveal: "never",
            panel: "new",
        });
    });

    it("shell: quoting with an escape string or object, garbage in shell — no fields", () => {
        const options = (shell: unknown) => one({ label: "t", command: "x", options: { shell } }).task?.command.options;
        expect(options({ quoting: { escape: "^", strong: "'", weak: '"' } })).toStrictEqual({
            cwd: "${workspaceFolder}",
            shell: { quoting: { escape: "^", strong: "'", weak: '"' } },
        });
        expect(options({ quoting: { escape: { escapeChar: "\\", charsToEscape: " " } } })).toStrictEqual({
            cwd: "${workspaceFolder}",
            shell: { quoting: { escape: { escapeChar: "\\", charsToEscape: " " } } },
        });
        for (const escape of [{ escapeChar: "\\" }, { charsToEscape: " " }, { escapeChar: 1, charsToEscape: " " }]) {
            expect(options({ quoting: { escape } })).toStrictEqual({
                cwd: "${workspaceFolder}",
                shell: { quoting: {} },
            });
        }
        expect(options({ executable: 1, args: [1], quoting: { escape: { escapeChar: 1 } } })).toStrictEqual({
            cwd: "${workspaceFolder}",
            shell: { quoting: {} },
        });
        expect(options("bash")).toStrictEqual({ cwd: "${workspaceFolder}" });
    });

    it("runOptions: unknown policy — prompt; non-boolean reevaluateOnRerun — default", () => {
        expect(
            one({ label: "t", command: "x", runOptions: { instancePolicy: "x", reevaluateOnRerun: 1 } }).task
                ?.runOptions,
        ).toStrictEqual(DEFAULT_RUN_OPTIONS);
        for (const policy of ["terminateNewest", "terminateOldest", "prompt", "warn", "silent"]) {
            expect(
                one({ label: "t", command: "x", runOptions: { instancePolicy: policy } }).task?.runOptions
                    .instancePolicy,
            ).toBe(policy);
        }
    });

    it("group: a known kind, isDefault — a boolean or a glob; an unknown kind or a number — no group", () => {
        expect(one({ label: "t", command: "x", group: { kind: "test", isDefault: true } }).task?.group).toStrictEqual({
            id: "test",
            isDefault: true,
        });
        expect(
            one({ label: "t", command: "x", group: { kind: "build", isDefault: "*.ts" } }).task?.group,
        ).toStrictEqual({ id: "build", isDefault: "*.ts" });
        expect(one({ label: "t", command: "x", group: { kind: "build", isDefault: 1 } }).task?.group).toStrictEqual({
            id: "build",
        });
        for (const kind of ["clean", "build", "rebuild", "test"]) {
            expect(one({ label: "t", command: "x", group: kind }).task?.group).toStrictEqual({ id: kind });
            expect(one({ label: "t", command: "x", group: { kind } }).task?.group).toStrictEqual({ id: kind });
        }
        expect(one({ label: "t", command: "x", group: "lint" }).task).not.toHaveProperty("group");
        expect(one({ label: "t", command: "x", group: { kind: "lint", isDefault: true } }).task).not.toHaveProperty(
            "group",
        );
        expect(one({ label: "t", command: "x", group: { isDefault: true } }).task).not.toHaveProperty("group");
        expect(one({ label: "t", command: "x", group: 1 }).task).not.toHaveProperty("group");
    });

    it("problemMatcher as an array — strings; neither string nor array — no matchers", () => {
        expect(one({ label: "t", command: "x", problemMatcher: ["$a", 1, "$b"] }).task?.problemMatchers).toStrictEqual([
            "$a",
            "$b",
        ]);
        expect(one({ label: "t", command: "x", problemMatcher: { owner: "x" } }).task?.problemMatchers).toStrictEqual(
            [],
        );
    });
});

describe("parseTasksJson — unsupported and errors", () => {
    it("no label — upstream error; no command — upstream error; the task is skipped", () => {
        const noLabel = one({ type: "shell", command: "x" });
        expect(noLabel.task).toBeUndefined();
        expect(noLabel.problems[0]).toMatch(
            /^Error: a task must provide a label property\. The task will be ignored\.\n\{/u,
        );
        const emptyLabel = one({ label: "", command: "x" });
        expect(emptyLabel.task).toBeUndefined();
        expect(one({ label: 5, command: "x" }).task).toBeUndefined();
        expect(one({ label: "t", command: { value: 1 } }).task).toBeUndefined();
        const noCommand = one({ label: "t" });
        expect(noCommand.task).toBeUndefined();
        expect(noCommand.problems[0]).toMatch(
            /^Error: the task 't' neither specifies a command nor a dependsOn property\. The task will be ignored\. Its definition is:\n/u,
        );
    });

    it("entry with an unknown provider type — upstream error, neither a task nor a customization", () => {
        const result = parse({ version: "2.0.0", tasks: [{ label: "b", type: "bazel", target: "//a" }] });
        expect(result.tasks).toStrictEqual([]);
        expect(result.configuring).toStrictEqual([]);
        expect(result.problems).toStrictEqual([
            "Error: there is no registered task type 'bazel'. Did you miss installing an extension that provides a corresponding task provider?",
        ]);
    });

    it("dependsOn, runOn folderOpen, instanceLimit > 1 — warnings, the task stays", () => {
        const { task, problems } = one({
            label: "t",
            command: "x",
            dependsOn: ["a"],
            runOptions: { runOn: "folderOpen", instanceLimit: 3 },
        });
        expect(task?.runOptions.instanceLimit).toBe(1);
        expect(problems).toStrictEqual([
            "Warning: task 't': dependsOn is not supported; the task runs without its dependencies.",
            "Warning: task 't': runOptions.runOn \"folderOpen\" is not supported; the task runs only when started.",
            "Warning: task 't': runOptions.instanceLimit greater than 1 is not supported; one instance runs at a time.",
        ]);
        expect(
            one({ label: "t", command: "x", runOptions: { runOn: "default", instanceLimit: 1 } }).problems,
        ).toStrictEqual([]);
        expect(one({ label: "t", command: "x", runOptions: { instanceLimit: "5" } }).problems).toStrictEqual([]);
        expect(one({ label: "t", command: "x", options: { env: { A: "1" } } }).problems).toStrictEqual([]);
    });

    it("inputs — handed over as they are when an array, no warning; otherwise absent", () => {
        const inputs = [{ id: "name", type: "promptString", description: "Name" }, 3];
        const parsed = parse({ version: "2.0.0", inputs, tasks: [] });
        expect(parsed.inputs).toStrictEqual(inputs);
        expect(parsed.problems).toStrictEqual([]);
        expect("inputs" in parse({ version: "2.0.0", inputs: {}, tasks: [] })).toBe(false);
    });

    it("broken JSON — no tasks and an error with a code; comments and trailing commas are allowed", () => {
        const broken = parseTasksJson('{ "version": "2.0.0", "tasks": [ }', source, "linux");
        expect(broken.tasks).toStrictEqual([]);
        expect(broken.problems[0]).toBe(
            "Error: The content of the tasks.json file has syntax errors. Please correct them before executing a task.",
        );
        expect(broken.problems[1]).toMatch(/^\w+ at offset \d+\.$/u);
        const jsonc = parseTasksJson(
            '{ // c\n "version": "2.0.0", "tasks": [ { "label": "a", "command": "x", }, ], }',
            source,
            "linux",
        );
        expect(jsonc.tasks).toHaveLength(1);
        expect(jsonc.problems).toStrictEqual([]);
    });

    it("version other than 2.0.0 — no tasks and an error; non-object and no tasks — silently empty", () => {
        expect(parse({ version: "0.1.0", tasks: [{ label: "a", command: "x" }] })).toStrictEqual({
            tasks: [],
            configuring: [],
            problems: ["Error: tasks.json version '0.1.0' is not supported. Use version \"2.0.0\"."],
        });
        const empty = { tasks: [], configuring: [], problems: [] };
        expect(parse([1])).toStrictEqual(empty);
        expect(parse({ version: "2.0.0" })).toStrictEqual(empty);
        expect(parse({ version: "2.0.0", tasks: [1, null] })).toStrictEqual(empty);
    });
});

describe("parseTasksJson — platform and global options", () => {
    it("platform section overrides command and args, options and presentation are merged", () => {
        const task = {
            label: "t",
            command: "base",
            args: ["b"],
            options: { cwd: "/base", env: { A: "1", B: "1" } },
            presentation: { echo: false },
            linux: { command: "lin", args: ["l"], options: { env: { B: "2" } }, presentation: { focus: true } },
            windows: { command: "win" },
        };
        const linux = one(task).task;
        expect(linux?.command.name).toBe("lin");
        expect(linux?.command.args).toStrictEqual(["l"]);
        expect(linux?.command.options).toStrictEqual({ cwd: "/base", env: { A: "1", B: "2" } });
        expect(linux?.command.presentation).toMatchObject({ echo: false, focus: true });
        expect(parse({ version: "2.0.0", tasks: [task] }, "windows").tasks[0].command.name).toBe("win");
        const osx = parse({ version: "2.0.0", tasks: [task] }, "osx").tasks[0];
        expect(osx.command.name).toBe("base");
        expect(osx.command.args).toStrictEqual(["b"]);
    });

    it("global options and presentation sit under the task options; the task shell goes over the global one", () => {
        const { task } = one(
            {
                label: "t",
                command: "x",
                options: { env: { B: "t" }, shell: { args: ["-l"] } },
                presentation: { echo: true },
            },
            {
                options: { cwd: "/g", env: { A: "g", B: "g" }, shell: { executable: "/bin/sh" } },
                presentation: { echo: false, clear: true },
            },
        );
        expect(task?.command.options).toStrictEqual({
            cwd: "/g",
            env: { A: "g", B: "t" },
            shell: { executable: "/bin/sh", args: ["-l"] },
        });
        expect(task?.command.presentation).toMatchObject({ echo: true, clear: true });
    });

    it("top-level platform section is global options too", () => {
        const { task } = one({ label: "t", command: "x" }, { linux: { options: { env: { L: "1" } } } });
        expect(task?.command.options).toStrictEqual({ cwd: "${workspaceFolder}", env: { L: "1" } });
    });
});

describe("currentTaskPlatform", () => {
    it("win32 → windows, darwin → osx, anything else → linux", () => {
        expect(currentTaskPlatform("win32")).toBe("windows");
        expect(currentTaskPlatform("darwin")).toBe("osx");
        expect(currentTaskPlatform("linux")).toBe("linux");
        expect(currentTaskPlatform("freebsd")).toBe("linux");
        expect(["windows", "osx", "linux"]).toContain(currentTaskPlatform());
    });
});

describe("parseTasksJson — the tasks block of a workspace file", () => {
    const file = workspaceFileTaskSource(Uri.file("/w/x.code-workspace"));
    const parseFile = (json: unknown) => parseTasksJson(JSON.stringify(json), file, "linux");

    it("tasks and inputs of the block; a task of no folder gets no default cwd; the version may be left out", () => {
        const inputs = [{ id: "a" }];
        const {
            tasks,
            problems,
            inputs: read,
        } = parseFile({
            folders: [],
            tasks: { tasks: [{ label: "a", command: "x", options: { env: { A: "1" } } }], inputs },
        });
        expect(problems).toStrictEqual([]);
        expect(read).toStrictEqual(inputs);
        expect(tasks).toHaveLength(1);
        expect(tasks[0]).toMatchObject({ _id: "$core.a", source: file, config: { source: file, index: 0 } });
        expect(tasks[0].command.options).toStrictEqual({ env: { A: "1" } });
    });

    it("no block — nothing; another version and broken JSON — messages naming the workspace file", () => {
        expect(parseFile({ folders: [] })).toStrictEqual({ tasks: [], configuring: [], problems: [] });
        expect(parseFile([]).problems).toStrictEqual([]);
        expect(parseFile({ tasks: { version: "0.1.0", tasks: [{ label: "a", command: "x" }] } })).toStrictEqual({
            tasks: [],
            configuring: [],
            problems: ["Error: Only tasks version 2.0.0 permitted in workspace configuration files."],
        });
        expect(parseTasksJson('{ "tasks": ', file, "linux").problems[0]).toBe(
            "Error: The content of the tasks json in workspace file has syntax errors. Please correct them before executing a task.",
        );
        // In tasks.json the version stays required.
        expect(parse({ tasks: [] }).problems).toHaveLength(1);
    });
});
