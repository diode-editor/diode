// An entry is appended by inserting before `]` of the `tasks` array rather than with `modify`: that
// would reformat the neighbor entry and carry away its trailing comment.

import {
    applyEdits,
    findNodeAtLocation,
    type FormattingOptions,
    type JSONPath,
    modify,
    type Node,
    parse,
    type ParseError,
    parseTree,
    visit,
} from "jsonc-parser";

import type { ITask, ITaskConfigEntry, ITaskGroup } from "./tasks.ts";

export interface ITasksJsonIndentation {
    readonly insertSpaces: boolean;
    readonly tabSize: number;
}

type Json = Record<string, unknown>;

export function expandTemplateTabs(content: string, indentation: ITasksJsonIndentation): string {
    if (!indentation.insertSpaces) return content;
    return content.replace(
        /(\n)(\t+)/g,
        (_, eol: string, tabs: string) => eol + " ".repeat(tabs.length * indentation.tabSize),
    );
}

function formattingOf(
    text: string,
    indentation: ITasksJsonIndentation,
): Required<Pick<FormattingOptions, "insertSpaces" | "tabSize" | "eol">> {
    return { ...indentation, eol: eolOf(text) };
}

function eolOf(text: string): string {
    return text.includes("\r\n") ? "\r\n" : "\n";
}

function parseObject(text: string): Json | undefined {
    const errors: ParseError[] = [];
    const root: unknown = parse(text, errors, { allowTrailingComma: true, disallowComments: false });
    if (errors.length > 0 || typeof root !== "object" || root === null || Array.isArray(root)) return undefined;
    return root as Json;
}

/** The 0-based line and character of an offset into a JSON text (the files are edited as text, without a model). */
export function positionAt(text: string, offset: number): { line: number; character: number } {
    const before = text.slice(0, offset);
    const lineStart = before.lastIndexOf("\n") + 1;
    return { line: before.split("\n").length - 1, character: offset - lineStart };
}

export function isWritableTasksJson(text: string): boolean {
    return text.trim() === "" || parseObject(text) !== undefined;
}

export function tasksJsonHasTasks(text: string): boolean {
    const tasks = parseObject(text)?.tasks;
    return Array.isArray(tasks) && tasks.length > 0;
}

/** A non-default group is written as a string (`GroupKind.to`). */
function groupToJson(group: ITaskGroup): string | Json {
    return group.isDefault === true ? { kind: group.id, isDefault: true } : group.id;
}

/** Upstream's `_createCustomizableTask`: matchers as an empty list if the task has none. */
export function customizationEntryOf(task: ITask): Json {
    const { _key: _ignored, ...identifier } = task.definition;
    return {
        ...identifier,
        problemMatcher: task.problemMatchers.filter((matcher) => typeof matcher === "string"),
        ...(task.group !== undefined ? { group: groupToJson(task.group) } : {}),
        label: task._label,
        ...(task.detail !== undefined ? { detail: task.detail } : {}),
    };
}

export function newTasksJsonWith(entry: Json, indentation: ITasksJsonIndentation): string {
    const body = JSON.stringify({ version: "2.0.0", tasks: [entry] }, undefined, "\t").slice(1);
    const content = `{\n\t// See https://go.microsoft.com/fwlink/?LinkId=733558 \n\t// for the documentation about the tasks.json format${body}`;
    return expandTemplateTabs(content, indentation);
}

/**
 * Without `version`, 2.0.0 is set: Diode does not read the file without it.
 * The text must pass {@link isWritableTasksJson}.
 */
export function appendTaskEntry(
    text: string,
    entry: Json,
    indentation: ITasksJsonIndentation,
): { readonly text: string; readonly index: number } {
    if (text.trim() === "") return { text: newTasksJsonWith(entry, indentation), index: 0 };
    const options = { formattingOptions: formattingOf(text, indentation) };
    let next = text;
    // Stryker disable next-line OptionalChaining: equivalent: the text is writable (contract), so parsing gives an object; `?.` is for types
    if (parseObject(next)?.version === undefined) {
        next = applyEdits(next, modify(next, ["version"], "2.0.0", options));
    }
    const tasks = findTasksNode(next, ["tasks"]);
    // Stryker disable next-line ConditionalExpression: equivalent: a jsonc-parser array node always has `children` ([] when empty); the check narrows the type
    if (tasks?.type !== "array" || tasks.children === undefined) {
        return { text: applyEdits(next, modify(next, ["tasks"], [entry], options)), index: 0 };
    }
    const children = tasks.children;
    return { text: insertLastElement(next, tasks, children, entry, options.formattingOptions), index: children.length };
}

/**
 * Only `group` of the entry changes (upstream rewrites the whole entry). The value is on one line, so it fits an entry
 * of any layout. No such entry: the text as is.
 */
