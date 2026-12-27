/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
//@diode:shim microsoft/vscode@1.127.0 src/vs/editor/common/cursorCommon.ts
// Narrow extraction: what the vendored `languages/autoIndent.ts` reads of the configuration.

import type { EditorAutoIndentStrategy } from "./config/editorOptions.ts";

export interface CursorConfiguration {
    readonly autoIndent: EditorAutoIndentStrategy;
    readonly autoClosingPairs: {
        readonly autoClosingPairsOpenByEnd: ReadonlyMap<string, readonly unknown[]>;
    };
}
