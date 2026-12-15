import type { IExtensionTerminalLinkProvider } from "../../../../api/common/iExtensionWindowSinks.ts";
import type { ITerminalBuffer } from "../../../terminal/common/terminalBuffer.ts";
import { convertLinkRangeToBuffer, getXtermLineContent } from "../common/terminalLinkHelpers.ts";
import { getWrappedLine, type ITerminalCellRange } from "../common/terminalLinkProvider.ts";

/** A link an extension provided: Ctrl+click hands it back to the extension, the editor opens nothing itself. */
export interface ITerminalExternalLink extends ITerminalCellRange {
    readonly type: "External";
    readonly text: string;
    /** The extension's `tooltip`: carried, not drawn. */
    readonly label: string | undefined;
    activate(): void;
}

/** Upstream `TerminalExternalLinkDetector.maxLinkLength`: a longer line is not sent to the extensions. */
const MAX_LINK_LENGTH = 2000;

interface ICachedAnswer {
    readonly providers: readonly IExtensionTerminalLinkProvider[];
    readonly startLine: number;
    readonly cols: number;
    readonly text: string;
    readonly links: Promise<ITerminalExternalLink[]>;
}

/**
 * Upstream `TerminalExternalLinkDetector` behind `TerminalLinkDetectorAdapter`, for one terminal: the extensions'
 * links on the wrapped line around a row, every provider's in registration order.
 *
 * The answer for the last line is kept, like the line cache of xterm's `Linkifier`: pointer moves along the same
 * line and the click after them ask nothing new. It also keeps the link ids valid: the subprocess drops a
 * terminal's links on its next request for that terminal.
 */
export class TerminalExternalLinkProvider {
    private cached: ICachedAnswer | undefined;

    public constructor(
        private readonly registry: { readonly linkProviders: ReadonlySet<IExtensionTerminalLinkProvider> },
        private readonly terminalId: number,
    ) {}

    public provideLinks(buffer: ITerminalBuffer, row: number): Promise<ITerminalExternalLink[]> {
        const providers = [...this.registry.linkProviders];
        if (providers.length === 0) return Promise.resolve([]);
        const wrapped = getWrappedLine(buffer, row, MAX_LINK_LENGTH);
        if (wrapped === undefined) return Promise.resolve([]);
        const { lines, startLine, endLine } = wrapped;
        const cols = buffer.cols;
        const text = getXtermLineContent(buffer, startLine, endLine, cols);
        if (text === "" || text.length > MAX_LINK_LENGTH) return Promise.resolve([]);
        const cached = this.cached;
        if (
            cached?.startLine === startLine &&
            cached.cols === cols &&
            cached.text === text &&
            sameProviders(cached.providers, providers)
        ) {
            return cached.links;
        }
        const links = Promise.all(providers.map((provider) => provider.provideLinks(this.terminalId, text))).then(
            (answers) =>
                answers.flat().map((link): ITerminalExternalLink => {
                    const range = convertLinkRangeToBuffer(
                        lines,
                        cols,
                        {
                            startColumn: link.startIndex + 1,
                            startLineNumber: 1,
                            endColumn: link.startIndex + link.length + 1,
                            endLineNumber: 1,
                        },
                        startLine,
                    );
                    return {
                        type: "External",
                        text: text.substring(link.startIndex, link.startIndex + link.length),
                        label: link.label,
                        activate: () => {
                            link.activate();
                        },
                        // The helper's range is 1-based in both axes (xterm's link API)
                        start: { x: range.start.x - 1, y: range.start.y - 1 },
                        end: { x: range.end.x - 1, y: range.end.y - 1 },
                    };
                }),
        );
        this.cached = { providers, startLine, cols, text, links };
        return links;
    }
}

function sameProviders(
    a: readonly IExtensionTerminalLinkProvider[],
    b: readonly IExtensionTerminalLinkProvider[],
): boolean {
    return a.length === b.length && a.every((provider, index) => provider === b[index]);
}
