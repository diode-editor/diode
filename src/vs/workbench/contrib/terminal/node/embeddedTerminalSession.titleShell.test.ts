import { describe, expect, it, vi } from "vitest";

import { EmbeddedTerminalSession } from "./embeddedTerminalSession.ts";

// REAL node-pty and bash (linux).

const WAIT = { timeout: 8000, interval: 50 };

describe("EmbeddedTerminalSession — title of a real shell's foreground process", () => {
    it("a command in the foreground gives its name, its end gives the shell's back", async () => {
        const session = new EmbeddedTerminalSession({
            cols: 80,
            rows: 6,
            shell: "/bin/bash",
            args: ["--norc", "--noprofile"],
        });
        let title = "";
        session.onDidChangeProcessTitle((next) => {
            title = next;
        });
        await vi.waitFor(() => {
            expect(title).toBe("/bin/bash");
        }, WAIT);
        session.write("cat\r");
        await vi.waitFor(() => {
            expect(title).toBe("cat");
        }, WAIT);
        session.write("\x04");
        await vi.waitFor(() => {
            expect(title).toBe("/bin/bash");
        }, WAIT);
        session.dispose();
    }, 30000);
});
