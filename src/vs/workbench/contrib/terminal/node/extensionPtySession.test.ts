import type { TerminalCell } from "@tuidom/core/common/iTerminalSurface";
import { describe, expect, it, vi } from "vitest";

import { ExtensionPtySession } from "./extensionPtySession.ts";

// Emulator over an extension pty — real @xterm/headless, no process.

function row(session: ExtensionPtySession, y: number, width: number): string {
    const out: TerminalCell = { char: "", fg: 0, bg: 0, style: 0, width: 1 };
    let text = "";
    for (let x = 0; x < width; x++) {
        if (session.readCell(x, y, out)) text += out.char;
    }
    return text.trimEnd();
}

function make() {
    const onInput = vi.fn<(data: string) => void>();
    const onResize = vi.fn<(cols: number, rows: number) => void>();
    const session = new ExtensionPtySession({ cols: 30, rows: 4, name: "Bazel Build Status", onInput, onResize });
    return { session, onInput, onResize };
}

describe("ExtensionPtySession — emulator without a process", () => {
    it("feed draws extension output into the grid (ANSI colors handled by the emulator); name instead of shell, no pid", async () => {
        const { session } = make();
        expect(session.shell).toBe("Bazel Build Status");
        expect(session.pid).toBeUndefined();
        const updated = vi.fn();
        session.onUpdate(updated);
        session.feed("\u001b[32mgreen\u001b[0m\r\nplain");
        await vi.waitFor(() => {
            expect(row(session, 0, 30)).toBe("green");
            expect(row(session, 1, 30)).toBe("plain");
        });
        expect(updated).toHaveBeenCalled();
        session.dispose();
    });

    it("user typing goes to onInput, resize to onResize; the same size is a no-op", () => {
        const { session, onInput, onResize } = make();
        session.write("abc");
        session.resize(30, 4);
        session.resize(50, 10);
        expect(onInput).toHaveBeenCalledWith("abc");
        expect(onResize.mock.calls).toStrictEqual([[50, 10]]);
        session.dispose();
    });

    it("[api:Terminal.state] input reports onDidInput after it reached the pty; after exit only onDidInputAfterExit", () => {
        const { session, onInput } = make();
        const order: string[] = [];
        onInput.mockImplementation((data) => order.push(`pty ${data}`));
        session.onDidInput(() => order.push("input"));
        session.onDidInputAfterExit(() => order.push("after exit"));
        session.write("a");
        session.exit(0);
        session.write("b");
        expect(order).toStrictEqual(["pty a", "input", "after exit"]);
        session.dispose();
    });

    it("exit: onExit with the code (undefined → 0) once; afterwards no output, input or resize", async () => {
        const { session, onInput, onResize } = make();
        const exits = vi.fn();
        session.onExit(exits);
        session.exit(undefined);
        session.exit(5);
        expect(session.isExited).toBe(true);
        // The event waits for the emulator to parse the output written before the exit.
        await vi.waitFor(() => {
            expect(exits.mock.calls).toStrictEqual([[0]]);
        });
        session.feed("late");
        session.write("x");
        session.resize(60, 12);
        await new Promise((r) => setTimeout(r, 20));
        expect(row(session, 0, 30)).toBe("");
        expect(onInput).not.toHaveBeenCalled();
        expect(onResize).not.toHaveBeenCalled();
        session.dispose();
    });

    it("exit with a code passes it as is", async () => {
        const { session } = make();
        const exits = vi.fn();
        session.onExit(exits);
        session.exit(3);
        await vi.waitFor(() => {
            expect(exits).toHaveBeenCalledWith(3);
        });
        session.dispose();
    });

    it("resize: the same size is a no-op; one side changed — the emulator and pty learn about it", async () => {
        const { session, onResize } = make(); // 30x4
        session.resize(30, 4);
        session.resize(30, 6);
        session.resize(40, 6);
        session.resize(0, 6);
        session.resize(40, -1);
        expect(onResize.mock.calls).toStrictEqual([
            [30, 6],
            [40, 6],
        ]);
        // The emulator got wider: a 35-character line doesn't wrap.
        session.feed("x".repeat(35));
        await vi.waitFor(() => {
            expect(row(session, 0, 40)).toBe("x".repeat(35));
        });
        session.dispose();
    });

    it("cursor: position after output; a line up to the edge (wrap pending) — no cursor", async () => {
        const { session } = make(); // 30x4
        session.feed("abc\r\nde");
        await vi.waitFor(() => {
            expect(session.getCursor()).toStrictEqual({ x: 2, y: 1 });
        });
        session.feed(`\r${"y".repeat(30)}`);
        await vi.waitFor(() => {
            expect(session.getCursor()).toBeNull();
        });
        session.dispose();
    });

    it("mouse: silent without a program mode; with SGR mode down/move/up go to the pty", async () => {
        const { session, onInput } = make();
        expect(session.mouseEventsActive).toBe(false);
        session.sendMouse({ col: 1, row: 0, button: "left", action: "down", ctrl: false, alt: false, shift: false });
        expect(onInput).not.toHaveBeenCalled();
        session.feed("\u001b[?1003h\u001b[?1006h");
        await vi.waitFor(() => {
            expect(session.mouseEventsActive).toBe(true);
        });
        const press = { button: "left", ctrl: false, alt: false, shift: false } as const;
        session.sendMouse({ ...press, col: 2, row: 1, action: "down" });
        session.sendMouse({ ...press, col: 3, row: 1, action: "move" });
        session.sendMouse({ ...press, col: 3, row: 1, action: "up" });
        expect(onInput.mock.calls.map(([d]) => d)).toStrictEqual([
            "\u001b[<0;3;2M",
            "\u001b[<32;4;2M",
            "\u001b[<0;4;2m",
        ]);
        session.dispose();
    });
});

