// VT emulator over @xterm/headless — the shared half of `EmbeddedTerminalSession` and
// `ExtensionPtySession`; the subclass decides where output comes from and input goes. @xterm/headless is a
// lazy chunk (like upstream `_xtermReadyPromise`): until it loads, output is queued,
// input and resize go to the process immediately, and the grid reads as empty.

import { DEFAULT_COLOR } from "@tuidom/core/common/colorUtils";
import type {
    ITerminalSurface,
    TerminalCell,
    TerminalMouseAction,
    TerminalMouseButton,
    TerminalMouseEventData,
} from "@tuidom/core/common/iTerminalSurface";
import { StyleFlags } from "@tuidom/core/common/styleFlags";
import type * as XtermModule from "@xterm/headless";
import type { IBuffer, IBufferCell, IBufferLine, Terminal } from "@xterm/headless";

import { onUnexpectedError } from "../../../../base/common/errors.ts";
import { Emitter } from "../../../../base/common/event.ts";
import { importLazyModule } from "../../../../base/common/lazyModule.ts";
import type { IDisposable } from "../../../../base/common/lifecycle.ts";
import { generateUuid } from "../../../../base/common/uuid.ts";
import {
    ShellIntegrationAddon,
    splitProcessData,
} from "../../../../platform/terminal/common/xterm/shellIntegrationAddon.ts";
import { KittyKeyboardState } from "../common/kittyKeyboardState.ts";
import type { ITerminalBuffer } from "../common/terminalBuffer.ts";
import type { ITerminalRelaunchOptions } from "../common/terminalSessionFactory.ts";
import {
    buildXtermPalette,
    DEFAULT_XTERM_PALETTE,
    type XtermPalette,
    xtermPaletteToRgb,
} from "../common/xtermPalette.ts";

export interface CoreMouseEvent {
    col: number; // 0-based
    row: number; // 0-based
    button: number; // LEFT=0 MIDDLE=1 RIGHT=2 NONE=3 WHEEL=4
    action: number; // UP=0 DOWN=1 LEFT=2 RIGHT=3 MOVE=32
    ctrl: boolean;
    alt: boolean;
    shift: boolean;
}

interface ICoreMouseService {
    triggerMouseEvent(event: CoreMouseEvent): boolean;
    readonly areMouseEventsActive: boolean;
}

// Values of the xterm CoreMouseButton/CoreMouseAction enums: the widget doesn't know about xterm.
const CORE_BUTTON: Record<Exclude<TerminalMouseButton, "wheel">, number> = { left: 0, middle: 1, right: 2, none: 3 };
const WHEEL_BUTTON = 4;
const ACTION_UP = 0;
const ACTION_DOWN = 1;
// MOVE is 32, not 4: in xterm it's the "motion" bit OR-ed into the button; with 4 the emulator
// dropped moves and encoded drag as a repeated left press.
const ACTION_MOVE = 32;
const WHEEL_ACTION: Record<"up" | "down" | "left" | "right", number> = { up: 0, down: 1, left: 2, right: 3 };

/** A new process in a reused terminal starts on a new line (upstream `'\n\x1b[G'`). */
const NEW_LINE_AT_START = "\n\x1b[G";
/** Erase screen and scrollback, cursor to home (task `presentation.clear`). */
const CLEAR_ALL = "\x1b[2J\x1b[3J\x1b[H";

/**
 * The CJS build (lazy chunk) puts the values in `default`; ESM (the tsx loader from
 * sources) has only named exports.
 */
export type XtermNamespace = { readonly default: typeof XtermModule } | typeof XtermModule;

export function xtermModuleOf(namespace: XtermNamespace): typeof XtermModule {
    return "default" in namespace ? namespace.default : namespace;
}

/** @xterm/headless is a lazy chunk: loaded on the first terminal session, not at startup. */
export function loadXterm(): Promise<XtermNamespace> {
    return importLazyModule("@xterm/headless", () => import("@xterm/headless") as Promise<XtermNamespace>);
}

export interface XtermSurfaceOptions {
    cols: number;
    rows: number;
    scrollback?: number;
    /** `TerminalOptions.shellIntegrationNonce`; absent — a fresh one. */
    shellIntegrationNonce?: string;
}

