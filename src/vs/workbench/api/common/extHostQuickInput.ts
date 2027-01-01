import type * as vscode from "vscode";

import type { SubprocessRpc } from "./extHostProtocol.ts";
import { toWireThemeIcon } from "./extHostTypeConverters.ts";
import { QuickInputButtons } from "./quickInputButtons.ts";
import { EventEmitter } from "./vscodeTypes.ts";
import { type IWireQuickInputButton, type IWireQuickPickEvent, QUICK_INPUT_BACK_HANDLE } from "./wireTypes.ts";

/** `null` means "reset to undefined". */
export type PendingUpdate = Record<string, unknown>;

/**
 * Upstream `ExtHostQuickInput`: an own copy of the state; setters accumulate a diff while the input is
 * visible, and it goes to the host on a next-tick timer; `show()`/`hide()` send what has accumulated
 * immediately.
 */
export abstract class ExtHostQuickInput implements vscode.QuickInput {
    /**
     * As upstream, an untouched `true` is not sent, so the host's own default applies: the input closes on a click
     * outside until the extension assigns the property.
     */
    private ignoreFocusOutValue = true;
    private enabledValue = true;
    private busyValue = false;
    private titleValue: string | undefined;
    private stepValue: number | undefined;
    private totalStepsValue: number | undefined;
    private valueValue = "";
    private placeholderValue: string | undefined;
    private promptValue: string | undefined;
    private buttonsValue: readonly vscode.QuickInputButton[] = [];

    private visible = false;
    /** Hiding is reported to the extension once per show (upstream, #135747). */
    private expectingHide = false;
    private disposed = false;
    private updateTimer: ReturnType<typeof setTimeout> | undefined;

    private readonly onDidChangeValueEmitter = new EventEmitter<string>();
    private readonly onDidAcceptEmitter = new EventEmitter<void>();
    private readonly onDidHideEmitter = new EventEmitter<void>();
    private readonly onDidTriggerButtonEmitter = new EventEmitter<vscode.QuickInputButton>();

    public readonly onDidChangeValue = this.onDidChangeValueEmitter.event;
    public readonly onDidAccept = this.onDidAcceptEmitter.event;
    public readonly onDidHide = this.onDidHideEmitter.event;
    public readonly onDidTriggerButton = this.onDidTriggerButtonEmitter.event;

    protected constructor(
        private readonly rpc: SubprocessRpc,
        public readonly handle: number,
        private readonly onDispose: () => void,
        /** The first update creates the host's side, so it carries what is fixed for the input's life. */
        private pending: PendingUpdate = {},
    ) {}

    public get title(): string | undefined {
        return this.titleValue;
    }
    public set title(title: string | undefined) {
        this.titleValue = title;
        this.update({ title });
    }

    public get step(): number | undefined {
        return this.stepValue;
    }
    public set step(step: number | undefined) {
        this.stepValue = step;
        this.update({ step });
    }

    public get totalSteps(): number | undefined {
        return this.totalStepsValue;
    }
    public set totalSteps(totalSteps: number | undefined) {
        this.totalStepsValue = totalSteps;
        this.update({ totalSteps });
    }

    public get ignoreFocusOut(): boolean {
        return this.ignoreFocusOutValue;
    }
    public set ignoreFocusOut(ignoreFocusOut: boolean) {
        this.ignoreFocusOutValue = ignoreFocusOut;
        this.update({ ignoreFocusOut });
    }

    public get enabled(): boolean {
        return this.enabledValue;
    }
    public set enabled(enabled: boolean) {
        this.enabledValue = enabled;
        this.update({ enabled });
    }

    public get busy(): boolean {
        return this.busyValue;
    }
    public set busy(busy: boolean) {
        this.busyValue = busy;
        this.update({ busy });
    }

    public get value(): string {
        return this.valueValue;
    }
    public set value(value: string) {
        this.valueValue = value;
        this.update({ value });
    }

