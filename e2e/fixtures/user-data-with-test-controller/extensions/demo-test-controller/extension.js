// A test controller in the shape of vitest.explorer: folders and test files come on "Discover Tests", a file's
// `describe`/`it` blocks only when the file is expanded (resolveHandler, a second late, so the spinner shows).
// Its "Run" (default) and "Run (slow)" profiles write "run with <profile>" to the "Demo Tests" Output channel and
// step through the tests: a name with "fails" fails, "throws" errors, "skip" is skipped, the rest pass; each takes a
// while so the run can be seen, cancellation stops it. A change of their defaults is a line there: "Run: false". A failure's message is a markdown one for "markdown", one with
// a stack for "stack", else expected/actual; "Copy Error" (`testing/message/*`) copies it.
// "Invalidate Results" (`testing/item/context` until the result is outdated) marks the results outdated.
// Its Debug profile debugs the tests as vitest.explorer does: it starts a `demo-tests` session (an inline adapter that
// stops on the first test's line) and reports the tests passed when the session ends.
const vscode = require("vscode");

const RESOLVE_DELAY_MS = 1500;
const STEP_MS = 700;
const BLOCK = /^(\s*)(describe|it)\("([^"]+)"/;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The failure's message by the test's name; "Copy Error" is offered on each. */
const failureOf = (test) => {
    let message;
    if (test.label.includes("markdown")) {
        message = new vscode.TestMessage(
            new vscode.MarkdownString("## Snapshot mismatch\n\n- **expected** `3`\n- **received** `2`"),
        );
    } else if (test.label.includes("stack")) {
        message = new vscode.TestMessage("TypeError: Cannot read properties of undefined (reading 'x')");
        message.stackTrace = [
            new vscode.TestMessageStackFrame(`at ${test.label}`, test.uri, test.range.start),
            new vscode.TestMessageStackFrame("at processTicksAndRejections (node:internal/process/task_queues)"),
        ];
    } else {
        message = vscode.TestMessage.diff("expected 2 to equal 3", "3", "2");
    }
    message.contextValue = "demo";
    if (test.uri !== undefined) message.location = new vscode.Location(test.uri, test.range);
    return message;
};

