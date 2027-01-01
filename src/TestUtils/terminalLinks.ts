import { Point } from "@tuidom/core/common/geometryPromitives";
import { StyleFlags } from "@tuidom/core/common/styleFlags";
import type { MouseToken } from "@tuidom/core/input/rawTerminalToken";
import { TerminalViewElement } from "@tuidom/elements/terminal/terminalViewElement";
import { expect } from "vitest";

import { OperatingSystem } from "../vs/base/common/platform.ts";
import type { Uri } from "../vs/base/common/uri.ts";
import type { IFileService, IFileStat } from "../vs/platform/files/common/files.ts";
import type { HostRpc, SubprocessRpc } from "../vs/workbench/api/common/extHostProtocol.ts";
import { createInProcessChannelPair } from "../vs/workbench/api/common/inProcessChannelPair.ts";
import { RpcEndpoint } from "../vs/workbench/api/common/rpcEndpoint.ts";
import { createTerminalNamespace } from "../vs/workbench/api/common/terminalNamespace.ts";
import { ExtensionPtySession } from "../vs/workbench/contrib/terminal/node/extensionPtySession.ts";
import { TerminalLinkProvider } from "../vs/workbench/contrib/terminalContrib/links/common/terminalLinkProvider.ts";
import { TerminalLinkResolver } from "../vs/workbench/contrib/terminalContrib/links/common/terminalLinkResolver.ts";
import type { TerminalCustomer } from "../vs/workbench/services/extensions/node/customers/terminalCustomer.ts";

import type { IAppHarness } from "./AppTestHarness.ts";

/** Paths that exist: `"file"` or `"dir"`; everything else fails `stat` like a missing file. */
export type FakeDisk = Readonly<Record<string, "file" | "dir">>;

export function fakeFileService(disk: FakeDisk, stats: string[] = []): Pick<IFileService, "stat"> {
    return {
        stat: (uri: Uri) => {
            stats.push(uri.fsPath);
            const kind = disk[uri.fsPath] as "file" | "dir" | undefined;
            if (kind === undefined) return Promise.reject(new Error(`ENOENT: ${uri.fsPath}`));
            return Promise.resolve({ isDirectory: kind === "dir" } as IFileStat);
        },
    };
}

export interface IFakeLinkContext {
    readonly disk: FakeDisk;
    readonly cwds?: readonly string[];
    readonly workspace?: string;
    readonly userHome?: string;
}

export function fakeLinkProvider(context: IFakeLinkContext): TerminalLinkProvider {
    const workspace = context.workspace ?? "/ws";
    return new TerminalLinkProvider({
        resolver: new TerminalLinkResolver(fakeFileService(context.disk), {
            os: OperatingSystem.Linux,
            userHome: context.userHome ?? "/home/user",
            getCwds: () => Promise.resolve(context.cwds ?? [workspace]),
        }),
        os: OperatingSystem.Linux,
        isInWorkspace: (uri) => uri.fsPath === workspace || uri.fsPath.startsWith(`${workspace}/`),
    });
}

/** A real emulator without a process: what the output looks like in the buffer, wraps and wide chars included. */
export async function emulatorWith(output: string, cols = 80, rows = 10): Promise<ExtensionPtySession> {
    const session = new ExtensionPtySession({
        cols,
        rows,
        name: "test",
        onInput: () => undefined,
        onResize: () => undefined,
    });
    await session.xtermReady;
    await feed(session, output);
    return session;
}

/** Resolves once the emulator has parsed `output`. */
export function feed(session: ExtensionPtySession, output: string): Promise<void> {
    return new Promise((resolve) => {
        const subscription = session.onUpdate(() => {
            subscription.dispose();
            resolve();
        });
        session.feed(output);
    });
}

/** A subprocess on the customer: the extensions' terminal API over the real RPC. */
export function spawnTerminalExtensions(customer: TerminalCustomer) {
    const [a, b] = createInProcessChannelPair();
    const hostRpc = new RpcEndpoint(a) as unknown as HostRpc;
    const ns = createTerminalNamespace(new RpcEndpoint(b) as unknown as SubprocessRpc);
    const attached = customer.attach({ rpc: hostRpc, logger: undefined });
    return { hostRpc, ns, attached };
}

export interface ITerminalWidgetDriver {
    /** The last terminal widget on screen, after a render. */
    widget(): TerminalViewElement;
    /** A pointer event at a widget cell; Ctrl is held for all but the moves unless told otherwise. */
    mouse(
        view: TerminalViewElement,
        x: number,
        y: number,
        action: MouseToken["action"],
        options?: { ctrlKey?: boolean; button?: MouseToken["button"] },
    ): void;
    ctrlClick(view: TerminalViewElement, x: number, y: number): void;
    /** `_` per underlined cell of the widget row, trailing blanks trimmed. */
    underlined(view: TerminalViewElement, y: number): string;
}

/** The mouse and the frame of the app's terminal widgets, as the person sees them. */
export function terminalWidgetDriver(h: IAppHarness): ITerminalWidgetDriver {
    const mouse: ITerminalWidgetDriver["mouse"] = (view, x, y, action, options = {}) => {
        const { ctrlKey = action !== "move", button = "none" } = options;
        const origin = view.globalPosition;
        h.testApp.backend.simulateMouse({
            kind: "mouse",
            button,
            action,
            x: origin.x + x + 1,
            y: origin.y + y + 1,
            shiftKey: false,
            altKey: false,
            ctrlKey,
            raw: "",
        });
    };
    return {
        widget: () => {
            h.testApp.render();
            const found = h.testApp.querySelectorAll("TerminalWidgetElement").at(-1);
            expect(found).toBeInstanceOf(TerminalViewElement);
            return found as TerminalViewElement;
        },
        mouse,
        ctrlClick: (view, x, y) => {
            mouse(view, x, y, "press", { button: "left" });
            mouse(view, x, y, "release", { button: "left" });
        },
        underlined: (view, y) => {
            h.testApp.render();
            const origin = view.globalPosition;
            const screen = h.testApp.app.screen;
            let row = "";
            for (let x = 0; x < view.layoutSize.width; x++) {
                const style = screen.getCell(new Point(origin.x + x, origin.y + y)).style;
                row += (style & StyleFlags.Underline) !== 0 ? "_" : " ";
            }
            return row.trimEnd();
        },
    };
}