    public get placeholder(): string | undefined {
        return this.placeholderValue;
    }
    public set placeholder(placeholder: string | undefined) {
        this.placeholderValue = placeholder;
        this.update({ placeholder });
    }

    public get prompt(): string | undefined {
        return this.promptValue;
    }
    public set prompt(prompt: string | undefined) {
        this.promptValue = prompt;
        this.update({ prompt });
    }

    public get buttons(): readonly vscode.QuickInputButton[] {
        return this.buttonsValue;
    }
    public set buttons(buttons: readonly vscode.QuickInputButton[]) {
        this.buttonsValue = buttons.slice();
        this.update({ buttons: buttons.map((button, index) => toWireButton(button, buttonHandle(button, index))) });
    }

    public show(): void {
        this.visible = true;
        this.expectingHide = true;
        this.update({ visible: true });
    }

    public hide(): void {
        this.visible = false;
        this.update({ visible: false });
    }

    public dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.fireDidHide();
        clearTimeout(this.updateTimer);
        this.onDidChangeValueEmitter.dispose();
        this.onDidAcceptEmitter.dispose();
        this.onDidHideEmitter.dispose();
        this.onDidTriggerButtonEmitter.dispose();
        this.disposeEmitters();
        this.onDispose();
        this.rpc.notify("window.quickPick.dispose", { handle: this.handle });
    }

    public acceptEvent(event: IWireQuickPickEvent): void {
        switch (event.kind) {
            case "changeValue":
                this.valueValue = event.value;
                this.onDidChangeValueEmitter.fire(event.value);
                break;
            case "accept":
                this.onDidAcceptEmitter.fire();
                break;
            case "hide":
                // Visibility is NOT cleared, as upstream: the response to a previous hide() may
                // arrive during the next show. The cost: after Escape `dispose()` fires a second onDidHide.
                this.fireDidHide();
                break;
            case "triggerButton": {
                const button = this.buttonsValue.find((own, index) => buttonHandle(own, index) === event.button);
                // Late: the extension has replaced its buttons since the click.
                if (button === undefined) break;
                switchToggle(button, event.checked);
                this.onDidTriggerButtonEmitter.fire(button);
                break;
            }
            // Stryker disable next-line ConditionalExpression: equivalent — the branch only breaks, and no event is handled after it
            default:
                break;
        }
    }

    protected disposeEmitters(): void {
        // A flavor without emitters of its own has nothing to do.
    }

    protected update(properties: PendingUpdate): void {
        if (this.disposed) return;
        for (const [key, value] of Object.entries(properties)) {
            this.pending[key] = value === undefined ? null : value;
        }
        if ("visible" in this.pending) {
            clearTimeout(this.updateTimer);
            this.updateTimer = undefined;
            this.dispatchUpdate();
        } else if (this.visible && this.updateTimer === undefined) {
            this.updateTimer = setTimeout(() => {
                this.updateTimer = undefined;
                this.dispatchUpdate();
            }, 0);
        }
    }

    private fireDidHide(): void {
        if (!this.expectingHide) return;
        // Upstream: show→hide→show→hide = two events.
        this.expectingHide = this.visible;
        this.onDidHideEmitter.fire();
    }

    private dispatchUpdate(): void {
        this.rpc.notify("window.quickPick.update", { ...this.pending, handle: this.handle });
        this.pending = {};
    }
}

function buttonHandle(button: vscode.QuickInputButton, index: number): number {
    return button === QuickInputButtons.Back ? QUICK_INPUT_BACK_HANDLE : index;
}

/** The extension reads `toggle.checked` in its listener, so this goes before the event. */
export function switchToggle(button: vscode.QuickInputButton, checked: boolean | undefined): void {
    if (checked !== undefined && button.toggle) button.toggle.checked = checked;
}

export function toWireButton(button: vscode.QuickInputButton, handle: number): IWireQuickInputButton {
    return {
        handle,
        icon: toWireThemeIcon(button.iconPath)?.id,
        tooltip: button.tooltip,
        location: button.location,
        checked: button.toggle?.checked,
    };
}
