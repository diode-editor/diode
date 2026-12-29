import type { IRange } from "../../../common/core/iRange.ts";
import { createTextEdit } from "../../../common/core/iTextEdit.ts";
import type { IDocumentPasteEditContent } from "../../../common/languages/iDocumentPasteEditSource.ts";
import type { BulkEdit } from "../../../common/languages/workspaceEdit.ts";
import { SnippetParser } from "../../snippet/browser/snippetParser.ts";

/** Upstream `createCombinedWorkspaceEdit`: the text as a snippet at every range, plus the additional edit. */
export function createCombinedWorkspaceEdit(
    resource: string,
    ranges: readonly IRange[],
    { insertText, additionalEdit = [] }: IDocumentPasteEditContent,
): BulkEdit {
    const template = typeof insertText === "string" ? SnippetParser.escape(insertText) : insertText.snippet;
    if (template === "") return additionalEdit;
    const text = typeof insertText === "string" ? `${template}$0` : template;
    return [
        { resource, edits: ranges.map((range) => ({ ...createTextEdit(range, text), insertAsSnippet: true })) },
        ...additionalEdit,
    ];
}

/** Upstream `HierarchicalKind.contains`. */
export function kindContains(kind: string, other: string): boolean {
    return kind === "" || kind === other || other.startsWith(`${kind}.`);
}

/** Upstream `sortEditsByYieldTo`: a topological sort that keeps the order otherwise; a cycle stays as it came. */
export function sortEditsByYieldTo<T extends { readonly kind: string; readonly yieldTo?: readonly string[] }>(
    edits: readonly T[],
): T[] {
    const sorted = new Set<T>();
    const visiting = new Set<T>();
    const visit = (edit: T): void => {
        if (visiting.has(edit)) return;
        visiting.add(edit);
        for (const other of edits) {
            if (edit.yieldTo?.some((kind) => kindContains(kind, other.kind)) === true) visit(other);
        }
        sorted.add(edit);
    };
    edits.forEach(visit);
    return [...sorted];
}
