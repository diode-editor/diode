import type { LinkedTextNode } from "../../../base/common/linkedText.ts";

const THEMATIC_BREAK = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
/** A fenced-block fence: inside it `---` is content (YAML), not a separator. */
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
/** An ATX heading's opening `#`s (CommonMark: up to 3 spaces of indent, 1 to 6 `#`, then a space or the line end). */
const ATX_HEADING = /^ {0,3}#{1,6}(?:[ \t]+|$)/;
/** The optional closing `#`s: preceded by a space (or alone), so `C#` keeps its `#`. */
const ATX_CLOSING = /(?:^|[ \t]+)#+[ \t]*$/;

/** The closing fence is of the opener's kind and no shorter. */
function closesFence(opener: string | undefined, fence: string): boolean {
    // Stryker disable next-line MethodExpression: a fence is one character repeated, so startsWith ≡ endsWith
    return opener?.startsWith(fence[0]) === true && opener.length >= fence.length;
}

/** `#### Person` from the YAML server is the text `Person`; a `# comment` inside a fenced block stays. */
function stripHeadings(value: string): string {
    let fence: string | null = null;
    return value
        .split("\n")
        .map((line) => {
            const opener = FENCE.exec(line)?.[1];
            if (fence !== null) {
                if (closesFence(opener, fence)) fence = null;
                return line;
            }
            if (opener !== undefined) {
                fence = opener;
                return line;
            }
            return ATX_HEADING.test(line) ? line.replace(ATX_HEADING, "").replace(ATX_CLOSING, "") : line;
        })
        .join("\n");
}

/** CommonMark raw HTML (§6.6) whitespace: spaces or tabs with at most one line ending (a tag wraps inside a paragraph). */
// Unambiguous (a run of spaces matches one way only), so a long run with no `>` doesn't backtrack.
const HTML_OPTIONAL_SPACE = String.raw`[ \t]*(?:\n[ \t]*)?`;
const HTML_SPACE = String.raw`(?=[ \t\n])${HTML_OPTIONAL_SPACE}`;
const HTML_ATTRIBUTE = String.raw`${HTML_SPACE}[A-Za-z_:][\w.:-]*(?:${HTML_OPTIONAL_SPACE}=${HTML_OPTIONAL_SPACE}(?:[^"'=<>\x60\s]+|'[^']*'|"[^"]*"))?`;
/** An open tag (`/>` included), a closing tag or a comment; `a < b`, `<https://…>` and `<user@host>` are not tags. */
const HTML_TAG = new RegExp(
    [
        String.raw`<[A-Za-z][A-Za-z0-9-]*(?:${HTML_ATTRIBUTE})*${HTML_OPTIONAL_SPACE}\/?>`,
        String.raw`<\/[A-Za-z][A-Za-z0-9-]*${HTML_OPTIONAL_SPACE}>`,
        String.raw`<!--(?:-?>|[\s\S]*?-->)`,
    ].join("|"),
    "g",
);
const NAMED_ENTITIES: Readonly<Record<string, string>> = {
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
    // A plain space, not U+00A0: the same indent in the terminal, and the popup still wraps there.
    nbsp: " ",
};

