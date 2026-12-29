// A subset of the 2.0.0 schema: unsupported parts don't drop the task but are reported
// as a warning in the `tasks` log.

import { parse, type ParseError, printParseErrorCode } from "jsonc-parser";

import {
    createTaskIdentifier,
    type ITaskDefinitionSchema,
    type ITaskIdentifier,
} from "../../../api/common/taskIdentity.ts";

import { BUILTIN_PROBLEM_MATCHERS, type IProblemMatcherLookup, parseProblemMatcher } from "./problemMatcher.ts";
import {
    type CommandString,
    type ConfiguredTaskSource,
    DEFAULT_PRESENTATION,
    DEFAULT_RUN_OPTIONS,
    type ICommandOptions,
    type IConfiguringTask,
    type InstancePolicy,
    type IPresentationOptions,
    type IRunOptions,
    type IShellConfiguration,
    type IShellQuotingOptions,
    isTaskGroupId,
    type ITask,
    type ITaskConfigEntry,
    type ITaskCustomization,
    type ITaskDependencies,
    type ITaskDependency,
    type ITaskGroup,
    type PanelKind,
    type RevealKind,
    type RevealProblemKind,
    type RuntimeType,
    type ShellQuoting,
    type TaskProblemMatcher,
} from "./tasks.ts";

export type TaskPlatform = "windows" | "osx" | "linux";

export function currentTaskPlatform(platform: NodeJS.Platform = process.platform): TaskPlatform {
    if (platform === "win32") return "windows";
    if (platform === "darwin") return "osx";
    return "linux";
}

/** `problems` go to the `tasks` log, with upstream texts where upstream has them. */
export interface ITaskConfigurationParseResult {
    readonly tasks: readonly ITask[];
    readonly configuring: readonly IConfiguringTask[];
    readonly problems: readonly string[];
    /** The `inputs` section, if it is an array. */
    readonly inputs?: readonly unknown[];
}

export type TaskDefinitionLookup = (type: string) => ITaskDefinitionSchema | undefined;

/** `$core` is the `extensionId` of such tasks in upstream's DTO. */
export const WORKSPACE_TASK_ID_PREFIX = "$core.";

type Json = Readonly<Record<string, unknown>>;