export abstract class XtermSurface implements ITerminalSurface, IDisposable {
    // `undefined` until the chunk loads and after a load failure.
    private term: Terminal | undefined;
    /** Output and, in its order, callbacks waiting for the output before them to be parsed (an exit). */
    private readonly pendingOutput: (string | (() => void))[] = [];
    private disposed = false;
    /** Never rejects: resolves on load failure too (upstream `xtermReadyPromise`). */
    public readonly xtermReady: Promise<void>;
    private readonly onUpdateEmitter = new Emitter<void>();
    private readonly onExitEmitter = new Emitter<number>();
    private readonly onDidInputAfterExitEmitter = new Emitter<void>();
    private readonly onDidInputEmitter = new Emitter<void>();
    private readonly onLineDataEmitter = new Emitter<string>();
    private readonly onWillDataEmitter = new Emitter<string>();
    private readonly onDidWriteDataEmitter = new Emitter<string>();
    private readonly onDidSendTextEmitter = new Emitter<string>();
    private readonly onDidChangeDimensionsEmitter = new Emitter<void>();
    private loading = true;
    /** While our own text (a message, a relaunch preface) is parsed: it is not output. */
    private linesMuted = false;
    // Reused cell — getCell(x, cell) doesn't allocate a new object per cell.
    private cellBuffer: IBufferCell | undefined;
    /** The emulator grid. */
    protected cols: number;
    protected rows: number;
    /** The widget's size (upstream `maxCols`/`maxRows`): the grid without an override. */
    private maxCols: number;
    private maxRows: number;
    /** Upstream `_dimensionsOverride`; 0 — the axis is not overridden. */
    private sizeOverride = { cols: 0, rows: 0 };
    private exited = false;
    // Viewport offset into scrollback, in lines up from the bottom (0 = live output).
    private viewportScrollOffset = 0;
    private palette: XtermPalette = DEFAULT_XTERM_PALETTE;
    private bufferView: ITerminalBuffer | undefined;
    private readonly kittyKeyboard = new KittyKeyboardState();
    /** `terminal.integrated.enableKittyKeyboardProtocol`; off — the sequences are ignored (upstream `vtExtensions`). */
    private kittyKeyboardEnabled = true;
    /**
     * Upstream `shellIntegrationNonce`: one per terminal, kept across relaunches. The shell gets it as `VSCODE_NONCE`
     * and sends it back to mark its sequences as trusted.
     */
    protected readonly shellIntegrationNonce: string;
    /**
     * What shell integration sequences in the output tell: commands, cwd, environment. A pty of an extension that
     * writes them gets it too, as upstream.
     */
    public readonly shellIntegration: ShellIntegrationAddon;

    protected constructor(options: XtermSurfaceOptions) {
        this.shellIntegrationNonce = options.shellIntegrationNonce ?? generateUuid();
        this.shellIntegration = new ShellIntegrationAddon(this.shellIntegrationNonce);
        this.cols = this.maxCols = options.cols;
        this.rows = this.maxRows = options.rows;
        const scrollback = options.scrollback ?? 1000;
        this.xtermReady = loadXterm()
            .then((xterm) => {
                this.loading = false;
                this.attachTerminal(xtermModuleOf(xterm), scrollback);
            })
            .catch((error: unknown) => {
                this.loading = false;
                this.failToLoad(error);
            });
    }

    /** A resize before load has already reached the process and landed in `cols`/`rows`. */
    private attachTerminal(xterm: typeof XtermModule, scrollback: number): void {
        if (this.disposed) return;
        const term = new xterm.Terminal({ cols: this.cols, rows: this.rows, allowProposedApi: true, scrollback });
        // Emulator replies (DSR/DA, mouse reports) take the input path, guarded against a dead process.
        term.onData((data) => {
            this.write(data);
        });
        // Upstream `LineDataEventAddon`: a line is complete at the line feed after it. Upstream also skips a line
        // feed onto a wrapped row, but wrapping is not a line feed: the row after one never continues a line.
        term.onLineFeed(() => {
            const buffer = term.buffer.active;
            const row = buffer.baseY + buffer.cursorY - 1;
            const line = buffer.getLine(row);
            // Stryker disable next-line ConditionalExpression: equivalent: the row before the cursor exists; the check narrows the type
            if (this.linesMuted || line === undefined) return;
            this.sendLineData(buffer, row, line);
        });
        this.attachKittyKeyboard(term);
        this.shellIntegration.activate(term);
        this.term = term;
        for (const item of this.pendingOutput.splice(0)) {
            if (typeof item === "string") this.writeToTerm(term, item);
            else term.write("", item);
        }
    }

