import { Point } from "@tuidom/core/common/geometryPromitives";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type * as vscode from "vscode";

import { createAppTestHarness, type IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../TestUtils/TempWorkspace.ts";
import { codicon } from "../../base/common/codicons.ts";
import { IConfigurationServiceDIToken } from "../../platform/configuration/common/iConfigurationServiceDIToken.ts";
import { createTerminalNamespace } from "../api/common/terminalNamespace.ts";
import { makeStubRpc } from "../api/common/testStubRpc.ts";
import { ThemeColor, ThemeIcon } from "../api/common/vscodeTypes.ts";
import { ExtensionTerminalAdapter } from "../contrib/terminal/browser/extensionTerminalAdapter.ts";
import { TerminalEditorServiceDIToken } from "../contrib/terminal/browser/terminalEditorService.ts";
import { TerminalServiceDIToken } from "../contrib/terminal/browser/terminalService.ts";
import { ExtensionPtySessionFactoryDIToken } from "../contrib/terminal/common/terminalSessionFactory.ts";
import { parseWireTerminalCreate } from "../services/extensions/node/hostWireParsers.ts";
import { ThemeServiceDIToken } from "../services/themes/common/themeTokens.ts";

import { ViewsServiceDIToken } from "./parts/views/viewsService.ts";

const pty: vscode.Pseudoterminal = {
    onDidWrite: () => ({ dispose: () => undefined }),
    open: () => undefined,
    close: () => undefined,
};

/** From the options an extension passes to `createTerminal` to the icon drawn on the terminal's tab. */
describe("Workbench — the icon of an extension's terminal, from its options to the frame", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;
    let adapter: ExtensionTerminalAdapter;

    beforeEach(() => {
        ws = createTempWorkspace({ prefix: "diode-terminal-icons-", files: { "alpha.txt": "Alpha" } });
        h = createAppTestHarness({ workspaceFolder: ws.dir, openFile: `${ws.dir}/alpha.txt`, focusEditor: true });
        adapter = new ExtensionTerminalAdapter(
            h.container.get(TerminalServiceDIToken),
            h.container.get(ViewsServiceDIToken),
            h.container.get(ExtensionPtySessionFactoryDIToken),
            h.container.get(TerminalEditorServiceDIToken),
            h.container.get(IConfigurationServiceDIToken),
        );
    });

    afterEach(() => {
        h.dispose();
        ws.dispose();
    });

    /** The glyph before the title on the editor tab, and its color. */
    function drawnIcon(iconPath: vscode.IconPath): { glyph: string; color: number } {
        const stub = makeStubRpc();
        createTerminalNamespace(stub.rpc).createTerminal({ name: "Watcher", pty, iconPath, location: 2 });
        const params = stub.notifies.find((n) => n.method === "terminal.create")?.params;
        adapter.create(parseWireTerminalCreate(JSON.parse(JSON.stringify(params)))!);

        h.testApp.render();
        const lines = h.testApp.backend.screenToString().split("\n");
        const y = lines.findIndex((line) => line.includes("Watcher"));
        const x = lines[y].indexOf("Watcher") - 2;
        return { glyph: lines[y][x], color: h.testApp.backend.getFgAt(new Point(x, y)) };
    }

    const red = (): number => h.container.get(ThemeServiceDIToken).theme.getRequiredColor("terminal.ansiRed");

    it("a ThemeIcon is its codicon in its color", () => {
        const icon = new ThemeIcon("sync", new ThemeColor("terminal.ansiRed"));
        expect(drawnIcon(icon)).toEqual({ glyph: codicon("sync").nerdFont, color: red() });
    });

    it("[api:TerminalOptions.iconPath] a modifier (`sync~spin`) is dropped, the codicon stays", () => {
        const icon = new ThemeIcon("sync~spin", new ThemeColor("terminal.ansiRed"));
        expect(drawnIcon(icon)).toEqual({ glyph: codicon("sync").nerdFont, color: red() });
    });

    it("[api:TerminalOptions.iconPath] a plain `{ id, color }` object is a ThemeIcon, as upstream `asTerminalIcon` takes it", () => {
        const icon = { id: "sync", color: new ThemeColor("terminal.ansiRed") };
        expect(drawnIcon(icon)).toEqual({ glyph: codicon("sync").nerdFont, color: red() });
    });
});
