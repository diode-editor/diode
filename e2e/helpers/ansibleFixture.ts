import { fileURLToPath } from "node:url";

import { findShell } from "../../src/TestUtils/findShell.ts";
import { YAML_SETTINGS } from "../../src/TestUtils/yamlFixture.ts";

// redhat.ansible from the registry: ansible-language-server is a node script inside the universal vsix, but the hover
// is the machine's `ansible-doc` (ansible-core) and the diagnostics are its `ansible-lint` (CI installs both with
// pipx, `.github/actions/ansible-tools`).

export const ANSIBLE_ID = "redhat.ansible";

/** `playbook.yml` is Ansible by its name; ansible-lint reports the `Say hi` task (line 10). */
export const ANSIBLE_SAMPLE_DIR = fileURLToPath(new URL("../fixtures/ansibleSample", import.meta.url));

/** Red Hat telemetry off, the same toast as in YAML (a dependency of Ansible). */
export const ANSIBLE_SETTINGS = YAML_SETTINGS;

export function ansibleToolsMissing(): string | undefined {
    const missing = ["ansible-doc", "ansible-lint"].filter((tool) => findShell(tool) === undefined);
    return missing.length === 0
        ? undefined
        : `${missing.join(", ")} not found in PATH — Ansible suites skipped (CI installs ansible-core and ansible-lint with pipx)`;
}