    /**
     * @xterm/headless 6.0 has no kitty keyboard protocol: the sequences are handled here with upstream semantics
     * (see {@link KittyKeyboardState}). Off, they are swallowed without a reply, as upstream.
     */
    private attachKittyKeyboard(term: Terminal): void {
        const state = this.kittyKeyboard;
        const handle = (action: (params: (number | number[])[]) => void) => (params: (number | number[])[]) => {
            if (this.kittyKeyboardEnabled) action(params);
            // Stryker disable next-line BooleanLiteral: equivalent — @xterm/headless 6.0 has no handler of its own for these
            return true;
        };
        term.parser.registerCsiHandler(
            { prefix: "=", final: "u" },
            handle((params) => {
                state.set(param(params, 0), param(params, 1) || 1);
            }),
        );
        term.parser.registerCsiHandler(
            { prefix: "?", final: "u" },
            handle(() => {
                this.write(state.query());
            }),
        );
        term.parser.registerCsiHandler(
            { prefix: ">", final: "u" },
            handle((params) => {
                state.push(param(params, 0));
            }),
        );
        term.parser.registerCsiHandler(
            { prefix: "<", final: "u" },
            handle((params) => {
                state.pop(param(params, 0));
            }),
        );
        // Also while off: the flags are all 0 then, but the state must know the screen when it is back on.
        term.buffer.onBufferChange((buffer) => {
            state.switchScreen(buffer.type === "alternate");
        });
        // RIS and DECSTR reset the emulator, the flags too (upstream `CoreService.reset`); `false` lets xterm
        // run its own handler after ours.
        term.parser.registerEscHandler({ final: "c" }, () => {
            state.reset();
            return false;
        });
        term.parser.registerCsiHandler({ intermediates: "!", final: "p" }, () => {
            state.reset();
            return false;
        });
    }

    /**
     * Broken chunk: stop the process and exit the session with code 1 so the terminal isn't silently blank.
     * A process that already exited keeps its own code.
     */
    private failToLoad(error: unknown): void {
        const waiting = this.pendingOutput.splice(0).filter((item) => typeof item !== "string");
        onUnexpectedError(error);
        if (this.disposed) return;
        this.disposeProcess();
        for (const callback of waiting) callback();
        this.markExited(1);
    }

    /** Output written so far is parsed (or will never be: no emulator). */
    private afterOutputParsed(callback: () => void): void {
        if (this.term !== undefined) this.term.write("", callback);
        else if (this.loading) this.pendingOutput.push(callback);
        else callback();
    }

    /** Wrapped rows are joined into one line; cell text carries no escape sequences. `line` is the row `row`. */
    private sendLineData(buffer: IBuffer, row: number, line: IBufferLine): void {
        let text = line.translateToString(true);
        let current = line;
        // Stryker disable next-line EqualityOperator: equivalent: row 0 never continues a line
        for (let first = row; first > 0; first--) {
            const above = buffer.getLine(first - 1);
            // Stryker disable next-line ConditionalExpression: equivalent: the rows above an existing row exist; the check narrows the type
            if (!current.isWrapped || above === undefined) break;
            text = above.translateToString(false) + text;
            current = above;
        }
        this.onLineDataEmitter.fire(text);
    }

    /** The output's last line without a line feed is a line too (upstream sends it on dispose). */
    private flushLastLine(): void {
        if (this.term === undefined) return;
        const buffer = this.term.buffer.active;
        const row = buffer.baseY + buffer.cursorY;
        const line = buffer.getLine(row);
        // Stryker disable next-line ConditionalExpression: equivalent: the cursor row exists; the check narrows the type
        if (line === undefined || line.translateToString(true) === "") return;
        this.sendLineData(buffer, row, line);
    }

    protected abstract sendInput(data: string): void;

    protected abstract onDidResize(cols: number, rows: number): void;

    protected abstract disposeProcess(): void;

    protected abstract relaunchProcess(options: ITerminalRelaunchOptions): void;

    /**
     * Process output: reported raw ({@link onWillData}) before the emulator parses it. Each shell integration `C` and `D`
     * sequence is written on its own, so the command output stream starts and ends on them (upstream `_onProcessData`).
     */
    protected feedOutput(data: string): void {
        for (const piece of splitProcessData(data)) {
            this.onWillDataEmitter.fire(piece);
            this.writeOutput(piece, () => {
                this.shellIntegration.handleParsedData(piece);
            });
        }
    }

