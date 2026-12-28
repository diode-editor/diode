import { Point } from "@tuidom/core/common/geometryPromitives";
import { TerminalViewElement } from "@tuidom/elements/terminal/terminalViewElement";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { IGNORED_SHELL_INTEGRATION_EVENTS } from "../../../TestUtils/shellIntegrationEvents.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../TestUtils/TempWorkspace.ts";
import { IConfigurationServiceDIToken } from "../../platform/configuration/common/iConfigurationServiceDIToken.ts";
import { ExtensionTerminalAdapter } from "../contrib/terminal/browser/extensionTerminalAdapter.ts";
import { TerminalEditorServiceDIToken } from "../contrib/terminal/browser/terminalEditorService.ts";
import { TerminalServiceDIToken } from "../contrib/terminal/browser/terminalService.ts";
import { ExtensionPtySession } from "../contrib/terminal/node/extensionPtySession.ts";

import { ViewsServiceDIToken } from "./parts/views/viewsService.ts";

/** #1523: the pty asks for a grid smaller than the widget, the rest of the widget is empty. */
describe("Workbench — [api:Pseudoterminal.onDidOverrideDimensions]", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;
    let session: ExtensionPtySession;

    afterEach(() => {
        session.dispose();
        h.dispose();
        ws.dispose();
    });

    it.each([
        ["the panel", 1],
        ["an editor tab", 2],
    ] as const)(
        "in %s a line wraps at the pty's column and the pty keeps hearing the real size",
        async (_, location) => {
            ws = createTempWorkspace({ prefix: "diode-terminal-override-", files: {} });
            h = createAppTestHarness({ workspaceFolder: ws.dir, size: { width: 100, height: 40 } as never });
            const adapter = new ExtensionTerminalAdapter(
                h.container.get(TerminalServiceDIToken),
                h.container.get(ViewsServiceDIToken),
                (options) => (session = new ExtensionPtySession(options)),
                h.container.get(TerminalEditorServiceDIToken),
                h.container.get(IConfigurationServiceDIToken),
            );
            const ptyResize = vi.fn();
            adapter.subscribe({
                opened: () => undefined,
                closed: () => undefined,
                activeChanged: () => undefined,
                ptyStart: () => undefined,
                ptyInput: () => undefined,
                ptyResize,
                interaction: () => undefined,
                titleChanged: () => undefined,
                ...IGNORED_SHELL_INTEGRATION_EVENTS,
            });
            const pty = { extHostId: 1 };
            adapter.create({ extHostId: 1, pty: true, name: "game", location });
            adapter.show(pty, false);
            await session.xtermReady;
            adapter.ptyOverrideDimensions(pty, 40, 4);
            adapter.ptyData(pty, `top\r\n${"#".repeat(60)}\r\n`);
            await vi.waitFor(() => {
                expect(session.getCursor()).toStrictEqual({ x: 0, y: 3 });
            });
            h.testApp.render();

            const widget = h.testApp.focusedElement as TerminalViewElement;
            expect(widget).toBeInstanceOf(TerminalViewElement);
            const { width, height } = widget.layoutSize;
            expect(width).toBeGreaterThan(60);
            expect(height).toBeGreaterThan(4);
            const { x: left, y: top } = widget.globalPosition;
            const rows = (): string[] =>
                Array.from({ length: height }, (_row, y) =>
                    Array.from({ length: width }, (_col, x) =>
                        h.testApp.backend.getTextAt(new Point(left + x, top + y), 1),
                    )
                        .join("")
                        .trimEnd(),
                );
            const blank = Array<string>(height - 3).fill("");
            expect(rows()).toStrictEqual(["top", "#".repeat(40), "#".repeat(20), ...blank]);
            expect(ptyResize).toHaveBeenLastCalledWith(expect.any(Number), width, height);

            // A page is the grid's, not the widget's: no line of the scrollback is skipped.
            adapter.ptyData(pty, "1\r\n2\r\n3\r\n4\r\n5\r\n6");
            await vi.waitFor(() => {
                expect(session.getCursor()).toStrictEqual({ x: 1, y: 3 });
            });
            h.testApp.sendKey("Shift+PageUp");
            h.testApp.render();
            expect(rows().slice(0, 5)).toStrictEqual(["#".repeat(20), "1", "2", "3", ""]);
            adapter.ptyData(pty, `\x1b[2J\x1b[3J\x1b[Htop\r\n${"#".repeat(60)}\r\n`);
            await vi.waitFor(() => {
                expect(session.getCursor()).toStrictEqual({ x: 0, y: 3 });
            });

            // An override alone redraws the frame, without new output.
            adapter.ptyOverrideDimensions(pty, 60, 4);
            h.testApp.render();
            expect(rows()).toStrictEqual(["top", "#".repeat(60), "", ...blank]);
        },
    );
});
