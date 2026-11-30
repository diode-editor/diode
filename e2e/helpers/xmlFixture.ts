import { fileURLToPath } from "node:url";

// redhat.vscode-xml from the registry: the platform-specific vsix with the native LemMinX binary, no Java needed.

export const XML_ID = "redhat.vscode-xml";

/**
 * `broken.xml` has an unclosed `<item>`; `note.xml` is bound to `note.xsd` with `xsi:noNamespaceSchemaLocation` and
 * has a `<subject>` the schema does not allow; `messy.xml` is on one line for Format Document.
 */
export const XML_SAMPLE_DIR = fileURLToPath(new URL("../fixtures/xmlSample", import.meta.url));

/** The extension asks about Red Hat telemetry with a toast on start; the smoke and the demo turn it off. */
export const XML_SETTINGS = { "redhat.telemetry.enabled": false } as const;
