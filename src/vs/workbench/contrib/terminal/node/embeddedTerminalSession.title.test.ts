import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Emitter } from "../../../../base/common/event.ts";
import type * as PlatformModule from "../../../../base/common/platform.ts";
import { OperatingSystem } from "../../../../base/common/platform.ts";

import { EmbeddedTerminalSession, TITLE_POLL_INTERVAL_MS } from "./embeddedTerminalSession.ts";

// Upstream `_setupTitlePolling`. A fake pty scripts the foreground process; the real one is in
// embeddedTerminalSession.titleShell.test.ts.

interface FakePty {
    process: string | undefined;
    reads: number;
    exit(): void;
}

const fake = vi.hoisted(() => ({ ptys: [] as FakePty[], os: undefined as PlatformModule.OperatingSystem | undefined }));

vi.mock("../../../../base/common/platform.ts", async (importOriginal) => {
    const original = await importOriginal<typeof PlatformModule>();
    return { ...original, currentOperatingSystem: () => fake.os };
});

vi.mock("./loadNodePty.ts", () => ({
    loadNodePty: () => ({
        spawn: () => {
            const exit = new Emitter<{ exitCode: number }>();
            const control: FakePty = {
                process: "/bin/bash",
                reads: 0,
                exit: () => {
                    exit.fire({ exitCode: 0 });
                },
            };
            fake.ptys.push(control);
            return {
                pid: 1,
                get process() {
                    control.reads++;
                    return control.process;
                },
                onData: new Emitter<string>().event,
                onExit: exit.event,
                kill: () => undefined,
            };
        },
    }),
}));

async function start(): Promise<{ session: EmbeddedTerminalSession; titles: string[] }> {
    const session = new EmbeddedTerminalSession({ cols: 40, rows: 4 });
    const titles: string[] = [];
    session.onDidChangeProcessTitle((title) => titles.push(title));
    await session.xtermReady;
    return { session, titles };
}

const poll = (times = 1): void => {
    vi.advanceTimersByTime(TITLE_POLL_INTERVAL_MS * times);
};

describe("EmbeddedTerminalSession — title of the foreground process", () => {
    beforeEach(() => {
        fake.os = OperatingSystem.Linux;
        vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout"] });
    });

    afterEach(() => {
        fake.ptys.length = 0;
        vi.useRealTimers();
    });

    it("is reported once per change, no more often than the poll", async () => {
        const { session, titles } = await start();
        const [pty] = fake.ptys;
        poll(3);
        expect(titles).toStrictEqual(["/bin/bash"]);
        pty.process = "vim";
        vi.advanceTimersByTime(TITLE_POLL_INTERVAL_MS - 1);
        expect(titles).toStrictEqual(["/bin/bash"]);
        vi.advanceTimersByTime(1);
        poll(2);
        pty.process = "/bin/bash";
        poll();
        expect(titles).toStrictEqual(["/bin/bash", "vim", "/bin/bash"]);
        session.dispose();
    });

    it("a failed lookup (`undefined` on macOS) keeps the last title", async () => {
        const { session, titles } = await start();
        const [pty] = fake.ptys;
        poll();
        pty.process = undefined;
        poll();
        pty.process = "/bin/bash";
        poll();
        expect(titles).toStrictEqual(["/bin/bash"]);
        session.dispose();
    });

    it("the poll stops when the process exits and starts again with a relaunched one", async () => {
        const { session, titles } = await start();
        const [first] = fake.ptys;
        poll();
        first.exit();
        expect(vi.getTimerCount()).toBe(1); // only the wait for the last output
        first.process = "late";
        poll(5);
        expect(first.reads).toBe(1);

        session.relaunch({});
        fake.ptys[1].process = "/bin/zsh";
        poll();
        expect(titles).toStrictEqual(["/bin/bash", "/bin/zsh"]);
        session.dispose();
    });

    it("Windows: no poll, node-pty's `process` is not the foreground one there", async () => {
        fake.os = OperatingSystem.Windows;
        const { session, titles } = await start();
        expect(vi.getTimerCount()).toBe(0);
        poll(2);
        expect(titles).toStrictEqual([]);
        session.dispose();
    });

    it("disposing the session leaves no timer behind", async () => {
        const { session } = await start();
        expect(vi.getTimerCount()).toBe(1);
        session.dispose();
        expect(vi.getTimerCount()).toBe(0);
    });
});
