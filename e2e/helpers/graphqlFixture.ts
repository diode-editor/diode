import { fileURLToPath } from "node:url";

// GraphQL.vscode-graphql runs its language server from the vsix; the language, grammar and the `gql` injection come
// from its dependency GraphQL.vscode-graphql-syntax, which the registry installs along with it.

export const GRAPHQL_ID = "GraphQL.vscode-graphql";

/**
 * `.graphqlrc.yml` points at `schema.graphql` (`Book` with a described `title` and an `author`); `query.graphql` asks
 * for `pages`, which `Book` has not; `app.ts` holds the same kind of query in a `gql` template literal.
 */
export const GRAPHQL_SAMPLE_DIR = fileURLToPath(new URL("../fixtures/graphqlSample", import.meta.url));
