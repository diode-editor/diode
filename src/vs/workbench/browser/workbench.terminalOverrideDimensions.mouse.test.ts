import { Size } from "@tuidom/core/common/geometryPromitives";
import { TerminalViewElement } from "@tuidom/elements/terminal/terminalViewElement";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { IGNORED_SHELL_INTEGRATION_EVENTS } from "../../../TestUtils/shellIntegrationEvents.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../TestUtils/TempWorkspace.ts";
import { IConfigurationServiceDIToken } from "../../platform/configuration/common/iConfigurationServiceDIToken.ts";
import { ExtensionTerminalAdapter } from "../contrib/terminal/browser/extensionTerminalAdapter.ts";
import { TerminalEditorServiceDIToken } from "../contrib/terminal/browser/terminalEditorService.ts";
import { TerminalServiceDIToken } from "../contrib/terminal/browser/terminalService.ts";
import { ExtensionPtySession } from "../contrib/terminal/node/extensionPtySession.ts";

import { ViewsServiceDIToken } from "./parts/views/viewsService.ts";

/**
 * A program that tracks the mouse in a 40x4 grid of a bigger panel. xterm listens for the release on the whole document
 * and clamps it to the grid (`MouseService.getMouseReportCoords`), so a reported press always gets its release.
 */
describe("Workbench — mouse reports of a pty with overridden dimensions [api:Pseudoterminal.onDidOverrideDimensions]", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;
    let session: ExtensionPtySession;
    let input: string[];
    let left: number;
    let top: number;

    beforeEach(async () => {
        ws = createTempWorkspace({ prefix: "diode-terminal-override-mouse-", files: {} });
        h = createAppTestHarness({ workspaceFolder: ws.dir, size: new Size(100, 40) });
        input = [];
        const adapter = new ExtensionTerminalAdapter(
            h.container.get(TerminalServiceDIToken),
            h.container.get(ViewsServiceDIToken),
            (options) => (session = new ExtensionPtySession(options)),
            h.container.get(TerminalEditorServiceDIToken),
            h.container.get(IConfigurationServiceDIToken),
        );
        adapter.subscribe({
            opened: () => undefined,
            closed: () => undefined,
            activeChanged: () => undefined,
            ptyStart: () => undefined,
            ptyInput: (_id, data) => input.push(data),
            ptyResize: () => undefined,
            interaction: () => undefined,
            titleChanged: () => undefined,
            ...IGNORED_SHELL_INTEGRATION_EVENTS,
        });
        const pty = { extHostId: 1 };
        adapter.create({ extHostId: 1, pty: true, name: "game", location: 1 });
        adapter.show(pty, false);
        await session.xtermReady;
        adapter.ptyOverrideDimensions(pty, 40, 4);
        // Button events with drags (1002), SGR coordinates (1006).
        adapter.ptyData(pty, "\x1b[?1002h\x1b[?1006hgame");
        await expect.poll(() => session.getCursor()).toStrictEqual({ x: 4, y: 0 });
        h.testApp.render();
        const widget = h.testApp.focusedElement as TerminalViewElement;
        expect(widget).toBeInstanceOf(TerminalViewElement);
        expect(widget.layoutSize.width).toBeGreaterThan(60);
        expect(widget.layoutSize.height).toBeGreaterThan(6);
        ({ x: left, y: top } = widget.globalPosition);
    });

    afterEach(() => {
        session.dispose();
        h.dispose();
        ws.dispose();
    });

    function mouse(action: "press" | "move" | "release", x: number, y: number): void {
        h.testApp.backend.simulateMouse({
            kind: "mouse",
            button: "left",
            action,
            x: left + x + 1,
            y: top + y + 1,
            shiftKey: false,
            altKey: false,
            ctrlKey: false,
            raw: "",
        });
        h.testApp.render();
    }

    it("a drag that stays in the grid reports the press, the move and the release", () => {
        mouse("press", 3, 1);
        mouse("move", 6, 2);
        mouse("release", 6, 2);
        expect(input).toStrictEqual(["\x1b[<0;4;2M", "\x1b[<32;7;3M", "\x1b[<0;7;3m"]);
    });

    it.each([
        ["to the right of", 60, 1, "\x1b[<0;40;2m"],
        ["below", 3, 6, "\x1b[<0;4;4m"],
    ])("a button pressed in the grid and released %s it is reported as released", (_, x, y, release) => {
        mouse("press", 3, 1);
        mouse("move", x, y);
        mouse("release", x, y);
        expect(input[0]).toBe("\x1b[<0;4;2M");
        expect(input.at(-1)).toBe(release);
    });
});
