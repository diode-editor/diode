import { fileURLToPath } from "node:url";

import { YAML_SETTINGS } from "../../src/TestUtils/yamlFixture.ts";

// redhat.vscode-xml from the registry: the platform-specific vsix with the native LemMinX binary, no Java needed.

export const XML_ID = "redhat.vscode-xml";

/**
 * `broken.xml` has an unclosed `<item>`; `note.xml` is bound to `note.xsd` with `xsi:noNamespaceSchemaLocation` and
 * has a `<subject>` the schema does not allow; `messy.xml` is on one line for Format Document.
 */
export const XML_SAMPLE_DIR = fileURLToPath(new URL("../fixtures/xmlSample", import.meta.url));

/** Red Hat telemetry off, the same toast as in YAML. */
export const XML_SETTINGS = YAML_SETTINGS;
