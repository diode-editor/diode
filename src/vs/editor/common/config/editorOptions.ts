/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
//@diode:shim microsoft/vscode@1.127.0 src/vs/editor/common/config/editorOptions.ts
// Narrow extraction: the strategy the vendored auto-indent compares by level. The setting itself is declared in
// `workbench/common/configuration/editorConfiguration.ts`.

export const enum EditorAutoIndentStrategy {
    None = 0,
    Keep = 1,
    Brackets = 2,
    Advanced = 3,
    Full = 4,
}

/** Upstream `_autoIndentFromString`; a value outside the enum gets the default, as upstream `EditorEnumOption.validate`. */
export function autoIndentFromString(autoIndent: string): EditorAutoIndentStrategy {
    switch (autoIndent) {
        case "none":
            return EditorAutoIndentStrategy.None;
        case "keep":
            return EditorAutoIndentStrategy.Keep;
        case "brackets":
            return EditorAutoIndentStrategy.Brackets;
        case "advanced":
            return EditorAutoIndentStrategy.Advanced;
        default:
            return EditorAutoIndentStrategy.Full;
    }
}
