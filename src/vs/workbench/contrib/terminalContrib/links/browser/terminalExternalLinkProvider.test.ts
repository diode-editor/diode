import { afterEach, describe, expect, it } from "vitest";

import { emulatorWith } from "../../../../../../TestUtils/terminalLinks.ts";
import type {
    IExtensionTerminalLink,
    IExtensionTerminalLinkProvider,
} from "../../../../api/common/iExtensionWindowSinks.ts";
import type { ExtensionPtySession } from "../../../terminal/node/extensionPtySession.ts";

import { TerminalExternalLinkProvider } from "./terminalExternalLinkProvider.ts";
import { TerminalLinkProviderService } from "./terminalLinkProviderService.ts";

/** Links on every `TICKET-<n>`; every question is recorded. */
function ticketProvider(asked: [number, string][] = [], activated: string[] = []): IExtensionTerminalLinkProvider {
    return {
        provideLinks: (terminalId, line) => {
            asked.push([terminalId, line]);
            return Promise.resolve(
                [...line.matchAll(/TICKET-\d+/g)].map(
                    (match): IExtensionTerminalLink => ({
                        startIndex: match.index,
                        length: match[0].length,
                        label: `Open ${match[0]}`,
                        activate: () => {
                            activated.push(match[0]);
                        },
                    }),
                ),
            );
        },
    };
}

