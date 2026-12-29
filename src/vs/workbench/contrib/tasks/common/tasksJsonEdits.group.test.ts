// `group` of an entry in place: whatever the layout, nothing else in the file changes.

import { parse } from "jsonc-parser";
import { describe, expect, it } from "vitest";

import { TASK_FOLDER } from "../../../../../TestUtils/taskFixtures.ts";
import { Uri } from "../../../../base/common/uri.ts";

import { folderTaskSource, type ITaskGroup, workspaceFileTaskSource } from "./tasks.ts";
import { setTaskEntryGroup } from "./tasksJsonEdits.ts";

const DEFAULT: ITaskGroup = { id: "build", isDefault: true };
const at = (index: number) => ({ source: folderTaskSource(TASK_FOLDER), index });
const file = (...entries: string[]): string =>
    `{\n    // mine\n    "version": "2.0.0",\n    "tasks": [\n${entries.join("\n")}\n    ] // end\n}\n`;

describe("setTaskEntryGroup", () => {
    it.each([
        [
            "one-line entry: stays on one line",
            '        { "label": "a", "command": "x" } // first',
            '        { "label": "a", "command": "x", "group": { "kind": "build", "isDefault": true } } // first',
        ],
        [
            "multi-line entry: its own line, after the comments",
            '        {\n            "label": "a",\n            "command": "x" // run\n            // more\n        }',
            '        {\n            "label": "a",\n            "command": "x", // run\n            // more\n            "group": { "kind": "build", "isDefault": true }\n        }',
        ],
        [
            "trailing comma: no second one",
            '        {\n            "label": "a",\n            "command": "x",\n        }',
            '        {\n            "label": "a",\n            "command": "x",\n            "group": { "kind": "build", "isDefault": true }\n        }',
        ],
        [
            "a comment at the end of the line with `{`: the group is not commented out",
            '        { "label": "a", "command": "x" // run\n        }',
            '        { "label": "a", "command": "x", // run\n        "group": { "kind": "build", "isDefault": true }\n        }',
        ],
        [
            "an old group: only the value is replaced",
            '        {\n            "group": "test", // why\n            "label": "a", "command": "x"\n        }',
            '        {\n            "group": { "kind": "build", "isDefault": true }, // why\n            "label": "a", "command": "x"\n        }',
        ],
    ])("%s", (_name, before, after) => {
        const other = '        { "label": "b",   "command": "y" }, // other';
        expect(setTaskEntryGroup(file(other, before), at(1), DEFAULT)).toBe(file(other, after));
        expect((parse(file(other, after)) as { tasks: unknown[] }).tasks[1]).toStrictEqual({
            label: "a",
            command: "x",
            group: { kind: "build", isDefault: true },
        });
    });

    it("a group without isDefault is a string, in place of a multi-line object", () => {
        const before =
            '        {\n            "label": "a",\n            "group": {\n                "kind": "build",\n                "isDefault": true\n            }\n        }';
        const after = '        {\n            "label": "a",\n            "group": "build"\n        }';
        expect(setTaskEntryGroup(file(before), at(0), { id: "build" })).toBe(file(after));
    });

    it("CRLF file: the new line is CRLF too", () => {
        const before = file('        {\n            "label": "a"\n        }').replaceAll("\n", "\r\n");
        const after = setTaskEntryGroup(before, at(0), { id: "test" });
        expect(after).toContain('            "label": "a",\r\n            "group": "test"\r\n        }');
        expect(after.replaceAll("\r\n", "")).not.toContain("\n");
    });

    it("a workspace file: the entry of its `tasks` block", () => {
        const text = '{ "folders": [], "tasks": { "tasks": [{ "label": "a" }] } }';
        const config = { source: workspaceFileTaskSource(Uri.file("/w/x.code-workspace")), index: 0 };
        expect(setTaskEntryGroup(text, config, { id: "test" })).toBe(
            '{ "folders": [], "tasks": { "tasks": [{ "label": "a", "group": "test" }] } }',
        );
    });

    it("the entry is gone — the text as is", () => {
        const text = file('        { "label": "a" }');
        expect(setTaskEntryGroup(text, at(1), DEFAULT)).toBe(text);
        expect(setTaskEntryGroup("", at(0), DEFAULT)).toBe("");
    });
});