function isObject(value: unknown): value is Json {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is readonly string[] {
    return Array.isArray(value) && value.every((v) => typeof v === "string");
}

/** Upstream's `ShellQuoting.from`: unknown means `strong`. */
function quotingFrom(value: unknown): ShellQuoting {
    return value === "escape" || value === "weak" ? value : "strong";
}

/** A string array is joined with spaces. */
function commandStringFrom(value: unknown): CommandString | undefined {
    if (typeof value === "string") return value;
    if (isStringArray(value)) return value.join(" ");
    if (!isObject(value)) return undefined;
    const raw = value.value;
    const text = typeof raw === "string" ? raw : isStringArray(raw) ? raw.join(" ") : undefined;
    if (text === undefined || text === "") return undefined;
    return { value: text, quoting: quotingFrom(value.quoting) };
}

function quotingOptionsFrom(value: unknown): IShellQuotingOptions | undefined {
    if (!isObject(value)) return undefined;
    const escape = value.escape;
    return {
        ...(typeof escape === "string" ? { escape } : {}),
        ...(isObject(escape) && typeof escape.escapeChar === "string" && typeof escape.charsToEscape === "string"
            ? { escape: { escapeChar: escape.escapeChar, charsToEscape: escape.charsToEscape } }
            : {}),
        ...(typeof value.strong === "string" ? { strong: value.strong } : {}),
        ...(typeof value.weak === "string" ? { weak: value.weak } : {}),
    };
}

function shellFrom(value: unknown): IShellConfiguration | undefined {
    if (!isObject(value)) return undefined;
    const quoting = quotingOptionsFrom(value.quoting);
    return {
        ...(typeof value.executable === "string" ? { executable: value.executable } : {}),
        ...(isStringArray(value.args) ? { args: value.args } : {}),
        ...(quoting !== undefined ? { quoting } : {}),
    };
}

function envFrom(value: unknown): Record<string, string> | undefined {
    if (!isObject(value)) return undefined;
    const env: Record<string, string> = {};
    for (const [key, v] of Object.entries(value)) if (typeof v === "string") env[key] = v;
    return env;
}

/** A non-string `cwd` is an upstream warning. */
function optionsFrom(value: unknown, problems: string[]): ICommandOptions | undefined {
    if (!isObject(value)) return undefined;
    if (value.cwd !== undefined && typeof value.cwd !== "string") {
        problems.push(`Warning: options.cwd must be of type string. Ignoring value ${JSON.stringify(value.cwd)}`);
    }
    const env = envFrom(value.env);
    const shell = shellFrom(value.shell);
    // Empty env/shell are dropped by merging with the default options (`mergeOptions`).
    return { ...(typeof value.cwd === "string" ? { cwd: value.cwd } : {}), env, shell };
}

/** The source's `cwd` and shell override the target; environments combine (source on top). */
function mergeOptions(target: ICommandOptions, source: ICommandOptions | undefined): ICommandOptions;
function mergeOptions(
    target: ICommandOptions | undefined,
    source: ICommandOptions | undefined,
): ICommandOptions | undefined;
function mergeOptions(
    target: ICommandOptions | undefined,
    source: ICommandOptions | undefined,
): ICommandOptions | undefined {
    if (source === undefined) return target;
    if (target === undefined) return source;
    const env = target.env === undefined ? source.env : { ...target.env, ...source.env };
    const shell = source.shell === undefined ? target.shell : { ...target.shell, ...source.shell };
    return {
        // Stryker disable next-line ConditionalExpression: equivalent: the final options merge with the default `cwd`, so an empty key does not survive
        ...((source.cwd ?? target.cwd) !== undefined ? { cwd: source.cwd ?? target.cwd } : {}),
        ...(env !== undefined ? { env } : {}),
        ...(shell !== undefined ? { shell } : {}),
    };
}

/** Unknown means `always`. */
function revealFrom(value: string): RevealKind {
    const lower = value.toLowerCase();
    return lower === "silent" || lower === "never" ? lower : "always";
}

/** Upstream's `RevealProblemKind.fromString`: unknown means `onProblem`. */
function revealProblemsFrom(value: string): RevealProblemKind {
    const lower = value.toLowerCase();
    if (lower === "always" || lower === "never") return lower;
    return "onProblem";
}

/** Unknown means `shared`. */
function panelFrom(value: string): PanelKind {
    const lower = value.toLowerCase();
    return lower === "dedicated" || lower === "new" ? lower : "shared";
}

/** Empty means `undefined`. */
function presentationFrom(value: unknown): Partial<IPresentationOptions> | undefined {
    if (!isObject(value)) return undefined;
    return {
        ...(typeof value.echo === "boolean" ? { echo: value.echo } : {}),
        ...(typeof value.reveal === "string" ? { reveal: revealFrom(value.reveal) } : {}),
        ...(typeof value.revealProblems === "string"
            ? { revealProblems: revealProblemsFrom(value.revealProblems) }
            : {}),
        ...(typeof value.focus === "boolean" ? { focus: value.focus } : {}),
        ...(typeof value.panel === "string" ? { panel: panelFrom(value.panel) } : {}),
        ...(typeof value.showReuseMessage === "boolean" ? { showReuseMessage: value.showReuseMessage } : {}),
        ...(typeof value.clear === "boolean" ? { clear: value.clear } : {}),
        ...(typeof value.group === "string" ? { group: value.group } : {}),
        ...(typeof value.close === "boolean" ? { close: value.close } : {}),
    };
}

const INSTANCE_POLICIES: ReadonlySet<string> = new Set<InstancePolicy>([
    "terminateNewest",
    "terminateOldest",
    "prompt",
    "warn",
    "silent",
]);

/** `runOn: folderOpen` and `instanceLimit` > 1 are not supported. */
function runOptionsFrom(value: unknown, label: string, problems: string[]): IRunOptions {
    if (!isObject(value)) return DEFAULT_RUN_OPTIONS;
    if (value.runOn === "folderOpen") {
        problems.push(
            `Warning: task '${label}': runOptions.runOn "folderOpen" is not supported; the task runs only when started.`,
        );
    }
    if (typeof value.instanceLimit === "number" && value.instanceLimit > 1) {
        problems.push(
            `Warning: task '${label}': runOptions.instanceLimit greater than 1 is not supported; one instance runs at a time.`,
        );
    }
    const policy = value.instancePolicy;
    return {
        reevaluateOnRerun:
            typeof value.reevaluateOnRerun === "boolean"
                ? value.reevaluateOnRerun
                : DEFAULT_RUN_OPTIONS.reevaluateOnRerun,
        instanceLimit: DEFAULT_RUN_OPTIONS.instanceLimit,
        instancePolicy:
            // Stryker disable next-line ConditionalExpression: equivalent: the policy set has no non-strings anyway; the check is for types
            typeof policy === "string" && INSTANCE_POLICIES.has(policy)
                ? (policy as InstancePolicy)
                : DEFAULT_RUN_OPTIONS.instancePolicy,
    };
}

/** A non-string element is an upstream error; the element is skipped. */
function argsFrom(value: unknown, problems: string[]): CommandString[] | undefined {
    if (!Array.isArray(value)) return undefined;
    const args: CommandString[] = [];
    for (const arg of value as readonly unknown[]) {
        const converted = commandStringFrom(arg);
        if (converted === undefined) {
            problems.push(
                `Error: command argument must either be a string or a quoted string. Provided value is:\n${JSON.stringify(arg, undefined, 4)}`,
            );
        } else {
            args.push(converted);
        }
    }
    return args;
}

/** The platform section overrides the task base. */
interface ICommandParts {
    command?: CommandString;
    args?: CommandString[];
    options?: ICommandOptions;
    presentation?: Partial<IPresentationOptions>;
}

function commandPartsFrom(value: Json, problems: string[]): ICommandParts {
    const command = commandStringFrom(value.command);
    const args = argsFrom(value.args, problems);
    const options = optionsFrom(value.options, problems);
    const presentation = presentationFrom(value.presentation);
    return { command, args, options, presentation };
}

function withPlatform(base: ICommandParts, value: Json, platform: TaskPlatform, problems: string[]): ICommandParts {
    const section = value[platform];
    if (!isObject(section)) return base;
    const os = commandPartsFrom(section, problems);
    return {
        command: os.command ?? base.command,
        args: os.args ?? base.args,
        options: mergeOptions(base.options, os.options),
        presentation: { ...base.presentation, ...os.presentation },
    };
}

/** No type means process (upstream's `$customized` with the Process runtime). */
function runtimeOf(type: unknown): RuntimeType | undefined {
    if (type === undefined || type === null || type === "process") return "process";
    if (type === "shell") return "shell";
    return undefined;
}

interface IGlobals {
    readonly options?: ICommandOptions;
    readonly presentation?: Partial<IPresentationOptions>;
}

/**
 * Broken JSON or a version other than 2.0.0 (we have no 0.1.0 schema) gives an empty list and a message. `text` is the
 * whole file; of a workspace file only the `tasks` block is read, and there the version may be left out, as upstream:
 * the block has no default content to bring one.
 */
export function parseTasksJson(
    text: string,
    source: ConfiguredTaskSource,
    platform: TaskPlatform,
    definitionOf: TaskDefinitionLookup = () => undefined,
    matchers: IProblemMatcherLookup = BUILTIN_PROBLEM_MATCHERS,
    /** Tells apart the ids of same labels in several files. */
    idScope = "",
): ITaskConfigurationParseResult {
    const problems: string[] = [];
    const errors: ParseError[] = [];
    const file: unknown = parse(text, errors, { allowTrailingComma: true, disallowComments: false });
    const inWorkspaceFile = source.kind === "workspaceFile";
    if (errors.length > 0) {
        const first = errors[0];
        // Upstream text (`TaskSystem.invalidTaskJson`) and the location of the first error.
        problems.push(
            inWorkspaceFile
                ? "Error: The content of the tasks json in workspace file has syntax errors. Please correct them before executing a task."
                : "Error: The content of the tasks.json file has syntax errors. Please correct them before executing a task.",
            `${printParseErrorCode(first.error)} at offset ${String(first.offset)}.`,
        );
        return { tasks: [], configuring: [], problems };
    }
    const root = inWorkspaceFile && isObject(file) ? file.tasks : file;
    if (!isObject(root)) return { tasks: [], configuring: [], problems };
    if (root.version !== "2.0.0" && !(inWorkspaceFile && root.version === undefined)) {
        problems.push(
            inWorkspaceFile
                ? "Error: Only tasks version 2.0.0 permitted in workspace configuration files."
                : `Error: tasks.json version '${String(root.version)}' is not supported. Use version "2.0.0".`,
        );
        return { tasks: [], configuring: [], problems };
    }
    const globalParts = withPlatform(commandPartsFrom(root, problems), root, platform, problems);
    const globals: IGlobals = { options: globalParts.options, presentation: globalParts.presentation };
    const tasks: ITask[] = [];
    const configuring: IConfiguringTask[] = [];
    // Stryker disable next-line ArrayDeclaration: equivalent: non-objects in the task list are skipped silently
    const externals: readonly unknown[] = Array.isArray(root.tasks) ? (root.tasks as readonly unknown[]) : [];
    externals.forEach((external, index) => {
        if (!isObject(external)) return;
        const runtime = runtimeOf(external.type);
        if (runtime === undefined) {
            const configuringTask = configuringTaskFrom(
                external,
                { source, index },
                platform,
                definitionOf,
                matchers,
                problems,
            );
            if (configuringTask !== undefined) configuring.push(configuringTask);
            return;
        }
        const task = taskFrom(external, runtime, { source, index }, idScope, platform, globals, matchers, problems);
        if (task !== undefined) tasks.push(task);
    });
    // Read by the variable resolver on the first `${input:…}`; validated there, as upstream.
    return {
        tasks,
        configuring,
        problems,
        ...(Array.isArray(root.inputs) ? { inputs: root.inputs as unknown[] } : {}),
    };
}

/** A type without a schema is an upstream error. */
function configuringTaskFrom(
    external: Json,
    config: ITaskConfigEntry,
    platform: TaskPlatform,
    definitionOf: TaskDefinitionLookup,
    matchers: IProblemMatcherLookup,
    problems: string[],
): IConfiguringTask | undefined {
    const type = external.type;
    if (typeof type !== "string" || type === "") {
        problems.push(
            `Error: tasks configuration must have a type property. The configuration will be ignored.\n${JSON.stringify(external, undefined, 4)}\n`,
        );
        return undefined;
    }
    const schema = definitionOf(type);
    if (schema === undefined) {
        problems.push(
            `Error: there is no registered task type '${type}'. Did you miss installing an extension that provides a corresponding task provider?`,
        );
        return undefined;
    }
    const configures = createTaskIdentifier({ ...external, type }, schema, (message) => problems.push(message));
    if (configures === undefined) {
        problems.push(
            `Error: the task configuration '${JSON.stringify(external)}' is using an unknown type. The task configuration will be ignored.`,
        );
        return undefined;
    }
    const label = typeof external.label === "string" && external.label !== "" ? external.label : undefined;
    return {
        _id: `${schema.extensionId}.${configures._key}`,
        _label: label ?? fallbackLabel(configures, schema),
        type,
        configures,
        config,
        customization: customizationFrom(external, label, config.source, platform, matchers, problems),
        element: external,
    };
}

/** Label of an entry without `label`, as upstream. */
function fallbackLabel(configures: Json, schema: ITaskDefinitionSchema): string {
    const required = schema.required.map((name) => configures[name]).find((value) => Boolean(value));
    if (required === undefined) return schema.taskType;
    return `${schema.taskType}: ${typeof required === "string" ? required : JSON.stringify(required)}`;
}

function customizationFrom(
    external: Json,
    label: string | undefined,
    source: ConfiguredTaskSource,
    platform: TaskPlatform,
    matchers: IProblemMatcherLookup,
    problems: string[],
): ITaskCustomization {
    const section = external[platform];
    const os: Json = isObject(section) ? section : {};
    // Merging with empty options drops unset env/shell (as a task does with the default options).
    const options = mergeOptions(
        mergeOptions({}, optionsFrom(external.options, problems)),
        optionsFrom(os.options, problems),
    );
    const presentation = { ...presentationFrom(external.presentation), ...presentationFrom(os.presentation) };
    const name = label ?? String(external.type);
    return {
        ...(label !== undefined ? { label } : {}),
        ...(typeof external.detail === "string" ? { detail: external.detail } : {}),
        ...(typeof external.hide === "boolean" ? { hide: external.hide } : {}),
        ...groupFrom(external.group),
        ...dependenciesFrom(external, source),
        ...(typeof external.isBackground === "boolean" ? { isBackground: external.isBackground } : {}),
        ...matchersWithOs(external, os, matchers, problems),
        presentation,
        ...(Object.keys(options).length > 0 ? { options } : {}),
        runOptions: runOptionsFrom(external.runOptions, name, problems),
    };
}

/** Id, definition and execution stay from the provider's task. */
export function createCustomizedTask(contributed: ITask, configuring: IConfiguringTask): ITask {
    const custom = configuring.customization;
    const options = mergeOptions(contributed.command.options, custom.options);
    const group = custom.group ?? contributed.group;
    const detail = custom.detail ?? contributed.detail;
    return {
        ...contributed,
        _label: custom.label ?? contributed._label,
        name: custom.label ?? contributed.name,
        command: {
            ...contributed.command,
            ...(options !== undefined ? { options } : {}),
            presentation: { ...contributed.command.presentation, ...custom.presentation },
        },
        isBackground: custom.isBackground ?? contributed.isBackground,
        ...(detail !== undefined ? { detail } : {}),
        ...(custom.hide !== undefined ? { hide: custom.hide } : {}),
        ...(group !== undefined ? { group } : {}),
        ...(custom.dependsOn !== undefined ? { dependsOn: custom.dependsOn } : {}),
        ...(custom.dependsOrder !== undefined ? { dependsOrder: custom.dependsOrder } : {}),
        problemMatchers: custom.problemMatchers ?? contributed.problemMatchers,
        runOptions: custom.runOptions,
        config: configuring.config,
    };
}

function taskFrom(
    external: Json,
    runtime: RuntimeType,
    config: ITaskConfigEntry,
    idScope: string,
    platform: TaskPlatform,
    globals: IGlobals,
    matchers: IProblemMatcherLookup,
    problems: string[],
): ITask | undefined {
    const json = JSON.stringify(external, undefined, 4);
    const label = typeof external.label === "string" ? external.label : undefined;
    if (label === undefined || label === "") {
        problems.push(`Error: a task must provide a label property. The task will be ignored.\n${json}`);
        return undefined;
    }
    const parts = withPlatform(commandPartsFrom(external, problems), external, platform, problems);
    const dependencies = dependenciesFrom(external, config.source);
    if (parts.command === undefined && dependencies.dependsOn === undefined) {
        problems.push(
            `Error: the task '${label}' neither specifies a command nor a dependsOn property. The task will be ignored. Its definition is:\n${json}`,
        );
        return undefined;
    }
    // Default options are `cwd: ${workspaceFolder}` (`CommandOptions.defaults`). A task of no folder gets none: the
    // variable would fail in a multi-folder window, the task system runs it in the first folder.
    const defaults = config.source.folder === undefined ? {} : { cwd: "${workspaceFolder}" };
    const options = mergeOptions(defaults, mergeOptions(globals.options, parts.options));
    const presentation: IPresentationOptions = {
        ...DEFAULT_PRESENTATION,
        ...globals.presentation,
        ...parts.presentation,
    };
    const problemMatchers = matchersWithOs(external, platformSection(external, platform), matchers, problems);
    const id = `${WORKSPACE_TASK_ID_PREFIX}${idScope}${label}`;
    return {
        _id: id,
        _label: label,
        name: label,
        type: runtime,
        source: config.source,
        // The tasks.json task definition (upstream's `CustomTask.getDefinition`).
        definition: { type: runtime, _key: id, id },
        command: {
            runtime,
            ...(parts.command !== undefined ? { name: parts.command } : {}),
            args: parts.args ?? [],
            options,
            presentation,
        },
        isBackground: external.isBackground === true || external.isWatching === true,
        ...(typeof external.detail === "string" ? { detail: external.detail } : {}),
        ...(typeof external.hide === "boolean" ? { hide: external.hide } : {}),
        ...groupFrom(external.group),
        ...dependencies,
        problemMatchers: problemMatchers.problemMatchers ?? [],
        hasDefinedMatchers: problemMatchers.problemMatchers !== undefined,
        runOptions: runOptionsFrom(external.runOptions, label, problems),
        config,
    };
}

/** Upstream's `TaskDependency.from` and `DependsOrder.from`: what is neither a label nor a definition is skipped. */
function dependenciesFrom({ dependsOn, dependsOrder }: Json, source: ConfiguredTaskSource): ITaskDependencies {
    const items: readonly unknown[] = Array.isArray(dependsOn) ? (dependsOn as readonly unknown[]) : [dependsOn];
    const dependencies = items.filter(isTaskReference).map((task): ITaskDependency => ({ source, task }));
    if (dependencies.length === 0) return {};
    return { dependsOn: dependencies, ...(dependsOrder === "sequence" ? { dependsOrder } : {}) };
}

function isTaskReference(value: unknown): value is string | ITaskIdentifier {
    return typeof value === "string" || (isObject(value) && typeof value.type === "string");
}

/** Upstream's `GroupKind.from`: an unknown kind is no group. */
function groupFrom(value: unknown): { group?: ITaskGroup } {
    if (isTaskGroupId(value)) return { group: { id: value } };
    if (!isObject(value) || !isTaskGroupId(value.kind)) return {};
    const { kind, isDefault } = value;
    return {
        group: {
            id: kind,
            ...(typeof isDefault === "boolean" || typeof isDefault === "string" ? { isDefault } : {}),
        },
    };
}

function platformSection(external: Json, platform: TaskPlatform): Json {
    const section = external[platform];
    return isObject(section) ? section : {};
}

/** Upstream's `ProblemMatcherConverter.fromWithOsConfig`: the platform section's matchers replace the task's. */
function matchersWithOs(
    external: Json,
    os: Json,
    matchers: IProblemMatcherLookup,
    problems: string[],
): { problemMatchers?: readonly TaskProblemMatcher[] } {
    const value = os.problemMatcher ?? external.problemMatcher;
    return value === undefined ? {} : { problemMatchers: matchersOf(value, matchers, problems) };
}

/**
 * A name stays a name: it is resolved when the task runs (an unknown one is reported then). An inline matcher
 * is parsed here; a broken one is reported and skipped.
 */
function matchersOf(value: unknown, matchers: IProblemMatcherLookup, problems: string[]): TaskProblemMatcher[] {
    const items: readonly unknown[] = Array.isArray(value) ? (value as readonly unknown[]) : [value];
    const result: TaskProblemMatcher[] = [];
    for (const item of items) {
        if (typeof item === "string") {
            result.push(item);
            continue;
        }
        const matcher = parseProblemMatcher(isObject(item) ? item : {}, (message) => problems.push(message), matchers);
        if (matcher !== undefined) result.push(matcher);
    }
    return result;
}