/** `&amp;`, `&#39;`, `&#x41;`; an unknown name stays as is, an invalid code point is U+FFFD (CommonMark). */
function decodeEntities(value: string): string {
    return value.replace(
        /&(?:#(\d{1,7}|[xX][\da-fA-F]{1,6})|([A-Za-z]+));/g,
        // `name` is read only when `numeric` didn't match, and then it did.
        (all, numeric: string | undefined, name: string) => {
            if (numeric === undefined) return NAMED_ENTITIES[name] ?? all;
            // `0x41` and `041` are both numbers to Number().
            const code = Number("0" + numeric);
            return code === 0 || code > 0x10ffff ? "\uFFFD" : String.fromCodePoint(code);
        },
    );
}

/**
 * Hides backslash escapes (any ASCII punctuation) and code spans of N backticks (CommonMark §6.1)
 * through `hide`: nothing after this sees their contents.
 */
function hideInline(value: string, hide: (text: string) => string): string {
    let result = "";
    let index = 0;
    while (index < value.length) {
        const char = value[index];
        // At the end of the value `value[index + 1]` is undefined, and "undefined" has no punctuation.
        if (char === "\\" && /[!-/:-@[-`{-~]/.test(value[index + 1])) {
            result += hide(value[index + 1]);
            index += 2;
        } else if (char === "`") {
            let end = index;
            while (value[end] === "`") end += 1;
            const run = value.slice(index, end);
            const close = new RegExp(String.raw`(?<!\x60)${run}(?!\x60)`, "g");
            close.lastIndex = index + run.length;
            const match = close.exec(value);
            if (match === null) {
                result += run;
                index += run.length;
            } else {
                const content = value.slice(index + run.length, match.index);
                const padded = content.startsWith(" ") && content.endsWith(" ") && content.trim() !== "";
                result += hide(padded ? content.slice(1, -1) : content);
                index = match.index + run.length;
            }
        } else {
            result += char;
            index += 1;
        }
    }
    return result;
}

/** There's no markdown renderer (docs/arch/Extensions.md#lsp-и-стоковые-клиенты), so the popup gets plain text. */
export function stripMarkdown(value: string): string {
    return strip(value, (label) => label);
}

/** Marks a link's label in the stripped text: `\u0001<index>\u0002label\u0003`. */
// eslint-disable-next-line no-control-regex -- \u0001-\u0003 are the markers stripMarkdownLinked puts around a link
const LINK_RUN = /\u0001(\d+)\u0002([^\u0003]*)\u0003/g;

/**
 * {@link stripMarkdown} that keeps each `[label](href)` as a link: the label is stripped as the text around it,
 * the href is what `<…>` wraps, else its first word (a `"title"` after it is dropped). An image `![alt](src)` stays text.
 */
export function stripMarkdownLinked(value: string): LinkedTextNode[] {
    // Stryker disable next-line ArrayDeclaration: equivalent — each link is read back by the index of its own push
    const hrefs: string[] = [];
    // eslint-disable-next-line no-control-regex -- the link markers below must not come from the text itself
    const text = strip(value.replace(/[\u0001-\u0003]/g, ""), (label, href) => {
        const destination = href.trim();
        hrefs.push(decodeEntities(/^<([^>]*)>/.exec(destination)?.[1] ?? destination.split(/\s/)[0]));
        return "\u0001" + String(hrefs.length - 1) + "\u0002" + label + "\u0003";
    });
    const nodes: LinkedTextNode[] = [];
    let index = 0;
    for (const match of text.matchAll(LINK_RUN)) {
        if (match.index > index) nodes.push(text.slice(index, match.index));
        nodes.push({ label: match[2], href: hrefs[Number(match[1])] });
        index = match.index + match[0].length;
    }
    if (index < text.length) nodes.push(text.slice(index));
    return nodes;
}

/** `link` turns a `[label](href)` (href with its hidden code and escapes back) into text. */
function strip(value: string, link: (label: string, href: string) => string): string {
    // Code and escaped characters are hidden FIRST: otherwise
    // `\*text\*` would be parsed along the way as "italic" and `Array<string>` in code as a tag.
    // Stryker disable next-line ArrayDeclaration: the hidden-text accumulator; an index is taken after its push, so a seed entry is never read
    const hidden: string[] = [];
    const hide = (text: string): string => {
        hidden.push(text);
        return "\u0000" + String(hidden.length - 1) + "\u0000";
    };
    const unhide = (text: string): string =>
        // eslint-disable-next-line no-control-regex -- \u0000 is the very marker used above to hide code and escaped characters
        text.replace(/\u0000(\d+)\u0000/g, (_all, index: string) => hidden[Number(index)]);
    const fenced = value.replace(/```[^\n]*\n([\s\S]*?)\n?```/g, (_all, content: string) => hide(content));
    const markup = stripHeadings(hideInline(fenced, hide))
        // Tags go, the text between them stays: upstream drops them without supportHtml and sanitizes them with it.
        .replace(HTML_TAG, "")
        .replace(/\*\*([^*]+)\*\*/g, "$1")
        .replace(/__([^_]+)__/g, "$1")
        .replace(/\*([^*]+)\*/g, "$1")
        // `_italic_` only at a word boundary, as in CommonMark: inside
        // `aws_instance` or `snake_case` underscores stay.
        .replace(/(^|[^\p{L}\p{N}_])_([^_\s](?:[^_]*[^_\s])?)_(?![\p{L}\p{N}_])/gu, "$1$2")
        // One level of balanced brackets in the label and of parentheses in the target (CommonMark): `[a [b]](x)`,
        // `(https://en.wikipedia.org/wiki/Foo_(bar))`.
        .replace(
            /(!?)\[((?:[^[\]]|\[[^[\]]*\])*)\]\(((?:[^()]|\([^()]*\))*)\)/g,
            (_all, bang: string, label: string, href: string) =>
                bang === "" ? link(label, unhide(href)) : bang + label,
        );
    // Entities after the tags: `&lt;span&gt;` stays the text `<span>`, as upstream.
    return unhide(decodeEntities(markup)).trim();
}

/**
 * Empty sections are kept: they show the separator was at the edge. `---` right below a paragraph
 * line is a setext heading underline (CommonMark), not a separator.
 */
export function splitMarkdownSections(value: string): string[] {
    return sectionSources(value).map(stripMarkdown);
}

/** `vscode.MarkdownString.isTrusted`: every `command:` link runs, only those of `enabledCommands`, or none. */
export type MarkdownTrust = boolean | { readonly enabledCommands: readonly string[] };

/** Upstream `IMarkdownString`, what the tooltips read of it. */
export interface IMarkdownTooltip {
    readonly value: string;
    /** Which `command:` links the popup lets a click run. */
    readonly isTrusted?: MarkdownTrust;
    /** `$(name)` is drawn as an icon; without it the markup stays literal. */
    readonly supportThemeIcons?: boolean;
}

/** Upstream `markdownRenderer`: whether a link's `href` stays a link; any other scheme is its label. */
function isAllowedLink(href: string, trust: MarkdownTrust | undefined): boolean {
    // Upstream markdown renderer's `allowedLinkSchemes`, `command` aside: it needs trust.
    if (/^(?:https?|mailto|file):/i.test(href)) return true;
    if (!/^command:/i.test(href) || trust === undefined || trust === false) return false;
    return trust === true || trust.enabledCommands.includes(href.slice("command:".length).split("?")[0]);
}

/**
 * {@link splitMarkdownSections} with the links kept, as {@link stripMarkdownLinked} does; a `command:` link
 * without `trust` for it, or a link of another scheme than `http(s)`, `mailto` and `file`, is its label.
 */
export function splitMarkdownSectionsLinked(value: string, trust: MarkdownTrust | undefined): LinkedTextNode[][] {
    return sectionSources(value).map((source) =>
        stripMarkdownLinked(source).map((node) =>
            typeof node === "string" || isAllowedLink(node.href, trust) ? node : node.label,
        ),
    );
}

/**
 * Upstream `hideOnHover: !containsLink` (`hoverWidget.ts`): its naive check, any `](` or `</a>`, lets the mouse
 * onto the popup.
 */
export function containsMarkdownLink(value: string): boolean {
    return value.includes("](") || value.includes("</a>");
}

function sectionSources(value: string): string[] {
    const sections: string[][] = [[]];
    let fence: string | null = null;
    let paragraph = false;
    for (const line of value.split("\n")) {
        const current = sections[sections.length - 1];
        const opener = FENCE.exec(line)?.[1];
        const ruler = THEMATIC_BREAK.exec(line)?.[1];
        if (fence !== null) {
            if (closesFence(opener, fence)) fence = null;
            current.push(line);
            paragraph = false;
        } else if (opener !== undefined) {
            // `paragraph` is reset by the very first line inside the block (the branch above).
            fence = opener;
            current.push(line);
        } else if (ruler !== undefined) {
            if (!(paragraph && ruler === "-")) sections.push([]);
            paragraph = false;
        } else {
            current.push(line);
            paragraph = line.trim() !== "";
        }
    }
    return sections.map((lines) => lines.join("\n"));
}
