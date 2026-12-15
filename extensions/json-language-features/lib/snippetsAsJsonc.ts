// Snippets files are JSON with comments: upstream's server lets them through because the core's snippets schema
// (`vscode://schemas/snippets`, `allowComments`, `allowTrailingCommas`) matches them. Diode hands the server no core
// schemas (#1412, decision (a)), and the server allows comments by language only for `jsonc`: every comment of a
// snippets file (Configure Snippets writes a template of nothing but comments) would be an error. The server is told
// the document is `jsonc`; the editor keeps `snippets`.

export const DID_OPEN_METHOD = "textDocument/didOpen";

interface IDidOpenParams {
    readonly textDocument: { readonly languageId: string };
}

/** `didOpen` params with a snippets document turned into `jsonc`; anything else as it is. */
export function snippetsAsJsonc<P>(params: P): P {
    const textDocument = (params as Partial<IDidOpenParams> | undefined)?.textDocument;
    if (textDocument?.languageId !== "snippets") return params;
    return { ...params, textDocument: { ...textDocument, languageId: "jsonc" } };
}