describe("[api:Pseudoterminal.onDidOverrideDimensions] ExtensionPtySession — a grid smaller than the widget", () => {
    it("the grid is min(max(override, 2), real) per axis, 0 is not overridden; the pty hears only real sizes", async () => {
        const { session, onResize } = make(); // 30x4
        await session.xtermReady;
        const grids: unknown[] = [];
        session.onDidChangeDimensions(() => grids.push(session.dimensions));
        const updated = vi.fn();
        session.onUpdate(updated);

        session.overrideDimensions(10, 3);
        expect(updated).toHaveBeenCalledTimes(1);
        session.overrideDimensions(10, 3);
        expect(updated).toHaveBeenCalledTimes(1);
        session.overrideDimensions(1, 1);
        session.overrideDimensions(100, 100);
        session.overrideDimensions(20, 0);
        session.overrideDimensions(0, 3);
        expect(grids).toStrictEqual([
            { cols: 10, rows: 3 },
            { cols: 2, rows: 2 },
            { cols: 30, rows: 4 },
            { cols: 20, rows: 4 },
            { cols: 30, rows: 3 },
        ]);
        expect(session.buffer).toMatchObject({ cols: 30, rows: 3 });
        expect(onResize).not.toHaveBeenCalled();
        session.dispose();
    });

    it("a widget resize recomputes the grid and reports the real size, also when the grid stays", () => {
        const { session, onResize } = make(); // 30x4
        session.overrideDimensions(40, 10);
        expect(session.dimensions).toStrictEqual({ cols: 30, rows: 4 });
        session.resize(100, 20);
        expect(session.dimensions).toStrictEqual({ cols: 40, rows: 10 });
        session.resize(100, 20);
        session.resize(90, 20);
        expect(session.dimensions).toStrictEqual({ cols: 40, rows: 10 });
        session.resize(35, 20);
        expect(session.dimensions).toStrictEqual({ cols: 35, rows: 10 });
        expect(onResize.mock.calls).toStrictEqual([
            [100, 20],
            [90, 20],
            [35, 20],
        ]);
        session.dispose();
    });

    it("an override before the emulator loads applies to the output waiting for it", async () => {
        const { session } = make(); // 30x4
        session.overrideDimensions(10, 0);
        session.feed("#".repeat(15));
        await vi.waitFor(() => {
            expect([row(session, 0, 30), row(session, 1, 30)]).toStrictEqual(["#".repeat(10), "#".repeat(5)]);
        });
        session.dispose();
    });

    it("scrolled up, nothing shows below the grid", async () => {
        const { session } = make(); // 30x4
        session.overrideDimensions(0, 2);
        session.feed("a\r\nb\r\nc\r\nd");
        await vi.waitFor(() => {
            expect(row(session, 1, 30)).toBe("d");
        });
        session.scrollLines(-2);
        expect([0, 1, 2, 3].map((y) => row(session, y, 30))).toStrictEqual(["a", "b", "", ""]);
        session.dispose();
    });

    it("mouse reports past the grid's edges are clamped to it: a press and its release always come in a pair", async () => {
        const { session, onInput } = make(); // 30x4
        session.overrideDimensions(10, 2);
        session.feed("\x1b[?1002h\x1b[?1006h");
        await vi.waitFor(() => {
            expect(session.mouseEventsActive).toBe(true);
        });
        const left = { button: "left", ctrl: false, alt: false, shift: false } as const;
        session.sendMouse({ ...left, col: 20, row: 3, action: "down" });
        session.sendMouse({ ...left, col: 9, row: 1, action: "up" });
        session.sendMouse({ ...left, col: 3, row: 1, action: "down" });
        session.sendMouse({ ...left, col: -5, row: -1, action: "up" });
        expect(onInput.mock.calls.map(([data]) => data)).toStrictEqual([
            "\x1b[<0;10;2M",
            "\x1b[<0;10;2m",
            "\x1b[<0;4;2M",
            "\x1b[<0;1;1m",
        ]);
        session.dispose();
    });
});
