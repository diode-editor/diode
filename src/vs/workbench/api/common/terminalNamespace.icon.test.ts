import { describe, expect, it } from "vitest";
import type * as vscode from "vscode";

import { createTerminalNamespace } from "./terminalNamespace.ts";
import { makeStubRpc } from "./testStubRpc.ts";
import { ThemeColor, ThemeIcon, Uri } from "./vscodeTypes.ts";

const pty: vscode.Pseudoterminal = {
    onDidWrite: () => ({ dispose: () => undefined }),
    open: () => undefined,
    close: () => undefined,
};

/** The two option types share the members; a pty terminal only has another sending branch. */
const KINDS = [
    { type: "TerminalOptions", base: { name: "t" }, wire: { extHostId: 1, name: "t" } },
    {
        type: "ExtensionTerminalOptions",
        base: { name: "t", pty },
        wire: { extHostId: 1, name: "t", pty: true },
    },
] as const;

describe.each(KINDS)("window.createTerminal — icon and color of $type", ({ type, base, wire }) => {
    /** What went over the wire; `creationOptions` must give back what was passed. */
    function create(look: Pick<vscode.TerminalOptions, "iconPath" | "color">): unknown {
        const stub = makeStubRpc();
        const terminal = createTerminalNamespace(stub.rpc).createTerminal({ ...base, ...look });
        expect(terminal.creationOptions).toStrictEqual({ ...base, ...look });
        return stub.notifies.find((n) => n.method === "terminal.create")?.params;
    }

    it(`[api:${type}.iconPath] a ThemeIcon goes as its id and color id`, () => {
        expect(create({ iconPath: new ThemeIcon("tools") })).toEqual({ ...wire, icon: { id: "tools" } });
        expect(create({ iconPath: new ThemeIcon("beaker", new ThemeColor("terminal.ansiRed")) })).toEqual({
            ...wire,
            icon: { id: "beaker", color: "terminal.ansiRed" },
        });
    });

    it(`[api:${type}.iconPath] an image is accepted and not sent, null is no icon`, () => {
        expect(create({ iconPath: null as unknown as undefined })).toStrictEqual(wire);
        const uri = Uri.file("/icon.svg");
        expect(create({ iconPath: uri })).toStrictEqual(wire);
        expect(create({ iconPath: { light: uri, dark: uri } })).toStrictEqual(wire);
    });

    it(`[api:${type}.color] a ThemeColor goes as its id`, () => {
        expect(create({ color: new ThemeColor("terminal.ansiGreen") })).toStrictEqual({
            ...wire,
            color: "terminal.ansiGreen",
        });
        expect(create({ color: null as unknown as undefined })).toStrictEqual(wire);
    });
});
