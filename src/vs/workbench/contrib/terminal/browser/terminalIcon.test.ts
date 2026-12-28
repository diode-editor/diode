import { Point } from "@tuidom/core/common/geometryPromitives";
import { afterEach, describe, expect, it } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../../../TestUtils/AppTestHarness.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../../../TestUtils/TempWorkspace.ts";
import { createTestConfigurationService } from "../../../../../TestUtils/testConfigurationService.ts";
import { codicon } from "../../../../base/common/codicons.ts";
import { NERD_FONT_SETTING } from "../../../../platform/theme/common/productIconService.ts";
import { WorkbenchTheme } from "../../../../platform/theme/common/workbenchTheme.ts";
import { EditorGroupsServiceDIToken } from "../../../services/editor/common/editorGroupsService.ts";
import { lightPlusTheme } from "../../../services/themes/common/themes/lightPlus.ts";
import { ThemeServiceDIToken } from "../../../services/themes/common/themeTokens.ts";

import { TerminalEditorServiceDIToken } from "./terminalEditorService.ts";
import { terminalIcon, terminalIconColor } from "./terminalIcon.ts";
import { type ITerminalCreateOptions, TerminalServiceDIToken } from "./terminalService.ts";
import { terminalTabRowId } from "./terminalTabsList.ts";

const LIGHT = WorkbenchTheme.fromThemeFile(lightPlusTheme);
const TERMINAL = codicon("terminal").nerdFont;
const TOOLS = codicon("tools").nerdFont;
const BEAKER = codicon("beaker").nerdFont;

const BUILD: ITerminalCreateOptions = { name: "Build", icon: { id: "tools" }, color: "terminal.ansiGreen" };
const REPL: ITerminalCreateOptions = { name: "REPL", icon: { id: "beaker", color: "terminal.ansiRed" } };

describe("terminalIcon", () => {
    it("is the codicon, or the terminal one for an unknown name", () => {
        expect(terminalIcon({ icon: { id: "tools" } })).toStrictEqual(codicon("tools"));
        for (const icon of [undefined, { id: "no-such-icon" }, { id: "constructor" }]) {
            expect(terminalIcon({ icon })).toStrictEqual(codicon("terminal"));
        }
    });

    it("a codicon missing from the Unicode set falls back to the terminal character there", () => {
        expect(codicon("beaker").unicode).toBe("");
        expect(terminalIcon({ icon: { id: "beaker" } })).toStrictEqual({
            nerdFont: BEAKER,
            unicode: codicon("terminal").unicode,
        });
    });
});

describe("terminalIconColor", () => {
    it("the terminal's color wins over the icon's, even one that draws nothing", () => {
        const icon = { id: "beaker", color: "terminal.ansiRed" };
        expect(terminalIconColor({ icon })).toBe("terminal.ansiRed");
        expect(terminalIconColor({ icon, color: "terminal.ansiBlue" })).toBe("terminal.ansiBlue");
        expect(terminalIconColor({ icon, color: "errorForeground" })).toBeUndefined();
        expect(terminalIconColor({})).toBeUndefined();
    });

    it("only the eight standard terminal.ansi* colors count", () => {
        for (const name of ["Black", "Red", "Green", "Yellow", "Blue", "Magenta", "Cyan", "White"]) {
            expect(terminalIconColor({ color: `terminal.ansi${name}` })).toBe(`terminal.ansi${name}`);
            expect(terminalIconColor({ color: `terminal.ansiBright${name}` })).toBeUndefined();
        }
    });
});