exports.activate = (context) => {
    const controller = vscode.tests.createTestController("demo", "Demo Tests");
    context.subscriptions.push(controller);

    const resolveFile = async (item) => {
        const text = new TextDecoder().decode(await vscode.workspace.fs.readFile(item.uri));
        const suites = [item];
        text.split("\n").forEach((line, index) => {
            const match = BLOCK.exec(line);
            if (match === null) return;
            const [, indent, kind, label] = match;
            const depth = indent.length / 4;
            const parent = suites[depth];
            const test = controller.createTestItem(`${parent.id}/${label}`, label, item.uri);
            test.range = new vscode.Range(index, indent.length, index, line.length);
            if (kind === "it" && label.includes("slow")) test.description = "~2s";
            parent.children.add(test);
            suites[depth + 1] = test;
        });
    };

    controller.resolveHandler = async (item) => {
        if (item === undefined || item.uri === undefined) return;
        await sleep(RESOLVE_DELAY_MS);
        await resolveFile(item);
    };

    /** The leaves under the request's tests (the whole tree without `include`), files resolved on the way. */
    const collect = async (items, excluded, out) => {
        for (const item of items) {
            if (excluded.has(item)) continue;
            if (item.uri !== undefined && item.canResolveChildren && item.children.size === 0) await resolveFile(item);
            const children = [];
            item.children.forEach((child) => children.push(child));
            if (children.length === 0) out.push(item);
            else await collect(children, excluded, out);
        }
        return out;
    };

    const output = vscode.window.createOutputChannel("Demo Tests");
    context.subscriptions.push(output);

    const runTests =
        (stepMs) =>
        async (request, token) => {
            output.appendLine(`run with ${request.profile.label}`);
            const roots = [];
            if (request.include === undefined) controller.items.forEach((item) => roots.push(item));
            else roots.push(...request.include);
            const tests = await collect(roots, new Set(request.exclude ?? []), []);
            const run = controller.createTestRun(request);
            // The run's own output and each test's, in ANSI colors: the TEST RESULTS panel shows them.
            run.appendOutput(`\x1b[1;36m RUN \x1b[0m demo tests\r\n`);
            for (const test of tests) run.enqueued(test);
            for (const [index, test] of tests.entries()) {
                if (token.isCancellationRequested) break;
                run.started(test);
                run.appendOutput(`\x1b[33mrunning\x1b[0m ${test.label}\r\n`, undefined, test);
                await sleep(stepMs);
                if (token.isCancellationRequested) break;
                const duration = 10 * (index + 1);
                if (test.label.includes("fails")) {
                    run.appendOutput(`\x1b[31mFAIL\x1b[0m ${test.label}\r\n`, undefined, test);
                    run.failed(test, failureOf(test), duration);
                } else if (test.label.includes("throws")) {
                    run.errored(test, new vscode.TestMessage("TypeError: boom"), duration);
                } else if (test.label.includes("skip")) {
                    run.skipped(test);
                } else {
                    run.passed(test, duration);
                }
            }
            run.appendOutput(`\x1b[2m done \x1b[0m\r\n`);
            run.end();
        };
    const runProfile = controller.createRunProfile("Run", vscode.TestRunProfileKind.Run, runTests(STEP_MS), true);
    // "Execute Using Profile..." offers it next to the default one, "Test: Select Default Profile" makes it the default.
    const slowProfile = controller.createRunProfile(
        "Run (slow)",
        vscode.TestRunProfileKind.Run,
        runTests(2 * STEP_MS),
    );
    for (const profile of [runProfile, slowProfile]) {
        profile.onDidChangeDefault((isDefault) => output.appendLine(`${profile.label}: ${isDefault}`));
    }

    // "Test: Configure Test Profiles" offers it (the others have no handler).
    runProfile.configureHandler = () => {
        output.appendLine("configure run");
        output.show(true);
    };

    controller.createRunProfile(
        "Debug",
        vscode.TestRunProfileKind.Debug,
        async (request) => {
            const roots = [];
            if (request.include === undefined) controller.items.forEach((item) => roots.push(item));
            else roots.push(...request.include);
            const tests = await collect(roots, new Set(request.exclude ?? []), []);
            const run = controller.createTestRun(request);
            for (const test of tests) run.started(test);
            const ended = new Promise((resolve) => {
                const listener = vscode.debug.onDidTerminateDebugSession((session) => {
                    if (session.type !== "demo-tests") return;
                    listener.dispose();
                    resolve();
                });
            });
            const [folder] = vscode.workspace.workspaceFolders ?? [];
            const started = await vscode.debug.startDebugging(folder, {
                type: "demo-tests",
                request: "launch",
                name: "Debug Demo Tests",
                tests: tests.map((test) => ({
                    label: test.label,
                    path: test.uri?.fsPath,
                    line: test.range === undefined ? 0 : test.range.start.line,
                })),
            });
            if (started) await ended;
            for (const test of tests) run.passed(test);
            run.end();
        },
        true,
    );

    context.subscriptions.push(
        vscode.debug.registerDebugAdapterDescriptorFactory("demo-tests", {
            createDebugAdapterDescriptor(session) {
                return new vscode.DebugAdapterInlineImplementation(new TestsAdapter(vscode, session.configuration.tests));
            },
        }),
        vscode.commands.registerCommand("demoTests.discover", async () => {
            const [folder] = vscode.workspace.workspaceFolders ?? [];
            if (folder === undefined) return;
            // A folder has its uri, as vitest's do: opening a file resolves the tests over it (upstream `testsInFile`).
            const src = controller.createTestItem("src", "src", vscode.Uri.joinPath(folder.uri, "src"));
            const files = await vscode.workspace.findFiles("src/*.test.js");
            for (const uri of files) {
                const name = uri.path.slice(uri.path.lastIndexOf("/") + 1);
                const file = controller.createTestItem(name, name, uri);
                file.canResolveChildren = true;
                src.children.add(file);
            }
            controller.items.replace([src]);
        }),
        // A row's menu item gets the extension's own TestItem.
        vscode.commands.registerCommand("demoTests.updateSnapshot", (test) => {
            void vscode.window.showInformationMessage(`Update Snapshot: ${test?.label ?? "no test"}`);
        }),
        // The row's test and everything under it; from the palette or a key, all of the controller's.
        vscode.commands.registerCommand("demoTests.invalidate", (test) => {
            controller.invalidateTestResults(test === undefined ? undefined : [test]);
        }),
        // A message's menu item gets `{ test, message }`, as vitest's "Copy Error".
        vscode.commands.registerCommand("demoTests.copyError", async (arg) => {
            const text = typeof arg?.message?.message === "string" ? arg.message.message : arg?.message?.message?.value;
            await vscode.env.clipboard.writeText(text ?? "");
            void vscode.window.showInformationMessage(`Copied the error of ${arg?.test?.label ?? "no test"}`);
        }),
    );
};

/** A pretend debugger of the tests: it says which it debugs and stops on the first one's line until continued. */
class TestsAdapter {
    constructor(vscode, tests) {
        this.tests = tests;
        this.emitter = new vscode.EventEmitter();
        this.onDidSendMessage = this.emitter.event;
        this.seq = 1;
    }

    handleMessage(request) {
        if (request.type !== "request") return;
        this.emitter.fire({
            seq: this.seq++,
            type: "response",
            request_seq: request.seq,
            command: request.command,
            success: true,
            body: this.answer(request),
        });
        switch (request.command) {
            case "launch":
                this.event("initialized");
                break;
            case "configurationDone":
                this.event("output", {
                    category: "stdout",
                    output: `Debugging ${this.tests.map((test) => test.label).join(", ")}\n`,
                });
                this.event("stopped", { reason: "entry", threadId: 1, allThreadsStopped: true });
                break;
            case "continue":
            case "next":
            case "stepIn":
            case "stepOut":
            case "disconnect":
            case "terminate":
                this.event("terminated");
                break;
        }
    }

    answer(request) {
        switch (request.command) {
            case "initialize":
                return { supportsConfigurationDoneRequest: true, supportsTerminateRequest: true };
            case "threads":
                return { threads: [{ id: 1, name: "tests" }] };
            case "stackTrace": {
                const [first] = this.tests;
                const source = first.path && { name: first.path.slice(first.path.lastIndexOf("/") + 1), path: first.path };
                return {
                    stackFrames: [{ id: 1, name: first.label, line: first.line + 1, column: 5, source }],
                    totalFrames: 1,
                };
            }
            case "scopes":
                return { scopes: [] };
            case "setBreakpoints":
                return { breakpoints: (request.arguments.breakpoints || []).map((bp) => ({ verified: true, line: bp.line })) };
            default:
                return undefined;
        }
    }

    event(event, body) {
        this.emitter.fire({ seq: this.seq++, type: "event", event, body });
    }

    dispose() {}
}