describe("TerminalExternalLinkProvider", () => {
    const sessions: ExtensionPtySession[] = [];
    afterEach(() => {
        for (const session of sessions.splice(0)) session.dispose();
    });

    async function buffer(output: string, cols = 20) {
        const session = await emulatorWith(output, cols, 5);
        sessions.push(session);
        return session.buffer!;
    }

    it("asks with the terminal id and the wrapped line, and maps the indices to cells", async () => {
        const registry = new TerminalLinkProviderService();
        const asked: [number, string][] = [];
        const activated: string[] = [];
        registry.registerLinkProvider(ticketProvider(asked, activated));
        // 20 columns: `TICKET-42` wraps from row 0 to row 1.
        const buf = await buffer("see the ticket TICKET-42 now");
        const links = await new TerminalExternalLinkProvider(registry, 7).provideLinks(buf, 1);
        expect(asked).toStrictEqual([[7, "see the ticket TICKET-42 now"]]);
        expect(links.map(({ activate: _activate, ...link }) => link)).toStrictEqual([
            {
                type: "External",
                text: "TICKET-42",
                label: "Open TICKET-42",
                start: { x: 15, y: 0 },
                end: { x: 3, y: 1 },
            },
        ]);
        links[0].activate();
        expect(activated).toStrictEqual(["TICKET-42"]);
    });

    it("wide characters before the link: string indices become the right cells", async () => {
        const registry = new TerminalLinkProviderService();
        registry.registerLinkProvider(ticketProvider());
        const buf = await buffer("\u0449中文 TICKET-1");
        const [link] = await new TerminalExternalLinkProvider(registry, 1).provideLinks(buf, 0);
        // The Cyrillic letter takes one cell, each CJK character two.
        expect([link.start, link.end]).toStrictEqual([
            { x: 6, y: 0 },
            { x: 13, y: 0 },
        ]);
    });

    it("every provider's links in registration order", async () => {
        const registry = new TerminalLinkProviderService();
        registry.registerLinkProvider(ticketProvider());
        registry.registerLinkProvider({
            provideLinks: () =>
                Promise.resolve([{ startIndex: 0, length: 3, label: undefined, activate: () => undefined }]),
        });
        const buf = await buffer("see TICKET-1");
        const links = await new TerminalExternalLinkProvider(registry, 1).provideLinks(buf, 0);
        expect(links.map((link) => link.text)).toStrictEqual(["TICKET-1", "see"]);
    });

    it("without providers, on an empty line or past the buffer end: no question", async () => {
        const registry = new TerminalLinkProviderService();
        const buf = await buffer("TICKET-1\r\n\r\nx");
        const provider = new TerminalExternalLinkProvider(registry, 1);
        await expect(provider.provideLinks(buf, 0)).resolves.toStrictEqual([]);
        const asked: [number, string][] = [];
        registry.registerLinkProvider(ticketProvider(asked));
        await expect(provider.provideLinks(buf, 1)).resolves.toStrictEqual([]);
        await expect(provider.provideLinks(buf, 99)).resolves.toStrictEqual([]);
        expect(asked).toStrictEqual([]);
    });

    it("a line longer than 2000 characters is not sent; 2000 is", async () => {
        const registry = new TerminalLinkProviderService();
        const asked: [number, string][] = [];
        registry.registerLinkProvider(ticketProvider(asked));
        const provider = new TerminalExternalLinkProvider(registry, 1);
        const exact = await buffer("x".repeat(2000), 100);
        await provider.provideLinks(exact, 0);
        expect(asked.map(([, line]) => line.length)).toStrictEqual([2000]);
        const over = await buffer("x".repeat(2001), 100);
        await expect(provider.provideLinks(over, 0)).resolves.toStrictEqual([]);
        expect(asked).toHaveLength(1);
    });

    it("the same line again asks nothing; another line, changed text or providers ask again", async () => {
        const registry = new TerminalLinkProviderService();
        const asked: [number, string][] = [];
        registry.registerLinkProvider(ticketProvider(asked));
        const provider = new TerminalExternalLinkProvider(registry, 1);
        const session = await emulatorWith("TICKET-1 and more text\r\nTICKET-2", 20, 5);
        sessions.push(session);
        const buf = session.buffer!;
        const first = await provider.provideLinks(buf, 0);
        // Row 1 is the wrapped tail of the same line.
        await expect(provider.provideLinks(buf, 1)).resolves.toBe(first);
        expect(asked).toHaveLength(1);
        await provider.provideLinks(buf, 2);
        await provider.provideLinks(buf, 0);
        expect(asked.map(([, line]) => line)).toStrictEqual([
            "TICKET-1 and more text",
            "TICKET-2",
            "TICKET-1 and more text",
        ]);
        await new Promise<void>((resolve) => {
            const subscription = session.onUpdate(() => {
                subscription.dispose();
                resolve();
            });
            session.feed("\x1b[1;1HTICKET-3");
        });
        await provider.provideLinks(buf, 0);
        expect(asked.at(-1)?.[1]).toBe("TICKET-3 and more text");
        const registration = registry.registerLinkProvider(ticketProvider());
        await provider.provideLinks(buf, 0);
        expect(asked).toHaveLength(5);
        registration.dispose();
        await provider.provideLinks(buf, 0);
        expect(asked).toHaveLength(6);
    });

    it("a resize that rewraps the same line asks again: the cells moved", async () => {
        const registry = new TerminalLinkProviderService();
        const asked: [number, string][] = [];
        registry.registerLinkProvider(ticketProvider(asked));
        const provider = new TerminalExternalLinkProvider(registry, 1);
        const session = await emulatorWith("see the ticket TICKET-42 now", 20, 5);
        sessions.push(session);
        const before = await provider.provideLinks(session.buffer!, 0);
        expect(before.map((link) => link.end)).toStrictEqual([{ x: 3, y: 1 }]);
        session.resize(30, 5);
        const after = await provider.provideLinks(session.buffer!, 0);
        expect(asked).toHaveLength(2);
        expect(after.map((link) => link.end)).toStrictEqual([{ x: 23, y: 0 }]);
    });
});

describe("TerminalLinkProviderService", () => {
    it("keeps the providers in registration order until each is disposed", () => {
        const registry = new TerminalLinkProviderService();
        const first = ticketProvider();
        const second = ticketProvider();
        const registration = registry.registerLinkProvider(first);
        registry.registerLinkProvider(second);
        expect([...registry.linkProviders]).toStrictEqual([first, second]);
        registration.dispose();
        expect([...registry.linkProviders]).toStrictEqual([second]);
    });
});
