"use strict";

/** The received value is printed as a message — it shows whether the input REACHED the extension. */

/** How the answer is printed: cancellation and an empty string are distinct outcomes. */
function describe(value) {
    if (value === undefined) return "cancelled";
    if (value === "") return "«»";
    return value;
}

const SLOW_MS = 1000;
const DELAY_MS = 3000;

function delay(ms) {
    return new Promise(function (resolve) {
        setTimeout(resolve, ms);
    });
}

exports.activate = function activate(context) {
    const vscode = require("vscode");

    // The answer also goes to Output: `showInformationMessage` has no on-screen surface in Diode yet.
    // The panel opens once on activation, so it does not steal focus mid-scenario.
    const channel = vscode.window.createOutputChannel("Diode Probe");
    context.subscriptions.push(channel);
    channel.show(true);

    const show = function (text) {
        vscode.window.showInformationMessage(text);
        channel.appendLine(text);
    };

    const register = function (id, run) {
        context.subscriptions.push(vscode.commands.registerCommand(id, run));
    };


    register("diodeProbe.askName", async function () {
        const value = await vscode.window.showInputBox({
            title: "Your name",
            prompt: "How should we address you",
            placeHolder: "name",
        });
        show("Ask Name: " + describe(value));
    });

    register("diodeProbe.askNamePrefilled", async function () {
        const value = await vscode.window.showInputBox({
            title: "Your name",
            prompt: "How should we address you",
            placeHolder: "name",
            value: "Ada Lovelace",
        });
        show("Ask Name: " + describe(value));
    });

    // The overlay shows up after 3 seconds — enough time to open Quick Open
    // and check that the extension takes over the widget, and text typed in
    // the other session does not leak into its field.
    register("diodeProbe.askNameDelayed", async function () {
        await delay(DELAY_MS);
        const value = await vscode.window.showInputBox({
            title: "Your name",
            prompt: "How should we address you",
            placeHolder: "name",
        });
        show("Ask Name: " + describe(value));
    });

    // Stays open while the user looks something up in the editor.
    register("diodeProbe.askCommitMessage", async function () {
        const value = await vscode.window.showInputBox({ prompt: "Commit message", ignoreFocusOut: true });
        show("Commit: " + describe(value));
    });

    // Print the LENGTH: no need to reveal the secret, and the length shows all characters arrived.
    register("diodeProbe.askSecret", async function () {
        const value = await vscode.window.showInputBox({
            title: "Secret",
            prompt: "Typed text is masked",
            placeHolder: "password",
            password: true,
        });
        show("Secret length: " + (value === undefined ? "cancelled" : String(value.length)));
    });

    // An error blocks Enter, a warning does not.
    register("diodeProbe.askPort", async function () {
        const value = await vscode.window.showInputBox({
            title: "Port",
            prompt: "Server port",
            placeHolder: "8080",
            validateInput: function (text) {
                if (text === "") return null;
                if (!/^\d+$/.test(text)) return "Digits only";
                if (Number(text) < 1024) {
                    return {
                        message: "Port < 1024 requires root",
                        severity: vscode.InputBoxValidationSeverity.Warning,
                    };
                }
                return null;
            },
        });
        show("Port: " + describe(value));
    });

    // The validator responds with a delay: checks that the message under the field
    // is about the CURRENT text, not one of the intermediate ones.
    register("diodeProbe.askSlowValidate", async function () {
        const value = await vscode.window.showInputBox({
            title: "Slow validate",
            prompt: "Validation answers after a second",
            validateInput: async function (text) {
                await delay(SLOW_MS);
                if (text === "") return null;
                return {
                    message: "Checked: " + text,
                    severity: vscode.InputBoxValidationSeverity.Info,
                };
            },
        });
        show("Slow: " + describe(value));
    });

    // The extension closes its own overlay with a cancellation token.
    register("diodeProbe.askWithTimeout", async function () {
        const source = new vscode.CancellationTokenSource();
        const timer = setTimeout(function () {
            source.cancel();
        }, DELAY_MS);
        try {
            const value = await vscode.window.showInputBox(
                { title: "Ask With Timeout", prompt: "Closes by itself in 3 seconds" },
                source.token,
            );
            show("Ask With Timeout: " + (value === undefined ? "cancelled by token" : describe(value)));
        } finally {
            clearTimeout(timer);
            source.dispose();
        }
    });


    register("diodeProbe.pickFruit", async function () {
        const value = await vscode.window.showQuickPick(["apple", "banana", "cherry"], {
            placeHolder: "Pick a fruit",
        });
        show("Fruit: " + describe(value));
    });

    // Search by description and detail (`git checkout` pickers do this), an always-shown item and a prompt.
    register("diodeProbe.pickBranch", async function () {
        const picked = await vscode.window.showQuickPick(
            [
                { label: "main", description: "origin/main" },
                { label: "dev", description: "local", detail: "feature work", alwaysShow: true },
            ],
            { matchOnDescription: true, matchOnDetail: true, prompt: "Pick a branch" },
        );
        show("Branch: " + describe(picked === undefined ? undefined : picked.label));
    });

    register("diodeProbe.pickFileKind", async function () {
        const picked = await vscode.window.showQuickPick(
            [
                { label: "TypeScript", description: ".ts, .tsx" },
                { label: "JavaScript", description: ".js, .jsx" },
                { label: "Python", description: ".py" },
            ],
            { placeHolder: "Pick a language" },
        );
        show("Kind: " + (picked === undefined ? "cancelled" : picked.label));
    });

    /** Checked items as a string; an empty set differs from cancellation. */
    function describePicked(picked) {
        if (picked === undefined) return "cancelled";
        if (picked.length === 0) return "(empty)";
        return picked.join(", ");
    }

    register("diodeProbe.pickMany", async function () {
        const picked = await vscode.window.showQuickPick(["alpha", "beta", "gamma"], {
            placeHolder: "Check with Space",
            canPickMany: true,
        });
        show("Picked: " + describePicked(picked));
    });

    register("diodeProbe.pickManyPreselected", async function () {
        const picked = await vscode.window.showQuickPick(
            [{ label: "alpha" }, { label: "beta", picked: true }, { label: "gamma" }],
            { placeHolder: "Check with Space", canPickMany: true },
        );
        show(
            "Picked: " +
                describePicked(
                    picked === undefined
                        ? undefined
                        : picked.map(function (item) {
                              return item.label;
                          }),
                ),
        );
    });

    register("diodeProbe.pickMany100", async function () {
        const items = [];
        for (let i = 1; i <= 100; i++) items.push("item-" + String(i).padStart(3, "0"));
        const picked = await vscode.window.showQuickPick(items, {
            placeHolder: "Check with Space",
            canPickMany: true,
        });
        show("Picked: " + describePicked(picked));
    });

    // Every separator edge case: a leading one, one without a label, two in a row (the last wins), a trailing one.
    function groupedItems() {
        const separator = function (label) {
            return { label: label, kind: vscode.QuickPickItemKind.Separator };
        };
        return [
            separator("Fruits"),
            { label: "apple" },
            { label: "banana" },
            separator(""),
            { label: "carrot" },
            separator("A"),
            separator("Vegetables"),
            { label: "leek" },
            separator("Trailing"),
        ];
    }

    // Icons left of the label; an image and a missing icon leave the place blank.
    register("diodeProbe.pickRef", async function () {
        const picked = await vscode.window.showQuickPick(
            [
                { label: "main", iconPath: new vscode.ThemeIcon("git-branch", new vscode.ThemeColor("charts.green")) },
                { label: "v1.0", iconPath: new vscode.ThemeIcon("tag") },
                { iconPath: vscode.ThemeIcon.File, resourceUri: vscode.Uri.file("/repo/index.ts"), label: "" },
                { label: "image", iconPath: vscode.Uri.file("/repo/icon.svg") },
                { label: "plain" },
            ],
            { placeHolder: "Pick a ref" },
        );
        show("Ref: " + (picked === undefined ? "cancelled" : picked.label));
    });

    register("diodeProbe.pickGrouped", async function () {
        const picked = await vscode.window.showQuickPick(groupedItems(), { placeHolder: "Pick from a group" });
        show("Grouped: " + (picked === undefined ? "cancelled" : picked.label));
    });

    register("diodeProbe.pickGroupedMany", function () {
        return new Promise(function (resolve) {
            const quickPick = vscode.window.createQuickPick();
            quickPick.placeholder = "Check from the groups";
            quickPick.canSelectMany = true;
            quickPick.items = groupedItems();
            quickPick.onDidAccept(function () {
                show(
                    "Grouped many: " +
                        describePicked(
                            quickPick.selectedItems.map(function (item) {
                                return item.label;
                            }),
                        ),
                );
                quickPick.hide();
            });
            quickPick.onDidHide(function () {
                quickPick.dispose();
                resolve();
            });
            quickPick.show();
        });
    });

    // The list arrives as a promise: nothing changes on screen until it resolves.
    register("diodeProbe.pickAsync", async function () {
        const items = delay(SLOW_MS).then(function () {
            return ["loaded-1", "loaded-2", "loaded-3"];
        });
        const value = await vscode.window.showQuickPick(items, { placeHolder: "Loading the list…" });
        show("Async: " + describe(value));
    });

    register("diodeProbe.pickEmpty", async function () {
        const value = await vscode.window.showQuickPick([], { placeHolder: "The list is empty" });
        show("Empty: " + describe(value));
    });


    register("diodeProbe.askThenPick", async function () {
        const name = await vscode.window.showInputBox({ title: "Step 1", prompt: "Name" });
        const fruit = await vscode.window.showQuickPick(["apple", "banana", "cherry"], {
            placeHolder: "Step 2: fruit",
        });
        show("Both: " + describe(name) + " / " + describe(fruit));
    });

    // Shape of golang.go's `pickLazyEnum` (`Go: Maintain gopls`): the picker opens empty, items
    // arrive with a delay per query, like a server response; Enter accepts, the extension hides the picker.

    const MODULES = [
        { name: "Alpha module", path: "example.com/alpha" },
        { name: "Beta module", path: "example.com/beta" },
        { name: "Gamma tools", path: "example.com/gamma" },
    ];

    /** One step of a wizard: a live input box with Back, as multi-step extensions build them. */
    function askStep(prompt, value, validate) {
        return new Promise(function (resolve) {
            const box = vscode.window.createInputBox();
            box.title = "New Project";
            box.step = prompt === "Name" ? 1 : 2;
            box.totalSteps = 2;
            box.prompt = prompt;
            box.value = value;
            if (box.step > 1) box.buttons = [vscode.QuickInputButtons.Back];
            box.onDidChangeValue(function (text) {
                box.validationMessage = validate(text);
            });
            box.onDidTriggerButton(function (button) {
                if (button === vscode.QuickInputButtons.Back) {
                    resolve({ back: true });
                    box.dispose();
                }
            });
            box.onDidAccept(function () {
                if (box.validationMessage) return;
                // Resolve first: dispose fires onDidHide on a visible box, as upstream.
                resolve({ value: box.value });
                box.dispose();
            });
            box.onDidHide(function () {
                resolve({ cancelled: true });
                box.dispose();
            });
            box.show();
        });
    }

    register("diodeProbe.wizard", async function () {
        const answers = { name: "demo", group: "com.example" };
        const lowercase = function (text) {
            return /^[a-z.]*$/.test(text) ? undefined : "Lowercase only";
        };
        let step = 1;
        while (step <= 2) {
            const prompt = step === 1 ? "Name" : "Group";
            const key = step === 1 ? "name" : "group";
            const answer = await askStep(prompt, answers[key], lowercase);
            if (answer.cancelled) {
                show("Wizard: cancelled");
                return;
            }
            if (answer.back) {
                step--;
                continue;
            }
            answers[key] = answer.value;
            step++;
        }
        show("Wizard: " + answers.group + ":" + answers.name);
    });

    // One button per place: Back and Refresh in the title, an image button to the right of the field, a toggle in it.
    register("diodeProbe.buttons", function () {
        const quickPick = vscode.window.createQuickPick();
        quickPick.title = "Symbols";
        quickPick.placeholder = "Find a symbol";
        quickPick.items = [{ label: "alpha" }, { label: "beta" }];
        quickPick.buttons = [
            vscode.QuickInputButtons.Back,
            { iconPath: new vscode.ThemeIcon("refresh"), tooltip: "Refresh" },
            {
                iconPath: vscode.Uri.joinPath(context.extensionUri, "all.svg"),
                tooltip: "Show all",
                location: vscode.QuickInputButtonLocation.Inline,
            },
            {
                iconPath: new vscode.ThemeIcon("case-sensitive"),
                location: vscode.QuickInputButtonLocation.Input,
                toggle: { checked: false },
            },
        ];
        quickPick.onDidTriggerButton(function (button) {
            if (button === vscode.QuickInputButtons.Back) {
                quickPick.dispose();
                return;
            }
            show("Button: " + String(button.tooltip ?? button.toggle?.checked));
        });
        quickPick.show();
    });

    // A list of recent files: a click on an item's ✕ removes it, its pin is a toggle.
    register("diodeProbe.itemButtons", function () {
        const quickPick = vscode.window.createQuickPick();
        quickPick.title = "Recent";
        quickPick.placeholder = "Open a recent file";
        quickPick.items = ["a.ts", "b.ts", "c.ts"].map(function (label) {
            return {
                label: label,
                description: "src",
                buttons: [
                    { iconPath: new vscode.ThemeIcon("pin"), tooltip: "Pin", toggle: { checked: false } },
                    { iconPath: new vscode.ThemeIcon("close"), tooltip: "Remove" },
                ],
            };
        });
        quickPick.onDidTriggerItemButton(function (e) {
            if (e.button.toggle) {
                show("Pinned " + e.item.label + ": " + e.button.toggle.checked);
                return;
            }
            quickPick.items = quickPick.items.filter(function (item) {
                return item !== e.item;
            });
            show("Removed " + e.item.label);
        });
        quickPick.onDidAccept(function () {
            show("Opened " + quickPick.selectedItems[0].label);
            quickPick.dispose();
        });
        quickPick.show();
    });

    // A wizard that loads its first step and saves on its second: busy while it works, disabled while it saves.
    register("diodeProbe.saveRemote", async function () {
        const pick = vscode.window.createQuickPick();
        pick.title = "Save Remote";
        pick.placeholder = "Loading remotes";
        pick.busy = true;
        pick.show();
        await delay(2000);
        pick.items = [{ label: "origin" }, { label: "upstream" }];
        pick.placeholder = "Pick a remote";
        pick.busy = false;
        pick.onDidAccept(function () {
            const remote = pick.selectedItems[0].label;
            pick.dispose();
            const box = vscode.window.createInputBox();
            box.title = "Save Remote";
            box.prompt = "Alias for " + remote;
            box.onDidAccept(async function () {
                box.enabled = false;
                box.busy = true;
                box.prompt = "Saving, please wait";
                await delay(DELAY_MS);
                box.enabled = true;
                box.busy = false;
                box.prompt = "Saved " + box.value + ", edit it or press Escape";
            });
            box.onDidHide(function () {
                show("Alias: " + box.value);
                box.dispose();
            });
            box.show();
        });
    });

    register("diodeProbe.lazyPick", function () {
        return new Promise(function (resolve) {
            const quickPick = vscode.window.createQuickPick();
            quickPick.title = "Lazy enum";
            quickPick.placeholder = "Type to search modules";
            quickPick.matchOnDescription = true;
            let timer;
            let accepted = false;
            const search = function (query) {
                quickPick.busy = true;
                clearTimeout(timer);
                timer = setTimeout(function () {
                    quickPick.items = MODULES.filter(function (m) {
                        return m.path.includes(query.toLowerCase());
                    }).map(function (m) {
                        return { label: "$(package) " + m.name, detail: m.path, path: m.path };
                    });
                    quickPick.prompt = query === "" ? "All modules" : "Matches for \"" + query + "\"";
                    quickPick.busy = false;
                }, 300);
            };
            quickPick.onDidChangeValue(search);
            quickPick.onDidAccept(function () {
                const selection = quickPick.selectedItems[0];
                accepted = true;
                show("Lazy: " + (selection ? selection.path : "(none)"));
                quickPick.hide();
            });
            quickPick.onDidHide(function () {
                if (!accepted) show("Lazy: cancelled");
                quickPick.dispose();
                resolve();
            });
            quickPick.show();
            search("");
        });
    });

    // Shape of golang.go's "Go: Choose Go Environment → Choose from file browser".
    register("diodeProbe.openDialog", async function () {
        const folders = vscode.workspace.workspaceFolders;
        const picked = await vscode.window.showOpenDialog({
            canSelectFiles: true,
            canSelectFolders: false,
            canSelectMany: false,
            defaultUri: folders ? folders[0].uri : undefined,
            title: "Pick a file",
        });
        show("Opened: " + (picked && picked.length === 1 ? picked[0].fsPath : "(cancelled)"));
    });
};

exports.deactivate = function deactivate() {};
