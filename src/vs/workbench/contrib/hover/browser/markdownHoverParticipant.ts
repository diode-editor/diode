import type { ICancellationToken } from "../../../../base/common/cancellation.ts";
import type { ILanguageFeaturesService } from "../../../../editor/common/services/languageFeatures.ts";
import { splitMarkdownSections } from "../../../../platform/hover/common/markdownPlainText.ts";
import type { TextEditorPane } from "../../../browser/parts/editor/textEditorPane.ts";

import { requestHovers } from "./getHover.ts";
import type { IEditorHoverParticipant, IHoverAnchor, IHoverPart } from "./hoverTypes.ts";

/** The popup drops empty sections. */
function hoverBlocks(contents: readonly string[]): string[] {
    const blocks: string[] = [];
    for (const content of contents) {
        const [first, ...rest] = splitMarkdownSections(content);
        const tail = blocks.pop() ?? "";
        blocks.push([tail, first].filter((text) => text !== "").join("\n\n"), ...rest);
    }
    return blocks;
}

/** Upstream `MarkdownHoverParticipant`: the decorations' `hoverMessage`, then the answers of the hover providers. */
export class MarkdownHoverParticipant implements IEditorHoverParticipant {
    public readonly hoverOrdinal = 3;

    public constructor(private readonly languageFeatures: ILanguageFeaturesService) {}

    public computeSync(editor: TextEditorPane, { target }: IHoverAnchor): IHoverPart[] {
        return editor
            .getDecorationHovers(target.position)
            .map(({ range, hoverMessage }) => ({ range, blocks: hoverBlocks(hoverMessage) }));
    }

    public computeAsync(
        editor: TextEditorPane,
        { target: { position } }: IHoverAnchor,
        token: ICancellationToken,
    ): Promise<IHoverPart[]>[] {
        const request = {
            uri: editor.uri.toString(),
            languageId: editor.languageId,
            versionId: editor.model.document.versionId,
            line: position.line,
            character: position.character,
        };
        return requestHovers(this.languageFeatures.hoverProvider, editor, request, token).map((answer) =>
            answer.then((hover) => {
                if (hover === undefined) return [];
                // Without a range the answer is for the asked character alone.
                return [
                    { range: hover.range ?? { start: position, end: position }, blocks: hoverBlocks(hover.contents) },
                ];
            }),
        );
    }
}
