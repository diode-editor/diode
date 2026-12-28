/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
//@diode:shim microsoft/vscode@1.127.0 src/vs/editor/test/common/modesTestUtils.ts
// The same helper over our single-language codec: upstream's lives in languagesRegistry.ts, which we do not vendor.

import { tokenMetadata } from "../../../../TestUtils/encodedTokens.ts";
import type { StandardTokenType } from "../../common/encodedTokenAttributes.ts";
import type { ScopedLineTokens } from "../../common/languages/supports.ts";
import { createScopedLineTokens } from "../../common/languages/supports.ts";
import { createLanguageIdCodec } from "../../common/model/textModelAdapter.ts";
import { LineTokens } from "../../common/tokens/lineTokens.ts";

export interface TokenText {
    text: string;
    type: StandardTokenType;
}

export function createFakeScopedLineTokens(rawTokens: TokenText[]): ScopedLineTokens {
    let line = "";
    const tokens = rawTokens.flatMap(({ text, type }) => {
        line += text;
        return [line.length, tokenMetadata({ tokenType: type })];
    });
    const codec = createLanguageIdCodec({ languageId: "test" });
    return createScopedLineTokens(new LineTokens(new Uint32Array(tokens), line, codec), 0);
}