export function setTaskEntryGroup(text: string, config: ITaskConfigEntry, group: ITaskGroup): string {
    const entry = findTasksNode(text, entryPath(config));
    if (entry?.children === undefined) return text;
    // Never empty: a task has at least a label or a type.
    const last = entry.children[entry.children.length - 1];
    const value = JSON.stringify(groupToJson(group), undefined, 1).replace(/\n */gu, " ");
    const old = findNodeAtLocation(entry, ["group"]);
    if (old !== undefined) return text.slice(0, old.offset) + value + text.slice(old.offset + old.length);
    const close = entry.offset + entry.length - 1;
    const isOneLine = !text.slice(entry.offset, close).includes("\n");
    const separator = isOneLine ? " " : eolOf(text) + lineIndentAt(text, last.offset);
    const added = `${separator}"group": ${value}`;
    return insertAfterLast(text, last, close, added) + text.slice(trimmedEnd(text, close));
}

/** Empty text gives `undefined`. */
function findTasksNode(text: string, path: JSONPath): Node | undefined {
    // The parse is tolerant itself: trailing commas are an error in `errors`, the tree is built anyway.
    const root = parseTree(text);
    // Stryker disable next-line ConditionalExpression: equivalent: findNodeAtLocation without a root returns undefined itself; the check is for types
    return root === undefined ? undefined : findNodeAtLocation(root, path);
}

function lineStartOf(text: string, offset: number): number {
    return text.lastIndexOf("\n", offset - 1) + 1;
}

function lineIndentAt(text: string, offset: number): string {
    const lineStart = lineStartOf(text, offset);
    let end = lineStart;
    while (text.charAt(end) === " " || text.charAt(end) === "\t") end++;
    return text.slice(lineStart, end);
}

/** Indent as the last element on its own line, otherwise the array line's indent plus one step. */
function insertLastElement(
    text: string,
    array: Node,
    children: readonly Node[],
    entry: Json,
    formatting: Required<Pick<FormattingOptions, "insertSpaces" | "tabSize" | "eol">>,
): string {
    const { eol } = formatting;
    const unit = formatting.insertSpaces ? " ".repeat(formatting.tabSize) : "\t";
    const close = array.offset + array.length - 1;
    // Whitespace and newlines before `]` are dropped: the element goes after the last non-whitespace
    // (a comma, a comment or `[`).
    const insertAt = trimmedEnd(text, close);
    const elementAt = (indent: string): string => {
        const body = JSON.stringify(entry, undefined, unit)
            .split("\n")
            .join(eol + indent);
        return `${eol}${indent}${body}${eol}${lineIndentAt(text, close)}`;
    };
    const last = children.at(-1);
    const arrayStepIndent = lineIndentAt(text, array.offset) + unit;
    if (last === undefined) return text.slice(0, insertAt) + elementAt(arrayStepIndent) + text.slice(close);
    // The last element alone at the start of its line gives its indent; otherwise (sharing a line with `[`),
    // the array's.
    const lastIndent = lineIndentAt(text, last.offset);
    const ownLine = lineStartOf(text, last.offset) + lastIndent.length === last.offset;
    const element = elementAt(ownLine ? lastIndent : arrayStepIndent);
    return insertAfterLast(text, last, close, element) + text.slice(close);
}

/** The text up to `close` with `added` after the last child and its comments, without the whitespace before `close`. */
function insertAfterLast(text: string, last: Node, close: number, added: string): string {
    const lastEnd = last.offset + last.length;
    const comma = hasComma(text, lastEnd, close) ? "" : ",";
    return text.slice(0, lastEnd) + comma + text.slice(lastEnd, trimmedEnd(text, close)) + added;
}

function trimmedEnd(text: string, end: number): number {
    return text.slice(0, end).trimEnd().length;
}

/** There is never a colon there, so any separator in this range is a comma. */
function hasComma(text: string, from: number, to: number): boolean {
    let found = false;
    visit(text, {
        onSeparator: (_character, offset) => {
            // Stryker disable next-line EqualityOperator: equivalent: `to` holds `]`, never a separator
            if (offset >= from && offset < to) found = true;
        },
    });
    return found;
}

/** An empty file gets the whole template, otherwise the template's keys are moved into the file. */
export function applyTaskTemplate(text: string, template: string, indentation: ITasksJsonIndentation): string {
    const content = expandTemplateTabs(template, indentation);
    if (text.trim() === "") return content;
    const values = parseObject(content) ?? {};
    const options = { formattingOptions: formattingOf(text, indentation) };
    let next = text;
    for (const [key, value] of Object.entries(values)) next = applyEdits(next, modify(next, [key], value, options));
    return next;
}

function entryPath({ source, index }: ITaskConfigEntry): JSONPath {
    return source.kind === "workspaceFile" ? ["tasks", "tasks", index] : ["tasks", index];
}

export function taskEntryRange(
    text: string,
    config: ITaskConfigEntry,
): { readonly start: number; readonly end: number } | undefined {
    const node = findTasksNode(text, entryPath(config));
    return node === undefined ? undefined : { start: node.offset, end: node.offset + node.length };
}