    /**
     * `term.write()` is async: emitUpdate runs in the write callback, after buffer.active
     * is updated, otherwise the frame lags one event behind.
     */
    private writeOutput(data: string, parsed?: () => void): void {
        if (this.term !== undefined) {
            this.writeToTerm(this.term, data, parsed);
            return;
        }
        this.pendingOutput.push(data);
        if (parsed !== undefined) this.pendingOutput.push(parsed);
    }

    private writeToTerm(term: Terminal, data: string, parsed?: () => void): void {
        term.write(data, () => {
            // New output returns the viewport to the bottom — otherwise the frame drifts against the growing baseY.
            this.viewportScrollOffset = 0;
            this.emitUpdate();
            parsed?.();
        });
    }

    /** The exit event waits until the output written before it is parsed: every line of it reaches {@link onLineData} first. */
    protected markExited(exitCode: number): void {
        if (this.exited) return;
        this.exited = true;
        this.afterOutputParsed(() => {
            this.flushLastLine();
            this.onExitEmitter.fire(exitCode);
        });
    }

    public get isExited(): boolean {
        return this.exited;
    }

    /**
     * Upstream `reuseTerminal`: the previous output stays above (or is erased with `clear`). Call after the
     * previous process exits.
     */
    public relaunch(options: ITerminalRelaunchOptions): void {
        const preface = options.clear === true ? CLEAR_ALL : NEW_LINE_AT_START;
        // The exit waited for the previous process's output to be parsed: nothing of it is still on its way.
        this.shellIntegration.reset();
        this.printMessage(options.message === undefined ? preface : `${preface}${options.message}\r\n`);
        this.exited = false;
        this.relaunchProcess(options);
    }

    /** The buffer stores palette indices, so a change recolors already printed output too. */
    public setAnsiColors(ansi: readonly number[]): void {
        this.palette = buildXtermPalette(ansi);
        this.emitUpdate();
    }

    /** Text goes to the emulator as process output; it isn't sent to the process. */
    public printMessage(text: string): void {
        // Upstream registers the line listener after `initialText` is written: a task banner is not a line.
        this.afterOutputParsed(() => {
            this.linesMuted = true;
        });
        this.writeOutput(text);
        this.afterOutputParsed(() => {
            this.linesMuted = false;
        });
    }

    /** Clamped on read: `baseY` can shrink (resize, clear) after scrolling up. */
    public get scrollOffset(): number {
        return Math.min(this.viewportScrollOffset, this.maxScrollOffset);
    }

    /** `undefined` until the emulator loads. One object over the live state: decorations read it for every cell. */
    public get buffer(): ITerminalBuffer | undefined {
        const term = this.term;
        if (term === undefined) return undefined;
        this.bufferView ??= createBufferView(this, term);
        return this.bufferView;
    }

    public get mouseEventsActive(): boolean {
        return this.term !== undefined && coreMouseService(this.term).areMouseEventsActive;
    }

    /** DECCKM (`CSI ? 1 h`): bare arrows and Home/End go to the PTY as SS3 while it is on. */
    public get applicationCursorKeys(): boolean {
        return this.term?.modes.applicationCursorKeysMode === true;
    }

    /** Kitty keyboard protocol flags the program set (`CSI > flags u`); `0` — legacy key encoding. */
    public get kittyKeyboardFlags(): number {
        return this.kittyKeyboard.flags;
    }

    /**
     * `terminal.integrated.enableKittyKeyboardProtocol`, applied to a live terminal (upstream `updateConfig`).
     * Switching it off drops the flags: the terminal is back to legacy encoding.
     */
    public setKittyKeyboardEnabled(enabled: boolean): void {
        this.kittyKeyboardEnabled = enabled;
        if (!enabled) this.kittyKeyboard.reset();
    }

    /** Shift+PageUp/PageDown page by the grid: it can be lower than the widget. */
    public get viewportRows(): number {
        return this.rows;
    }

    /** `delta < 0` scrolls up; clamped to `[0, baseY]`. */
    public scrollLines(delta: number): void {
        this.setScrollOffset(this.scrollOffset - delta);
    }

    /**
     * The row accounts for scrolling (`baseY - scrollOffset + y`). `false` for a wide-char continuation cell
     * (the head was already returned with width=2) or out of range; `out` is then untouched.
     */
    public readCell(x: number, y: number, out: TerminalCell): boolean {
        // Scrolled up, the buffer goes on below a grid smaller than the widget.
        if (this.term === undefined || y >= this.rows) return false;
        const buffer = this.term.buffer.active;
        const line = buffer.getLine(buffer.baseY - this.scrollOffset + y);
        if (!line) return false;
        const cell = line.getCell(x, this.cellBuffer);
        if (!cell) return false;
        // Stryker disable next-line AssignmentExpression,ExpressionStatement: cell reuse only saves allocations
        this.cellBuffer = cell;
        const width = cell.getWidth();
        if (width === 0) return false;
        const chars = cell.getChars();
        out.char = chars.length > 0 ? chars : " ";
        out.fg = resolveFg(cell, this.palette);
        out.bg = resolveBg(cell, this.palette);
        out.style = resolveStyle(cell);
        out.width = width;
        return true;
    }

