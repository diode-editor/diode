// Upstream's client turns a `./` url of `contributes.jsonValidation` into `Uri.joinPath(extension.extensionUri, url)`:
// a file inside the extension. A diode builtin's root is virtual (`/extensions/<name>/out`, its code comes from the
// bundle), so the server would warn "Unable to load schema" on every matching file (`package.json` for
// html-language-features). Those associations are dropped before they reach the server.

import type { ISchemaAssociation } from "../client/src/jsonClient.ts";

export const SCHEMA_ASSOCIATIONS_METHOD = "json/schemaAssociations";

/** Associations whose schema lies under one of `missingRoots` (extension root URIs not on disk) are left out. */
export function dropSchemasUnder(
    associations: readonly ISchemaAssociation[],
    missingRoots: readonly string[],
): { readonly kept: ISchemaAssociation[]; readonly dropped: ISchemaAssociation[] } {
    const kept: ISchemaAssociation[] = [];
    const dropped: ISchemaAssociation[] = [];
    for (const association of associations) {
        const unreachable = missingRoots.some((root) => association.uri.startsWith(`${root}/`));
        (unreachable ? dropped : kept).push(association);
    }
    return { kept, dropped };
}
