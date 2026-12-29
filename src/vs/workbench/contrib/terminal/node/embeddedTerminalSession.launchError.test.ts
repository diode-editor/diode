import { describe, expect, it } from "vitest";

import { EmbeddedTerminalSession } from "./embeddedTerminalSession.ts";

// A string of arguments is what the real node-pty refuses on Linux and macOS.

const LAUNCH_ERROR = "A native exception occurred during launch (args as a string is not supported on unix.)";

function awaitExit(session: EmbeddedTerminalSession): Promise<number> {
    return new Promise<number>((resolve) => {
        const sub = session.onExit((code) => {
            sub.dispose();
            resolve(code);
        });
    });
}

describe("EmbeddedTerminalSession — node-pty refuses to launch", () => {
    it("[api:TerminalOptions.shellArgs] a string: no process, the exit comes after the constructor, the input goes nowhere", async () => {
        const session = new EmbeddedTerminalSession({
            cols: 40,
            rows: 4,
            shell: "/bin/sh",
            args: "-c 'echo a b'",
            cwd: "/",
        });
        expect(session.launchError).toBe(LAUNCH_ERROR);
        expect(session.pid).toBeUndefined();
        await awaitExit(session);
        session.write("x");
        session.resize(50, 5);
        await expect(session.getCwd()).resolves.toBe("/");
        session.dispose();
    });

    it("relaunch: a good one clears the error, a refused one has no pid of the previous process", async () => {
        const session = new EmbeddedTerminalSession({ cols: 40, rows: 4, shell: "/bin/sh", args: "-c true" });
        await awaitExit(session);

        const exited = awaitExit(session);
        session.relaunch({ shell: "/bin/sh", args: ["-c", "exit 4"] });
        expect(session.launchError).toBeUndefined();
        expect(session.pid).toBeGreaterThan(0);
        expect(await exited).toBe(4);

        const refused = awaitExit(session);
        session.relaunch({ shell: "/bin/sh", args: "-c true" });
        expect(session.launchError).toBe(LAUNCH_ERROR);
        expect(session.pid).toBeUndefined();
        await refused;
        session.dispose();
    });
});
