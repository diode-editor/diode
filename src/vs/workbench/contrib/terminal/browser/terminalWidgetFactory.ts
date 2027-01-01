import type { ITerminalSurface } from "@tuidom/core/common/iTerminalSurface";
import { TerminalViewElement } from "@tuidom/elements/terminal/terminalViewElement";

import { Emitter } from "../../../../base/common/event.ts";
import { token } from "../../../../platform/instantiation/common/diContainer.ts";
import type { ITerminalBuffer } from "../common/terminalBuffer.ts";

import type { ITerminalInstance } from "./terminalService.ts";

/**
 * Builds the widget of an instance for the TERMINAL view or an editor tab. The seam lets terminal contributions
 * (file links, the selection) decorate the session the widget renders; a new widget per host, the session stays
 * the same.
 */
export type TerminalWidgetFactory = (instance: ITerminalInstance) => TerminalViewElement;

export const TerminalWidgetFactoryDIToken = token<TerminalWidgetFactory>("TerminalWidgetFactory");

export const createPlainTerminalWidget: TerminalWidgetFactory = (instance) => new TerminalViewElement(instance.session);

/** The widget of a decorated terminal. */
export class TerminalWidgetElement extends TerminalViewElement {
    private readonly onDidHideEmitter = new Emitter<void>();
    /** Off the screen: another terminal or editor tab took its place, or it was closed. */
    public readonly onDidHide = this.onDidHideEmitter.event;

    protected override onDidDisconnect(): void {
        this.onDidHideEmitter.fire();
    }
}

/** What a decorator wraps and returns: the widget's surface with the emulator buffer behind it. */
export interface ITerminalDecoratedSurface extends ITerminalSurface {
    readonly buffer?: ITerminalBuffer | undefined;
}

export interface ITerminalSurfaceDecoration {
    readonly surface: ITerminalDecoratedSurface;
    /** Wires the decoration to the widget built over the outermost surface. */
    attach(widget: TerminalWidgetElement): void;
}

/** A terminal contribution over the widget's surface; it wraps `inner`, the session or an earlier decoration. */
export interface ITerminalSurfaceDecorator {
    decorate(instance: ITerminalInstance, inner: ITerminalDecoratedSurface): ITerminalSurfaceDecoration;
}

/** Each decorator wraps the previous one: the last one sees the widget's events first. */
export function createDecoratedTerminalWidget(
    instance: ITerminalInstance,
    decorators: readonly ITerminalSurfaceDecorator[],
): TerminalViewElement {
    let surface: ITerminalDecoratedSurface = instance.session;
    const decorations: ITerminalSurfaceDecoration[] = [];
    for (const decorator of decorators) {
        const decoration = decorator.decorate(instance, surface);
        decorations.push(decoration);
        surface = decoration.surface;
    }
    const widget = new TerminalWidgetElement(surface);
    for (const decoration of decorations) decoration.attach(widget);
    return widget;
}
