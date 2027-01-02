import type { IWireLanguageStatusItem } from "../../../api/common/wireTypes.ts";

/** As an extension's item for plain text comes off the wire. */
export function wireItem(handle: number, overrides: Partial<IWireLanguageStatusItem> = {}): IWireLanguageStatusItem {
    return {
        handle,
        id: `test.ext/item-${String(handle)}`,
        source: "test.ext",
        selector: [{ language: "plaintext" }],
        text: `Item ${String(handle)}`,
        severity: 0,
        busy: false,
        ...overrides,
    };
}
