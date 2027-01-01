import * as fs from "node:fs";
import * as path from "node:path";

import { parse as parseJsonc, type ParseError } from "jsonc-parser";

import { setProperty } from "../common/jsonEdit.ts";

import { isFileNotFound } from "./fsErrors.ts";

/** Upstream `IJSONEditingService.write`: sets one value, the rest of the file keeps its text. Returns the new text. */
export async function editJsonFile(
    filePath: string,
    jsonPath: readonly string[],
    value: unknown,
    options: {
        readonly missingContent: string;
        /** Defined: a file with parse errors is refused with this message instead of being edited. */
        readonly invalidContentError: string | undefined;
    },
): Promise<string> {
    let content = options.missingContent;
    try {
        content = await fs.promises.readFile(filePath, "utf-8");
    } catch (err) {
        if (!isFileNotFound(err)) throw err;
    }
    if (options.invalidContentError !== undefined) {
        const errors: ParseError[] = [];
        parseJsonc(content, errors, { allowTrailingComma: true, allowEmptyContent: true });
        if (errors.length > 0) throw new Error(options.invalidContentError);
    }

    const next = setProperty(content, [...jsonPath], value);

    await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
    // Stryker disable next-line StringLiteral: an empty encoding for writeFile is the same default utf-8
    await fs.promises.writeFile(filePath, next, "utf-8");
    return next;
}
