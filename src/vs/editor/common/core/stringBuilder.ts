/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
//@diode:shim microsoft/vscode@1.127.0 src/vs/editor/common/core/stringBuilder.ts
// Narrow extraction for languages/supports/richEditBrackets.ts. Every platform we ship to is little-endian.

let platformTextDecoder: TextDecoder | undefined;

export function getPlatformTextDecoder(): TextDecoder {
    platformTextDecoder ??= new TextDecoder("UTF-16LE");
    return platformTextDecoder;
}