describe("Terminal icon and color in the frame", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;

    function boot(settings: Readonly<Record<string, unknown>> = {}): void {
        ws = createTempWorkspace({ prefix: "diode-terminal-icon-", files: { "a.txt": "alpha\n" } });
        h = createAppTestHarness({
            workspaceFolder: ws.dir,
            openFile: ws.path("a.txt"),
            size: { width: 120, height: 30 },
            configurationService: createTestConfigurationService(settings),
        });
    }

    afterEach(() => {
        h.dispose();
        ws.dispose();
    });

    const terminals = () => h.container.get(TerminalServiceDIToken);
    const editorTerminals = () => h.container.get(TerminalEditorServiceDIToken);
    const theme = () => h.container.get(ThemeServiceDIToken).theme;
    const fgAt = (x: number, y: number): number => h.testApp.backend.getFgAt(new Point(x, y));
    const bgAt = (x: number, y: number): number => h.testApp.backend.getBgAt(new Point(x, y));

    /** The icon's cell of the only `<glyph> <title>` in the frame, and the color of the title after it. */
    function find(glyph: string, title: string) {
        h.testApp.render();
        const text = `${glyph} ${title}`;
        const lines = h.testApp.backend.screenToString().split("\n");
        const rows = lines.flatMap((line, y) => (line.includes(text) ? [{ x: line.indexOf(text), y }] : []));
        expect(rows).toHaveLength(1);
        const [{ x, y }] = rows;
        return { x, y, icon: fgAt(x, y), title: fgAt(x + 2, y), bg: bgAt(x, y) };
    }

    it("[api:TerminalOptions.iconPath] [api:TerminalOptions.color] tabs list: own glyph in its color, the title and a person's shell as before", () => {
        boot();
        h.commands.execute("workbench.action.terminal.new");
        terminals().createInstance(REPL);
        terminals().createInstance(BUILD);

        const shell = find(TERMINAL, "bash");
        const repl = find(BEAKER, "REPL");
        const build = find(TOOLS, "Build");
        expect(shell.icon).toBe(shell.title);
        expect(repl.icon).toBe(theme().getRequiredColor("terminal.ansiRed"));
        expect(repl.title).toBe(shell.title);
        // The highlighted row: the selection's background, the icon keeps its color.
        expect(build.bg).not.toBe(repl.bg);
        expect(build.icon).toBe(theme().getRequiredColor("terminal.ansiGreen"));
        expect(build.title).not.toBe(build.icon);

        h.container.get(ThemeServiceDIToken).setTheme(LIGHT);
        expect(find(BEAKER, "REPL").icon).toBe(LIGHT.getRequiredColor("terminal.ansiRed"));
        expect(find(TOOLS, "Build").icon).toBe(LIGHT.getRequiredColor("terminal.ansiGreen"));
    });

    it("a narrow list keeps the icon and cuts the title", () => {
        boot();
        h.commands.execute("workbench.action.terminal.new");
        const { id } = terminals().createInstance({ ...BUILD, name: "Build of a very long project name" });
        const { x, icon } = find(TOOLS, "Build of a very");
        expect(icon).toBe(theme().getRequiredColor("terminal.ansiGreen"));
        expect(x).toBe((h.testApp.querySelector(`#${terminalTabRowId(id)}`)?.globalPosition.x ?? 0) + 1);
        expect(h.testApp.backend.screenToString()).not.toContain("project name");
    });

    it("the single terminal's title follows the active terminal's icon and color", () => {
        boot();
        h.commands.execute("workbench.action.terminal.new");
        const plain = find(TERMINAL, "bash");
        expect(plain.icon).toBe(plain.title);

        terminals().createInstance(BUILD);
        terminals().closeInstance(terminals().getInstances()[0].id);
        const build = find(TOOLS, "Build");
        expect(build.icon).toBe(theme().getRequiredColor("terminal.ansiGreen"));
        expect(build.title).toBe(plain.title);

        // The same label again without a color.
        h.commands.execute("workbench.action.terminal.new");
        terminals().closeInstance(terminals().getInstances()[0].id);
        expect(find(TERMINAL, "bash").icon).toBe(plain.icon);
    });

    it("moved to the editor area: the editor tab has the same icon and color, and follows the theme", () => {
        boot();
        h.commands.execute("workbench.action.terminal.new");
        const { id } = terminals().createInstance(BUILD);
        editorTerminals().moveToEditor(id);
        expect(find(TOOLS, "Build").icon).toBe(theme().getRequiredColor("terminal.ansiGreen"));

        h.container.get(ThemeServiceDIToken).setTheme(LIGHT);
        expect(find(TOOLS, "Build").icon).toBe(LIGHT.getRequiredColor("terminal.ansiGreen"));
    });

    it("an editor tab of a terminal named like a file has the terminal icon in the tab's text color", () => {
        boot();
        editorTerminals().createTerminal({ name: "server.js" });
        const { icon, title } = find(TERMINAL, "server.js");
        expect(icon).toBe(title);
    });

    it("the Ctrl+Tab list shows the terminal's icon", () => {
        boot();
        editorTerminals().createTerminal(BUILD);
        h.container.get(EditorGroupsServiceDIToken).activeGroup.cycleMru(1);
        h.testApp.render();
        const list = h.testApp.querySelector("#tabSwitcher");
        if (list === null) throw new Error("no Ctrl+Tab list");
        const { x, y } = list.globalPosition;
        const row = h.testApp.backend.screenToString().split("\n")[y + 1];
        expect(row.startsWith(`│ ${TOOLS} Build`, x)).toBe(true);
        expect(fgAt(x + 2, y + 1)).toBe(theme().getRequiredColor("terminal.ansiGreen"));
    });

    it("diode.icons.nerdFont off: Unicode characters, on an editor tab too", () => {
        boot({ [NERD_FONT_SETTING]: "off" });
        editorTerminals().createTerminal(BUILD);
        expect(find(codicon("tools").unicode, "Build").icon).toBe(theme().getRequiredColor("terminal.ansiGreen"));
    });
});
