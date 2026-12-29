import { Size } from "@tuidom/core/common/geometryPromitives";
import { TUIElement } from "@tuidom/core/dom/tuiElement";
import type { MouseAction, MouseButton, MouseToken } from "@tuidom/core/input/rawTerminalToken";
import { BodyElement } from "@tuidom/elements/body/bodyElement";
import { VFlexElement, vflexFill, vflexFixed } from "@tuidom/elements/layout/vFlexElement";
import { TextLabelElement } from "@tuidom/elements/text/textLabelElement";
import { vi } from "vitest";

import { NULL_LANGUAGE_SERVICE } from "../vs/editor/common/languages/iLanguageService.ts";
import { CommandRegistry } from "../vs/platform/commands/common/commandRegistry.ts";
import { KeybindingRegistry, parseKeybinding } from "../vs/platform/keybinding/common/keybindingRegistry.ts";
import {
    createStatusBarHarness,
    type StatusBarHarness,
} from "../vs/workbench/browser/parts/statusbar/statusBarComponent.testUtils.ts";
import type { ManagedHoverService } from "../vs/workbench/services/hover/browser/managedHoverService.ts";
import { OpenerService } from "../vs/workbench/services/opener/browser/openerService.ts";
import type {
    IStatusBarEntry,
    IStatusBarEntryHandle,
} from "../vs/workbench/services/statusbar/common/statusBarService.ts";

import { createManagedHover } from "./managedHover.ts";
import { TestApp } from "./TestApp.ts";
import { createTestConfigurationService } from "./testConfigurationService.ts";

/** Receives the keys the popup lets through, like the editor under it. */
export class KeySink extends TUIElement {
    public readonly typed: string[] = [];
    /** Keys whose keydown the widget handles and stops, as a list stops its arrows. */
    public readonly consumes = new Set<string>();

    public constructor() {
        super();
        this.focusable = true;
        this.addEventListener("keydown", (event) => {
            if (this.consumes.has(event.key)) event.stopPropagation();
        });
        this.addEventListener("keypress", (event) => {
            this.typed.push(event.key);
        });
    }
}

/** Mouse tokens are 1-based, screen coordinates are 0-based. */
export function mouse(x: number, y: number, action: MouseAction = "move", button: MouseButton = "none"): MouseToken {
    return {
        kind: "mouse",
        button,
        x: x + 1,
        y: y + 1,
        action,
        shiftKey: false,
        altKey: false,
        ctrlKey: false,
        raw: "",
    };
}

export interface IHarness {
    readonly app: TestApp;
    readonly body: BodyElement;
    readonly bar: StatusBarHarness;
    readonly hover: ManagedHoverService;
    readonly sink: KeySink;
    /** Links run through a real opener: commands here, URLs to `external`, files to `files`. */
    readonly commands: CommandRegistry;
    readonly external: string[];
    readonly files: string[];
    readonly size: Size;
    add(entry: Partial<IStatusBarEntry> & { id: string }): IStatusBarEntryHandle;
    /** Screen cells of the entry's segment, edge spaces included. */
    cellsOf(id: string): number[];
    moveTo(id: string, offset?: number): void;
    /** Press and release on the entry. */
    press(id: string, button: MouseButton): void;
    moveAway(): void;
    rows(): string[];
    /** The popup's rows, border included; empty when closed. */
    popup(): string[];
    popupBox(): { x: number; y: number; width: number; height: number } | null;
    setDelay(ms: number): void;
}

export function setup(size = new Size(60, 12), settings: Record<string, unknown> = {}): IHarness {
    const body = new BodyElement();
    const app = TestApp.create(body, size);
    const configuration = createTestConfigurationService(settings);
    const keybindings = new KeybindingRegistry();
    keybindings.register(parseKeybinding("ctrl+p"), "workbench.action.quickOpen");
    const commands = new CommandRegistry();
    const external: string[] = [];
    const files: string[] = [];
    const opener = new OpenerService(
        commands,
        {
            open: (url) => {
                external.push(url);
                return Promise.resolve(true);
            },
        },
        {
            openFile: (path) => {
                files.push(path);
            },
        },
    );
    const hover = createManagedHover(body, app.backend, configuration, keybindings, opener);
    const bar = createStatusBarHarness(NULL_LANGUAGE_SERVICE, hover);
    const sink = new KeySink();
    const column = new VFlexElement();
    column.addChild(sink, { height: vflexFill(), width: "fill" });
    column.addChild(bar.component.view, { height: vflexFixed(1), width: "fill" });
    body.setContent(column);
    app.render();
    sink.focus();
    const row = size.height - 1;

    const labelOf = (id: string): TextLabelElement => {
        const label = app.querySelector(`#statusBarItem-${id}`);
        if (!(label instanceof TextLabelElement)) throw new Error(`no segment for "${id}"`);
        return label;
    };
    const cellsOf = (id: string): number[] => {
        const label = labelOf(id);
        return Array.from({ length: label.layoutSize.width }, (_, i) => label.globalPosition.x + i);
    };
    const popupBox = (): { x: number; y: number; width: number; height: number } | null => {
        if (!hover.isOpen()) return null;
        const { x, y } = hover.view.globalPosition;
        return { x, y, width: hover.view.layoutSize.width, height: hover.view.layoutSize.height };
    };
    const rows = (): string[] => app.backend.screenToString().split("\n");

    return {
        app,
        body,
        bar,
        hover,
        sink,
        commands,
        external,
        files,
        size,
        add: (entry) => {
            const handle = bar.statusBarService.addEntry({
                text: entry.id,
                name: entry.id,
                alignment: "left",
                priority: 100,
                ...entry,
            });
            app.render();
            return handle;
        },
        cellsOf,
        moveTo: (id, offset = 1) => {
            app.backend.simulateMouse(mouse(cellsOf(id)[offset], row));
            app.render();
        },
        press: (id, button) => {
            const x = cellsOf(id)[1];
            app.backend.simulateMouse(mouse(x, row, "press", button));
            app.backend.simulateMouse(mouse(x, row, "release", button));
            app.render();
        },
        moveAway: () => {
            app.backend.simulateMouse(mouse(size.width - 2, 0));
            app.render();
        },
        rows,
        popup: () => {
            const box = popupBox();
            if (box === null) return [];
            return rows()
                .slice(box.y, box.y + box.height)
                .map((line) => line.slice(box.x, box.x + box.width));
        },
        popupBox,
        setDelay: (ms) => {
            void configuration.updateValue("workbench.hover.delay", ms);
        },
    };
}

export function advance(h: IHarness, ms: number): void {
    vi.advanceTimersByTime(ms);
    h.app.render();
}
