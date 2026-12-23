import { describe, expect, it } from "vitest";

import { makeTask, TASK_FOLDER } from "../../../../../TestUtils/taskFixtures.ts";
import { Uri } from "../../../../base/common/uri.ts";

import { getBuiltinProblemMatcher } from "./problemMatcher.ts";
import { folderTaskSource, workspaceFileTaskSource } from "./tasks.ts";
import {
    appendTaskEntry,
    applyTaskTemplate,
    customizationEntryOf,
    expandTemplateTabs,
    isWritableTasksJson,
    newTasksJsonWith,
    taskEntryRange,
    tasksJsonHasTasks,
} from "./tasksJsonEdits.ts";
import { getTaskTemplates } from "./taskTemplates.ts";

const spaces4 = { insertSpaces: true, tabSize: 4 };
const tabs = { insertSpaces: false, tabSize: 4 };
const entry = { type: "npm", script: "lint" };

const rangeAt = (text: string, index: number): ReturnType<typeof taskEntryRange> =>
    taskEntryRange(text, { source: folderTaskSource(TASK_FOLDER), index });

describe("appendTaskEntry", () => {
    it("empty single-line array — the entry goes on separate lines indented from the array line", () => {
        const result = appendTaskEntry('{\n  "version": "2.0.0",\n  "tasks": []\n}', entry, {
            insertSpaces: true,
            tabSize: 2,
        });
        expect(result).toStrictEqual({
            text: '{\n  "version": "2.0.0",\n  "tasks": [\n    {\n      "type": "npm",\n      "script": "lint"\n    }\n  ]\n}',
            index: 0,
        });
    });

    it("empty array with a comment inside — the comment stays before the entry", () => {
        const text = '{\n\t"version": "2.0.0",\n\t"tasks": [\n\t\t// empty for now\n\t]\n}';
        expect(appendTaskEntry(text, entry, tabs).text).toBe(
            '{\n\t"version": "2.0.0",\n\t"tasks": [\n\t\t// empty for now\n\t\t{\n\t\t\t"type": "npm",\n\t\t\t"script": "lint"\n\t\t}\n\t]\n}',
        );
    });

    it("trailing comma after the last entry — no second one is added; the index is the array length", () => {
        const text = '{ "version": "2.0.0", "tasks": [\n    { "label": "a" },\n    { "label": "b" },\n] }';
        const result = appendTaskEntry(text, entry, spaces4);
        expect(result.index).toBe(2);
        expect(result.text).toBe(
            '{ "version": "2.0.0", "tasks": [\n    { "label": "a" },\n    { "label": "b" },\n    {\n        "type": "npm",\n        "script": "lint"\n    }\n] }',
        );
    });

    it("entry on the same line as `[` — indent from the array line plus one step; CRLF is preserved", () => {
        const text = '{\r\n    "version": "2.0.0",\r\n    "tasks": [{ "label": "a" }]\r\n}';
        expect(appendTaskEntry(text, { a: 1 }, spaces4).text).toBe(
            '{\r\n    "version": "2.0.0",\r\n    "tasks": [{ "label": "a" },\r\n        {\r\n            "a": 1\r\n        }\r\n    ]\r\n}',
        );
    });

    it("no tasks — the array is created; no version — 2.0.0 is set; empty text — a new file", () => {
        const noTasks = appendTaskEntry('{\n    "version": "2.0.0"\n}', entry, spaces4);
        expect(noTasks.index).toBe(0);
        expect(JSON.parse(noTasks.text)).toStrictEqual({ version: "2.0.0", tasks: [entry] });
        const noVersion = appendTaskEntry('{ "tasks": [] }', entry, spaces4);
        expect(JSON.parse(noVersion.text)).toStrictEqual({ tasks: [entry], version: "2.0.0" });
        const notArray = appendTaskEntry('{ "version": "2.0.0", "tasks": 1 }', entry, spaces4);
        expect(JSON.parse(notArray.text)).toStrictEqual({ version: "2.0.0", tasks: [entry] });
        expect(appendTaskEntry("  \n", entry, spaces4)).toStrictEqual({
            text: newTasksJsonWith(entry, spaces4),
            index: 0,
        });
    });

    it("indent follows the last entry on its own line, even when not a multiple of the step; another version is left alone", () => {
        const text = '{\n  "version": "0.1.0",\n  "tasks": [\n      {"a": 1}\n  ]\n}';
        expect(appendTaskEntry(text, { b: 2 }, { insertSpaces: true, tabSize: 2 }).text).toBe(
            '{\n  "version": "0.1.0",\n  "tasks": [\n      {"a": 1},\n      {\n        "b": 2\n      }\n  ]\n}',
        );
    });

    it("entry shares a line with `[` and wraps `{` — indent from the array; a comma after `]` does not count", () => {
        const text = '{\n  "version": "2.0.0",\n  "tasks": [{\n    "a": 1\n  }],\n  "x": [1, 2]\n}';
        expect(appendTaskEntry(text, { b: 2 }, { insertSpaces: true, tabSize: 2 }).text).toBe(
            '{\n  "version": "2.0.0",\n  "tasks": [{\n    "a": 1\n  },\n    {\n      "b": 2\n    }\n  ],\n  "x": [1, 2]\n}',
        );
    });
});

