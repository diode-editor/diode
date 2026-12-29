import { describe, expect, it } from "vitest";

import { makeTask, TASK_FOLDER } from "../../../../../TestUtils/taskFixtures.ts";
import { Uri } from "../../../../base/common/uri.ts";
import type { ITaskDefinitionSchema } from "../../../api/common/taskIdentity.ts";

import { createCustomizedTask, parseTasksJson } from "./taskConfiguration.ts";
import { type ConfiguredTaskSource, folderTaskSource, isCompositeTask, workspaceFileTaskSource } from "./tasks.ts";

const source = folderTaskSource(TASK_FOLDER);
const NPM: ITaskDefinitionSchema = {
    extensionId: "pub.ext",
    taskType: "npm",
    required: ["script"],
    properties: { script: { type: "string" } },
    when: undefined,
};

function parse(task: Record<string, unknown>, from: ConfiguredTaskSource = source) {
    const file = { version: "2.0.0", tasks: [task] };
    const text = JSON.stringify(from.kind === "workspaceFile" ? { tasks: file } : file);
    return parseTasksJson(text, from, "linux", (type) => (type === "npm" ? NPM : undefined));
}

const dependenciesOf = (task: Record<string, unknown>): unknown =>
    parse({ label: "t", command: "x", ...task }).tasks[0].dependsOn?.map((dependency) => dependency.task);

describe("tasks.json — dependsOn and dependsOrder", () => {
    it("a label, a definition or a list of them; no warnings", () => {
        expect(dependenciesOf({ dependsOn: "a" })).toStrictEqual(["a"]);
        expect(dependenciesOf({ dependsOn: { type: "npm", script: "b" } })).toStrictEqual([
            { type: "npm", script: "b" },
        ]);
        expect(dependenciesOf({ dependsOn: ["a", { type: "npm", script: "b" }] })).toStrictEqual([
            "a",
            { type: "npm", script: "b" },
        ]);
        expect(parse({ label: "t", command: "x", dependsOn: ["a"] }).problems).toStrictEqual([]);
    });

    it("what is neither a label nor a definition is skipped; nothing left — no dependsOn", () => {
        expect(dependenciesOf({ dependsOn: ["a", 1, null, { script: "b" }, { type: 1 }] })).toStrictEqual(["a"]);
        for (const dependsOn of [undefined, null, 5, [], [5]]) {
            const [task] = parse({ label: "t", command: "x", dependsOn, dependsOrder: "sequence" }).tasks;
            expect(Object.keys(task).filter((key) => key.startsWith("depends"))).toStrictEqual([]);
        }
    });

    it("dependsOrder: only sequence is told, anything else is parallel", () => {
        const orderOf = (dependsOrder: unknown): unknown =>
            parse({ label: "t", dependsOn: "a", dependsOrder }).tasks[0].dependsOrder;
        expect(orderOf("sequence")).toBe("sequence");
        expect(orderOf("parallel")).toBeUndefined();
        expect(orderOf("Sequence")).toBeUndefined();
        expect("dependsOrder" in parse({ label: "t", dependsOn: "a" }).tasks[0]).toBe(false);
    });

    it("each dependency names the file it is written in", () => {
        const file = workspaceFileTaskSource(Uri.file("/w/x.code-workspace"));
        expect(parse({ label: "t", dependsOn: "a" }).tasks[0].dependsOn).toStrictEqual([{ source, task: "a" }]);
        expect(parse({ label: "t", dependsOn: "a" }, file).tasks[0].dependsOn).toStrictEqual([
            { source: file, task: "a" },
        ]);
    });

    it("a task without a command is composite; with no dependencies either it is ignored, as upstream", () => {
        const composite = parse({ label: "all", dependsOn: ["a"] });
        expect(composite.problems).toStrictEqual([]);
        expect(isCompositeTask(composite.tasks[0])).toBe(true);
        expect("name" in composite.tasks[0].command).toBe(false);
        expect(isCompositeTask(parse({ label: "t", command: "x", dependsOn: ["a"] }).tasks[0])).toBe(false);
        expect(isCompositeTask(makeTask({ command: { runtime: "custom" } }))).toBe(false);

        const empty = parse({ label: "all", dependsOn: [] });
        expect(empty.tasks).toStrictEqual([]);
        expect(empty.problems[0]).toMatch(/^Error: the task 'all' neither specifies a command nor a dependsOn/u);
    });

    it("an entry that customizes a provider task gives it its dependencies", () => {
        const contributed = makeTask({
            label: "build",
            extension: { type: "npm", extensionId: "pub.ext", source: "npm" },
            definition: { script: "build" },
        });
        const customized = (entry: Record<string, unknown>) =>
            createCustomizedTask(contributed, parse({ type: "npm", script: "build", ...entry }).configuring[0]);
        expect(customized({ dependsOn: ["a"], dependsOrder: "sequence" })).toMatchObject({
            _label: "npm: build",
            dependsOn: [{ source, task: "a" }],
            dependsOrder: "sequence",
        });
        expect(Object.keys(customized({})).filter((key) => key.startsWith("depends"))).toStrictEqual([]);
    });
});