    /**
     * `null` in scrollback (the cursor lives at the bottom) and when the line is filled to the edge:
     * xterm keeps `cursorX` at exactly `cols` until the wrap.
     */
    public getCursor(): { x: number; y: number } | null {
        if (this.term === undefined || this.scrollOffset > 0) return null;
        const { cursorX: x, cursorY: y } = this.term.buffer.active;
        if (x >= this.cols) return null;
        return { x, y };
    }

    public get dimensions(): { readonly cols: number; readonly rows: number } {
        return { cols: this.cols, rows: this.rows };
    }

    /** Keys, pastes, mouse reports and emulator replies. Any input returns the viewport to the bottom. */
    public write(data: string): void {
        if (this.deliverInput(data)) this.onDidWriteDataEmitter.fire(data);
    }

    /** Text sent on behalf of a command or an extension (upstream `sendText`), not typed into the emulator. */
    public sendText(text: string): void {
        if (this.deliverInput(text)) this.onDidSendTextEmitter.fire(text);
    }

    /** `false` — the process has exited, the input went nowhere. */
    private deliverInput(data: string): boolean {
        this.setScrollOffset(0);
        if (this.exited) {
            this.onDidInputAfterExitEmitter.fire();
            return false;
        }
        this.sendInput(data);
        this.onDidInputEmitter.fire();
        return true;
    }

    public resize(cols: number, rows: number): void {
        if (cols <= 0 || rows <= 0) return;
        if (cols === this.maxCols && rows === this.maxRows) return;
        this.maxCols = cols;
        this.maxRows = rows;
        this.fitGrid();
        if (!this.exited) this.onDidResize(cols, rows);
    }

    /** See `IExtensionPtySession.overrideDimensions`. */
    public overrideDimensions(cols: number, rows: number): void {
        this.sizeOverride = { cols, rows };
        if (this.fitGrid()) this.emitUpdate();
    }

    /** `false` — the grid already has the size. */
    private fitGrid(): boolean {
        const cols = overriddenSize(this.sizeOverride.cols, this.maxCols);
        const rows = overriddenSize(this.sizeOverride.rows, this.maxRows);
        if (cols === this.cols && rows === this.rows) return false;
        this.cols = cols;
        this.rows = rows;
        // Reflow changes the scrollback length; the `scrollOffset` getter clamps the offset.
        this.term?.resize(cols, rows);
        this.onDidChangeDimensionsEmitter.fire();
        return true;
    }

    /**
     * The emulator decides whether and how to encode a report from the program's mouse mode; col/row are 0-based.
     * It drops a cell outside the grid, so the cell is clamped as in xterm's `getMouseReportCoords`: a button pressed
     * in the grid and released past its edge is still reported as released.
     */
    public sendMouse(event: TerminalMouseEventData): void {
        // No emulator yet — so no known mouse mode, nobody to send a report to.
        if (this.term === undefined) return;
        // After exit the emulator's report hits `write`, which doesn't send to a dead process.
        coreMouseService(this.term).triggerMouseEvent({
            col: clampToGrid(event.col, this.cols),
            row: clampToGrid(event.row, this.rows),
            button: mapButton(event.button),
            action: mapAction(event.action),
            ctrl: event.ctrl,
            alt: event.alt,
            shift: event.shift,
        });
    }

    public readonly onUpdate = this.onUpdateEmitter.event;

    public readonly onExit = this.onExitEmitter.event;

    /** Input after the process exits (the "press any key to close" key of `waitOnExit`). */
    public readonly onDidInputAfterExit = this.onDidInputAfterExitEmitter.event;

    public readonly onDidInput = this.onDidInputEmitter.event;

    /** Upstream `onLineData`: each output line once it is complete, wrapped rows joined, without escape sequences. */
    public readonly onLineData = this.onLineDataEmitter.event;

    /** Upstream `onWillData`: process output as it arrives, escape sequences included, before the emulator parses it. */
    public readonly onWillData = this.onWillDataEmitter.event;

