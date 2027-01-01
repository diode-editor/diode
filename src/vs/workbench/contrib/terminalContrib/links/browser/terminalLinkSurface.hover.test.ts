import { Point } from "@tuidom/core/common/geometryPromitives";
import type { TerminalMouseEventData } from "@tuidom/core/common/iTerminalSurface";
import { afterEach, describe, expect, it } from "vitest";

import { emulatorWith, fakeLinkProvider, feed } from "../../../../../../TestUtils/terminalLinks.ts";
import { settle } from "../../../../../../TestUtils/timing.ts";
import type { IManagedHoverTarget } from "../../../../services/hover/browser/managedHoverService.ts";
import type { ExtensionPtySession } from "../../../terminal/node/extensionPtySession.ts";

import type { ITerminalExternalLink } from "./terminalExternalLinkProvider.ts";
import { type ITerminalLinkSource, TerminalLinkSurface, type TerminalSurfaceLink } from "./terminalLinkSurface.ts";

// When the popup is asked for and when it is told to close; the popup itself in the frame is tested in
// `workbench.terminalLinks.hover.test.ts`.

const DISK = { "/ws/src/a.ts": "file", "/ws/b.ts": "file", "/ws/pkg": "dir" } as const;

describe("TerminalLinkSurface — the hover popup", () => {
    let session: ExtensionPtySession;
    let surface: TerminalLinkSurface;
    let opened: string[];
    let targets: IManagedHoverTarget[];
    let calls: string[];
    let open: boolean;

    afterEach(() => {
        session.dispose();
    });

    async function setup(output: string, source: ITerminalLinkSource = fakeLinkProvider({ disk: DISK }), cols = 40) {
        session = await emulatorWith(output, cols, 5);
        opened = [];
        targets = [];
        calls = [];
        open = false;
        const report = (what: string) => (target: IManagedHoverTarget | null) => {
            calls.push(`${what} ${String(targets.indexOf(target!))}`);
        };
        surface = new TerminalLinkSurface(
            session,
            source,
            (link: TerminalSurfaceLink) => {
                opened.push(link.text);
                return Promise.resolve();
            },
            {
                enter: (target) => {
                    targets.push(target);
                    report("enter")(target);
                },
                leave: report("leave"),
                hide: report("hide"),
                isOpen: () => open,
            },
        );
        surface.attach({ globalPosition: new Point(10, 20) });
        surface.onUpdate(() => undefined);
    }

    async function mouse(col: number, row: number, event: Partial<TerminalMouseEventData> = {}): Promise<void> {
        surface.sendMouse({
            col,
            row,
            action: "move",
            button: "none",
            ctrl: false,
            alt: false,
            shift: false,
            ...event,
        });
        await settle(10);
    }

    /** What the last popup says, its link in brackets. */
    function content(): string {
        const nodes = targets.at(-1)!.content as readonly (string | { label: string })[];
        return nodes.map((node) => (typeof node === "string" ? node : `[${node.label}]`)).join("");
    }

    function external(label: string | undefined): ITerminalLinkSource {
        const link: ITerminalExternalLink = {
            type: "External",
            text: "T-1",
            label,
            activate: () => undefined,
            start: { x: 0, y: 0 },
            end: { x: 2, y: 0 },
        };
        return { provideLinks: () => Promise.resolve([link]) };
    }

    it("says what the click does by the link's type", async () => {
        await setup("src/a.ts ./pkg");
        await mouse(2, 0);
        expect(content()).toBe("[Open file in editor] (ctrl + click)");
        await mouse(10, 0);
        expect(content()).toBe("[Focus folder in explorer] (ctrl + click)");
    });

    it.each([
        ["Open ticket", "[Open ticket] (ctrl + click)"],
        ["", "[Follow link] (ctrl + click)"],
        [undefined, "[Follow link] (ctrl + click)"],
    ])("[api:TerminalLink.tooltip] %j of an extension's link reads %s", async (label, expected) => {
        await setup("T-1", external(label));
        await mouse(1, 0);
        expect(content()).toBe(expected);
    });

    it("a move to another cell of the link starts the wait over, the same cell doesn't; once open it stays", async () => {
        await setup("see src/a.ts here");
        await mouse(5, 0);
        await mouse(5, 0);
        expect(calls).toEqual(["enter 0"]);
        await mouse(6, 0);
        expect(calls).toEqual(["enter 0", "enter 1"]);
        open = true;
        await mouse(7, 0);
        expect(calls).toEqual(["enter 0", "enter 1"]);
    });

    it("a move to another row of a wrapped link in the same column starts the wait over", async () => {
        await setup("src/a.ts:33", undefined, 10);
        await mouse(0, 0);
        await mouse(0, 1);
        expect(calls).toEqual(["enter 0", "enter 1"]);
    });

    it("the next link gets its own popup even while one is open; the same cell again after leaving, too", async () => {
        await setup("src/a.ts ./b.ts");
        await mouse(2, 0);
        open = true;
        await mouse(11, 0);
        expect(calls).toEqual(["enter 0", "leave 0", "enter 1"]);
        surface.pointerLeft();
        await mouse(11, 0);
        expect(calls[3]).toBe("leave 1");
        expect(calls.at(-1)).toBe("enter 2");
    });

    it("no popup off a link, for a press, a release or a drag", async () => {
        await setup("see src/a.ts");
        await mouse(1, 0);
        await mouse(5, 0, { action: "down", button: "left" });
        await mouse(6, 0, { button: "left" });
        await mouse(6, 0, { action: "up", button: "left" });
        expect(calls).toEqual([]);
    });

    it("a press closes the popup", async () => {
        await setup("src/a.ts");
        await mouse(2, 0);
        await mouse(2, 0, { action: "down", button: "left" });
        await mouse(2, 0, { action: "up", button: "left" });
        expect(calls).toEqual(["enter 0", "hide 0"]);
    });

    it("output on the link's row closes the popup, output elsewhere doesn't; the next cell asks again", async () => {
        await setup("src/a.ts ");
        await mouse(2, 0);
        await feed(session, "\x1b[3;1Hzz\x1b[1;10H");
        await settle(10);
        expect(calls).toEqual(["enter 0"]);
        await feed(session, "more");
        await settle(10);
        expect(calls).toEqual(["enter 0", "hide 0"]);
        await mouse(3, 0);
        expect(calls.at(-1)).toBe("enter 1");
    });

    it("output on the link's row closes the popup the mouse went to", async () => {
        await setup("src/a.ts ");
        await mouse(2, 0);
        surface.pointerLeft();
        await feed(session, "more");
        expect(calls).toEqual(["enter 0", "leave 0", "hide 0"]);
    });

    it("scrolling closes the popup; the link that came under the pointer waits for a move", async () => {
        await setup(Array.from({ length: 12 }, () => "src/a.ts").join("\r\n"));
        await mouse(2, 1);
        surface.scrollLines(-2);
        await settle(10);
        expect(calls).toEqual(["enter 0", "hide 0", "leave 0"]);
        expect(surface.hoveredLink?.start.y).toBe(session.buffer!.viewportY + 1);
        await mouse(2, 1);
        expect(calls.at(-1)).toBe("enter 1");
    });

    it("a program that turns mouse tracking on closes the popup at once", async () => {
        await setup("src/a.ts");
        await mouse(2, 0);
        await feed(session, "\x1b[?1000h");
        expect(calls).toEqual(["enter 0", "hide 0", "leave 0"]);
        await mouse(3, 0);
        expect(targets).toHaveLength(1);
    });

    it("opens above the link's first row at the pointer's column and covers none of the link's rows", async () => {
        await setup("\r\nsrc/a.ts:3\r\nxx src/a.ts:3", undefined, 10);
        await mouse(4, 1);
        expect(targets[0]).toMatchObject({ above: true, rows: 1 });
        expect(targets[0].anchor()).toEqual(new Point(14, 21));
        // The second link is wrapped: the pointer is on its last row.
        await mouse(1, 3);
        expect(targets[1]).toMatchObject({ above: true, rows: 2 });
        expect(targets[1].anchor()).toEqual(new Point(11, 22));
    });

    it("a link that starts above the viewport has the popup at the viewport's top", async () => {
        await setup("xx src/a.ts:3\r\n1\r\n2\r\n3\r\n4", undefined, 10);
        expect(session.buffer!.viewportY).toBe(1);
        await mouse(1, 0);
        expect(targets[0].rows).toBe(1);
        expect(targets[0].anchor()).toEqual(new Point(11, 20));
    });

    it("a click on the label closes the popup and opens the link asked for anew", async () => {
        const rows: number[] = [];
        const provider = fakeLinkProvider({ disk: DISK });
        await setup(`${"x\r\n".repeat(8)}src/a.ts ./b.ts`, {
            provideLinks: (buffer, row) => {
                rows.push(row);
                return provider.provideLinks(buffer, row);
            },
        });
        await mouse(11, 4);
        surface.pointerLeft();
        targets[0].linkHandler!("");
        await settle(10);
        expect(calls.at(-1)).toBe("hide 0");
        expect(opened).toEqual(["./b.ts"]);
        expect(rows).toEqual([8, 8]);
    });
});
