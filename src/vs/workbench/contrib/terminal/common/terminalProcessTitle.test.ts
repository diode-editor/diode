import { describe, expect, it } from "vitest";

import { OperatingSystem } from "../../../../base/common/platform.ts";

import { processTitle } from "./terminalProcessTitle.ts";

describe("processTitle", () => {
    it.each([
        ["bash", "bash"],
        ["/usr/bin/vim", "vim"],
        ["/opt/my tools/run it", "run it"],
        ["npm run build", "npm"],
        ["./bin/tool --watch", "./bin/tool"],
    ])("POSIX: %s → %s", (title, expected) => {
        expect(processTitle(OperatingSystem.Linux, title)).toBe(expected);
    });

    it("Windows: the file name without its extension", () => {
        expect(processTitle(OperatingSystem.Windows, "C:\\Program Files\\PowerShell\\pwsh.exe")).toBe("pwsh");
    });
});