    /** Upstream `xterm.onData`: input that came through the emulator ({@link write}), not {@link sendText}. */
    public readonly onDidWriteData = this.onDidWriteDataEmitter.event;

    public readonly onDidSendText = this.onDidSendTextEmitter.event;

    /** Upstream `onDimensionsChanged`: see {@link dimensions}. */
    public readonly onDidChangeDimensions = this.onDidChangeDimensionsEmitter.event;

    public dispose(): void {
        this.disposed = true;
        this.disposeProcess();
        this.shellIntegration.dispose();
        // Stryker disable next-line OptionalChaining,CallExpression: emulator disposal isn't observable from outside
        this.term?.dispose();
    }

    private emitUpdate(): void {
        this.onUpdateEmitter.fire();
    }

    private get maxScrollOffset(): number {
        return this.term?.buffer.active.baseY ?? 0;
    }

    private setScrollOffset(value: number): void {
        const next = Math.max(0, Math.min(value, this.maxScrollOffset));
        if (next === this.viewportScrollOffset) return;
        this.viewportScrollOffset = next;
        this.emitUpdate();
    }
}

function clampToGrid(cell: number, size: number): number {
    return Math.max(0, Math.min(cell, size - 1));
}

/** Upstream `TerminalInstance.cols`/`rows`: 0 is no override. */
function overriddenSize(override: number, max: number): number {
    return override === 0 ? max : Math.min(Math.max(override, 2), max);
}

/**
 * A parameter's value (upstream `params.params[i]`); a missing one is 0. The public API puts sub-parameters in an
 * array after their parameter (`CSI 8:1;2 u` is `[8, [1], 2]`), so they don't count.
 */
function param(params: readonly (number | number[])[], index: number): number {
    return params.filter((value) => typeof value === "number").at(index) ?? 0;
}

/** The active buffer as it is now: the getters follow resizes, scrolling and switches to the alternate buffer. */
function createBufferView(surface: XtermSurface, term: Terminal): ITerminalBuffer {
    return {
        get type() {
            return term.buffer.active.type;
        },
        get cols() {
            return term.cols;
        },
        get rows() {
            return term.rows;
        },
        get viewportY() {
            return term.buffer.active.baseY - surface.scrollOffset;
        },
        get length() {
            return term.buffer.active.length;
        },
        getLine: (y) => term.buffer.active.getLine(y),
        registerMarker: () => term.registerMarker(0),
    };
}

function coreMouseService(term: Terminal): ICoreMouseService {
    // If xterm internals change, mouse tests fail instead of the wheel silently going dead.
    return (term as unknown as { _core: { coreMouseService: ICoreMouseService } })._core.coreMouseService;
}

function mapButton(button: TerminalMouseButton): number {
    return button === "wheel" ? WHEEL_BUTTON : CORE_BUTTON[button];
}

const CORE_ACTION: Readonly<Record<TerminalMouseAction, number>> = {
    down: ACTION_DOWN,
    up: ACTION_UP,
    move: ACTION_MOVE,
    wheelUp: WHEEL_ACTION.up,
    wheelDown: WHEEL_ACTION.down,
    wheelLeft: WHEEL_ACTION.left,
    wheelRight: WHEEL_ACTION.right,
};

function mapAction(action: TerminalMouseAction): number {
    return CORE_ACTION[action];
}

function resolveFg(cell: IBufferCell, palette: XtermPalette): number {
    if (cell.isFgDefault()) return DEFAULT_COLOR;
    if (cell.isFgRGB()) return cell.getFgColor(); // already 0xRRGGBB
    return xtermPaletteToRgb(cell.getFgColor(), palette); // palette index
}

function resolveBg(cell: IBufferCell, palette: XtermPalette): number {
    if (cell.isBgDefault()) return DEFAULT_COLOR;
    if (cell.isBgRGB()) return cell.getBgColor();
    return xtermPaletteToRgb(cell.getBgColor(), palette);
}

function resolveStyle(cell: IBufferCell): number {
    let style = StyleFlags.None;
    if (cell.isBold()) style |= StyleFlags.Bold;
    if (cell.isItalic()) style |= StyleFlags.Italic;
    if (cell.isUnderline()) style |= StyleFlags.Underline;
    if (cell.isDim()) style |= StyleFlags.Dim;
    if (cell.isInverse()) style |= StyleFlags.Inverse;
    if (cell.isStrikethrough()) style |= StyleFlags.Strikethrough;
    return style;
}
