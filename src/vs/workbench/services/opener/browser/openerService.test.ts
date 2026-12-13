import { describe, expect, it } from "vitest";

import { CommandRegistry } from "../../../../platform/commands/common/commandRegistry.ts";

import { linkTargetOf, OpenerService } from "./openerService.ts";

describe("linkTargetOf", () => {
    it.each([
        ["command:foo", { command: "foo", args: [] }],
        ["command:foo?%5B1%2C%22two%22%5D", { command: "foo", args: [1, "two"] }],
        ['command:foo?["a",{"b":2}]', { command: "foo", args: ["a", { b: 2 }] }],
        ["command:foo?%7B%22x%22%3A1%7D", { command: "foo", args: [{ x: 1 }] }],
        ["command:foo?42", { command: "foo", args: [42] }],
        ["command:foo?not-json", { command: "foo", args: [] }],
        ["command:foo?%E0%A4%A", { command: "foo", args: [] }],
        // Not URL-encoded and not decodable: parsed as written.
        ['command:foo?["50%"]', { command: "foo", args: ["50%"] }],
        ["https://example.invalid/a?b=1", { url: "https://example.invalid/a?b=1" }],
        ["file:///tmp/a.tf", { url: "file:///tmp/a.tf" }],
    ])("%s", (href, target) => {
        expect(linkTargetOf(href)).toEqual(target);
    });
});

function setup() {
    const commands = new CommandRegistry();
    const ran: unknown[][] = [];
    commands.register("probe.run", (...args: unknown[]) => {
        ran.push(args);
    });
    const external: string[] = [];
    const files: string[] = [];
    const opener = new OpenerService(
        commands,
        {
            open: (url) => {
                external.push(url);
                return Promise.resolve(true);
            },
        },
        {
            openFile: (path) => {
                files.push(path);
            },
        },
    );
    return { opener, ran, external, files, commands };
}

describe("OpenerService", () => {
    it("a command href runs the command with its arguments: an array is the list, anything else one argument", () => {
        const { opener, ran } = setup();
        opener.open("command:probe.run?%5B%22a%22%2C1%5D");
        opener.open('command:probe.run?{"x":1}');
        opener.open("command:probe.run");
        opener.open("command:probe.run?broken{");

        expect(ran).toEqual([["a", 1], [{ x: 1 }], [], []]);
    });

    it("a parsed target runs as given; a command target without args gets none", () => {
        const { opener, ran } = setup();
        opener.open({ command: "probe.run", args: [7] });
        opener.open({ command: "probe.run" });

        expect(ran).toEqual([[7], []]);
    });

    it("an unknown command does nothing and does not throw", () => {
        const { opener, ran, external, files } = setup();

        expect(() => {
            opener.open("command:no.such.command");
        }).not.toThrow();
        expect([ran, external, files]).toEqual([[], [], []]);
    });

    it("http(s) and mailto links go to the external opener as written, any case of the scheme", () => {
        const { opener, external, files } = setup();
        opener.open("https://example.com/a?b=1");
        opener.open("http://example.com");
        opener.open("HTTPS://example.com/up");
        opener.open("mailto:a@example.com");

        expect(external).toEqual([
            "https://example.com/a?b=1",
            "http://example.com",
            "HTTPS://example.com/up",
            "mailto:a@example.com",
        ]);
        expect(files).toEqual([]);
    });

    it("a file: link opens the file in the editor", () => {
        const { opener, external, files } = setup();
        opener.open("file:///tmp/dir/a%20b.ts");

        expect(files).toEqual(["/tmp/dir/a b.ts"]);
        expect(external).toEqual([]);
    });

    it("other schemes open nothing", () => {
        const { opener, external, files, ran } = setup();
        opener.open("ftp://example.com/x");
        opener.open("xmailto:a@example.com");
        opener.open("xhttp://example.com");
        opener.open("httpsx://example.com");

        expect([external, files, ran]).toEqual([[], [], []]);
    });
});