describe("templates and a new file", () => {
    it("newTasksJsonWith — upstream header and 2.0.0; indent with tabs or spaces", () => {
        expect(newTasksJsonWith({ a: 1 }, tabs)).toBe(
            '{\n\t// See https://go.microsoft.com/fwlink/?LinkId=733558 \n\t// for the documentation about the tasks.json format\n\t"version": "2.0.0",\n\t"tasks": [\n\t\t{\n\t\t\t"a": 1\n\t\t}\n\t]\n}',
        );
        expect(newTasksJsonWith({ a: 1 }, { insertSpaces: true, tabSize: 2 })).toContain('\n      "a": 1\n');
    });

    it("expandTemplateTabs — only leading tabs of lines, by tabSize; without insertSpaces — as is", () => {
        expect(expandTemplateTabs('{\n\t\t"a": "\\t"\t}', { insertSpaces: true, tabSize: 3 })).toBe(
            '{\n      "a": "\\t"\t}',
        );
        expect(expandTemplateTabs("{\n\t}", tabs)).toBe("{\n\t}");
    });

    it("applyTaskTemplate — an empty file gets the template; otherwise the template keys go on top", () => {
        const [, , , others] = getTaskTemplates();
        expect(applyTaskTemplate("", others.content, tabs)).toBe(others.content);
        expect(applyTaskTemplate(" \n", others.content, tabs)).toBe(others.content);
        expect(applyTaskTemplate('{\n    "x": 1\n}', others.content, spaces4)).toContain('\n    "version": "2.0.0",\n');
        // A template that is not an object has no keys to move.
        expect(applyTaskTemplate('{ "x": 1 }', "[]", spaces4)).toBe('{ "x": 1 }');
        const merged = applyTaskTemplate('{ "version": "1.0.0", "x": 1 }', others.content, spaces4);
        expect(JSON.parse(merged)).toStrictEqual({
            version: "2.0.0",
            x: 1,
            tasks: [{ label: "echo", type: "shell", command: "echo Hello" }],
        });
    });

    it("getTaskTemplates — upstream order: by sort/label, 'Others' last", () => {
        expect(getTaskTemplates().map((t) => t.id)).toStrictEqual([
            "msbuild",
            "maven",
            "dotnetCore",
            "externalCommand",
        ]);
    });
});

describe("parsing and lookup", () => {
    it("isWritableTasksJson / tasksJsonHasTasks", () => {
        expect(isWritableTasksJson("")).toBe(true);
        expect(isWritableTasksJson("{ // c\n }")).toBe(true);
        expect(isWritableTasksJson('{ "a": 1, }')).toBe(true);
        expect(isWritableTasksJson(" \n\t")).toBe(true);
        expect(isWritableTasksJson("5")).toBe(false);
        expect(isWritableTasksJson("{ oops")).toBe(false);
        expect(isWritableTasksJson("[]")).toBe(false);
        expect(isWritableTasksJson("null")).toBe(false);
        expect(tasksJsonHasTasks('{ "tasks": [1] }')).toBe(true);
        expect(tasksJsonHasTasks('{ "tasks": [] }')).toBe(false);
        expect(tasksJsonHasTasks('{ "tasks": {} }')).toBe(false);
        expect(tasksJsonHasTasks("{ oops")).toBe(false);
    });

    it("taskEntryRange — entry offsets; no entry or text — undefined", () => {
        const text = '{ "tasks": [ {"a":1}, {"b":2} ] }';
        expect(rangeAt(text, 1)).toStrictEqual({ start: text.indexOf('{"b"'), end: text.indexOf('{"b"') + 7 });
        expect(rangeAt(text, 2)).toBeUndefined();
        expect(rangeAt(text, -1)).toBeUndefined();
        expect(rangeAt("", 0)).toBeUndefined();
    });

    it("taskEntryRange — an entry of a workspace file is in its `tasks` block", () => {
        const text = '{"folders":[],"tasks":{"version":"2.0.0","tasks":[{"a":1},{"b":2}]}}';
        const file = Uri.file("/w/x.code-workspace");
        const source = workspaceFileTaskSource(file);
        const start = text.indexOf('{"b"');
        expect(taskEntryRange(text, { source, index: 1 })).toStrictEqual({ start, end: start + 7 });
        expect(rangeAt(text, 1)).toBeUndefined();
    });
});

describe("customizationEntryOf", () => {
    const npm = (extra: Parameters<typeof makeTask>[0] = {}) =>
        makeTask({
            label: "build",
            extension: { type: "npm", extensionId: "pub.ext", source: "npm" },
            definition: { script: "build", path: "sub" },
            ...extra,
        });

    it("definition without _key, empty matchers, task label; without group and detail — no keys", () => {
        expect(customizationEntryOf(npm())).toStrictEqual({
            type: "npm",
            script: "build",
            path: "sub",
            problemMatcher: [],
            label: "npm: build",
        });
    });

    it("provider matchers, group (default as an object, otherwise a string) and detail are carried over", () => {
        const withAll = {
            ...npm({ detail: "tsc" }),
            problemMatchers: ["$tsc"],
            group: { id: "build", isDefault: true },
        };
        expect(customizationEntryOf(withAll)).toMatchObject({
            problemMatcher: ["$tsc"],
            group: { kind: "build", isDefault: true },
            detail: "tsc",
        });
        expect(customizationEntryOf({ ...npm(), group: { id: "test", isDefault: false } }).group).toBe("test");
        expect(customizationEntryOf({ ...npm(), group: { id: "test" } }).group).toBe("test");
    });

    it("only matcher names are written: an inline matcher has no JSON form here", () => {
        const inline = getBuiltinProblemMatcher("$go")!;
        expect(customizationEntryOf(npm({ problemMatchers: ["$tsc", inline, "$go"] })).problemMatcher).toStrictEqual([
            "$tsc",
            "$go",
        ]);
    });
});
