import { resolve } from "node:path";

import { StyleFlags } from "@tuidom/core/common/styleFlags";

import { GRAPHQL_ID, GRAPHQL_SAMPLE_DIR } from "../helpers/graphqlFixture.ts";
import { waitUntil } from "../helpers/waitFor.ts";

import { defineScenario } from "./framework.ts";

// GraphQL from the marketplace: the REAL stock GraphQL.vscode-graphql is installed by id, and its dependency
// GraphQL.vscode-graphql-syntax (language, grammar, `gql` injection) comes along. The demo covers the spec: the
// highlighted query with the unknown field squiggle, completion and hover by the schema, Go to Definition into
// schema.graphql, and the same completion inside a `gql` template in TypeScript.

export default defineScenario({
    name: "graphql",
    title: "GraphQL from the marketplace: schema validation, completion, hover, definition, gql in TypeScript",
    open: [GRAPHQL_SAMPLE_DIR, resolve(GRAPHQL_SAMPLE_DIR, "query.graphql")],
    installVsix: [GRAPHQL_ID],
    network: true,
    cols: 100,
    rows: 24,
    // Extension host scenarios run a subprocess: Linux only.
    skipOn: ["win32", "darwin"],
    async run(editor) {
        const lineEnd = async (line: number): Promise<void> => {
            await editor.sendKey("Ctrl+Home");
            for (let i = 1; i < line; i++) await editor.sendKey("ArrowDown");
            await editor.sendKey("End");
        };
        const completeAu = async (): Promise<void> => {
            await editor.sendKey("Enter");
            await editor.sendKey("a");
            await editor.sendKey("u");
            await editor.waitForNode("#suggestWidget", { timeoutMs: 30_000 });
            await editor.waitForText((t) => t.includes("author  Author"), { timeoutMs: 30_000 });
        };

        // `pages` is not a field of `Book`: the squiggle, its message on Ctrl+K Ctrl+U.
        await editor.waitForText((t) => t.includes("query Shelf {"));
        await waitUntil(
            () => editor.captureFrame(),
            (frame) => frame.cells.some((cell) => (cell.style & StyleFlags.Undercurl) !== 0),
            { describe: "undercurl under the unknown field", timeoutMs: 180_000, intervalMs: 500 },
        );
        await lineEnd(4);
        await editor.sendKey("ArrowLeft");
        await editor.sendKey("Ctrl+K");
        await editor.sendKey("Ctrl+U");
        await editor.waitForText((t) => t.includes('Cannot query field "pages" on type "Book".'), {
            timeoutMs: 30_000,
        });
        await editor.capture("validation");
        await editor.sendKey("Escape");

        // A new field after `title`: the schema's `author` in the popup.
        await lineEnd(3);
        await completeAu();
        await editor.capture("completion");
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("author"), { timeoutMs: 20_000 });

        // Hover on `title`: the type and the description from the schema.
        await lineEnd(3);
        await editor.sendKey("ArrowLeft");
        await editor.sendKey("Ctrl+K");
        await editor.sendKey("Ctrl+U");
        await editor.waitForText((t) => t.includes("Book.title: String!") && t.includes("The book's title."), {
            timeoutMs: 30_000,
        });
        await editor.capture("hover");
        await editor.sendKey("Escape");

        // F12 on `title` opens schema.graphql on the field.
        await editor.sendKey("F12");
        await editor.waitForText((t) => t.includes("type Book {") && t.includes("schema.graphql"), {
            timeoutMs: 30_000,
        });
        await editor.capture("definition");

        // The same query in a `gql` template in TypeScript: highlighted and completed by the schema.
        await editor.sendKey("Ctrl+P");
        await editor.waitForNode("#quickInput");
        await editor.sendText("app.ts");
        await editor.waitForText((t) => t.includes("app.ts"), { timeoutMs: 20_000 });
        await editor.sendKey("Enter");
        await editor.waitForText((t) => t.includes("query Names {"));
        await lineEnd(5);
        await completeAu();
        await editor.capture("gql-template");
        await editor.sendKey("Escape");
    },
});
