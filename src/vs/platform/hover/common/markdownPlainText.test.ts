import { describe, expect, it } from "vitest";

import {
    containsMarkdownLink,
    splitMarkdownSections,
    splitMarkdownSectionsLinked,
    stripMarkdown,
    stripMarkdownLinked,
} from "./markdownPlainText.ts";

/** What ShellCheck 0.48.4 sends with `shellcheck.markdownDiagnostics` (src/markdown-diagnostics.ts). */
const SHELLCHECK_HEADER =
    '<span style="color:var(--vscode-editorWarning-foreground);"><span class="codicon codicon-warning"></span> <strong>Warning</strong></span> <span style="color:var(--vscode-descriptionForeground);">(SC2086)</span> <a href="https://www.shellcheck.net/wiki/SC2086" title="Open ShellCheck rule documentation"><span class="codicon codicon-link-external"></span></a> <span class="codicon codicon-none"></span>';
const SHELLCHECK_HOVER = SHELLCHECK_HEADER + "\n\nDouble quote to prevent globbing and word splitting\\.";

describe("stripMarkdown — plain text for the TUI popup", () => {
    it("strips code fences, inline code, bold/italic and links", () => {
        expect(stripMarkdown("```ts\nconst a: number\n```")).toBe("const a: number");
        expect(stripMarkdown("Call `compute()` **always**")).toBe("Call compute() always");
        expect(stripMarkdown("*italic* and __bold__")).toBe("italic and bold");
        expect(stripMarkdown("See [the docs](https://example.com) here")).toBe("See the docs here");
        expect(stripMarkdown("escaped \\*symbol\\*")).toBe("escaped *symbol*");
    });

    it("code keeps its emphasis characters: Tailwind's CSS hover", () => {
        expect(stripMarkdown("```css\n.p-4 {\n  padding: calc(var(--spacing) * 4) /* 1rem = 16px */;\n}\n```")).toBe(
            ".p-4 {\n  padding: calc(var(--spacing) * 4) /* 1rem = 16px */;\n}",
        );
        expect(stripMarkdown("`a * b * c` and *x*")).toBe("a * b * c and x");
        expect(stripMarkdown("`snake_case_ish_` [x](y)")).toBe("snake_case_ish_ x");
        expect(stripMarkdown("`a \\* b`")).toBe("a \\* b");
        expect(stripMarkdown("\\`not code\\` and \\*x\\*")).toBe("`not code` and *x*");
    });

    it("`_italic_` is stripped only at a word boundary — snake_case is left alone", () => {
        // terraform-ls marks the type like this: "`var.region` _string_".
        expect(stripMarkdown("`var.region`\n_string_")).toBe("var.region\nstring");
        expect(stripMarkdown("type (_string_), see aws_instance_type")).toBe("type (string), see aws_instance_type");
        expect(stripMarkdown("a_b_c and _x_y")).toBe("a_b_c and _x_y");
        expect(stripMarkdown("_ not italic _ and __")).toBe("_ not italic _ and __");
        // A non-ASCII letter after the closing `_` is a word character too (\p{L}, not \w).
        expect(stripMarkdown("_\u0441\u043b\u043e\u0432\u043e_\u044b")).toBe("_\u0441\u043b\u043e\u0432\u043e_\u044b"); // "_slovo_y"
        expect(stripMarkdown("_a_")).toBe("a");
        expect(stripMarkdown("escaped \\_symbol\\_")).toBe("escaped _symbol_");
    });

    it("multi-line tsserver hover: signature + documentation", () => {
        expect(stripMarkdown("```typescript\nconst answer: number\n```\nThe answer to the ultimate question.")).toBe(
            "const answer: number\nThe answer to the ultimate question.",
        );
    });

    it("surrounding whitespace and newlines are trimmed", () => {
        // tsserver returns documentation with a trailing newline; in the popup
        // frame it would turn into an empty line.
        expect(stripMarkdown("\n  const a: number  \n\n")).toBe("const a: number");
    });

    it("fenced block without a newline before the closing backticks", () => {
        // tsserver closes the block right after the text; the optional `\n?` in
        // the regex is exactly for this case.
        expect(stripMarkdown("```ts\nconst a: number```")).toBe("const a: number");
    });

    it("more than nine escaped characters in a row are each restored", () => {
        // The hiding index is two-digit: the restore regex must read `\d+`, not `\d`.
        const source = Array.from({ length: 12 }, (_, i) => `\\*${String(i)}\\*`).join(" ");
        expect(stripMarkdown(source)).toBe("*0* *1* *2* *3* *4* *5* *6* *7* *8* *9* *10* *11*");
    });

    it("an ATX heading loses its `#`s: the YAML server's hover starts with `#### <schema title>`", () => {
        expect(stripMarkdown("#### Person\n\nFull name")).toBe("Person\n\nFull name");
        expect(stripMarkdown("intro\n   # Indented\n##\tTab\n###### Six")).toBe("intro\nIndented\nTab\nSix");
        expect(stripMarkdown("intro\n#\nend")).toBe("intro\n\nend");
    });

    it("an ATX heading loses its closing `#` sequence too, a `#` inside the text stays", () => {
        // JSON Schema `markdownDescription: "## Name ##"` showed `Name ##` in the YAML hover
        expect(stripMarkdown("## Name ##\nPet name")).toBe("Name\nPet name");
        expect(stripMarkdown("# Title #####")).toBe("Title");
        expect(stripMarkdown("# C# language")).toBe("C# language");
        expect(stripMarkdown("# Tag #1")).toBe("Tag #1");
        expect(stripMarkdown("a\n### ###\nb")).toBe("a\n\nb");
        expect(stripMarkdown("# Spaced ##  \nb")).toBe("Spaced\nb");
    });

    it("not a heading: seven `#`s, no space after them, indent 4, an escaped `#`", () => {
        expect(stripMarkdown("####### seven\n#tag\n    # code\n\\# literal")).toBe(
            "####### seven\n#tag\n    # code\n# literal",
        );
    });

    it("a `#` comment inside a fenced block stays, and headings after the block are stripped again", () => {
        expect(stripMarkdown("```yaml\n# comment\n```\n# After")).toBe("# comment\nAfter");
        expect(stripMarkdown("~~~~\n# a\n~~~\n# b\n~~~~\n# c")).toBe("~~~~\n# a\n~~~\n# b\n~~~~\nc");
        expect(stripMarkdown("```\n# a\n~~~\n# b\n```\n# c")).toBe("# a\n~~~\n# b\nc");
    });

    it("the ShellCheck `markdownDiagnostics` header loses its tags, the text between them stays", () => {
        expect(stripMarkdown(SHELLCHECK_HOVER)).toMatch(
            /^Warning \(SC2086\) *\n\nDouble quote to prevent globbing and word splitting\.$/,
        );
        expect(stripMarkdown("Fix\\:  \n&nbsp;&nbsp;`` echo `date` ``  \n&nbsp;`$1`")).toBe(
            "Fix:  \n  echo `date`  \n $1",
        );
    });

    it("tags of every CommonMark form go: attributes, self-closing, wrapped onto the next line, comments", () => {
        expect(stripMarkdown("<strong>Warning</strong>")).toBe("Warning");
        expect(stripMarkdown('a<a href="x" title=\'y\' data-z=w hidden><span class="c"></span></a>b')).toBe("ab");
        expect(stripMarkdown('a<br/>b<br />c<hr\n  class="x"\n>d</p\n>e')).toBe("abcde");
        expect(stripMarkdown("a<!-- note -->b<!---->c<!-->d<!--->e")).toBe("abcde");
        expect(stripMarkdown("a<!-- multi\nline -->b")).toBe("ab");
        expect(stripMarkdown('<x-tag a:b_c.d-e = "1">t</x-tag>')).toBe("t");
    });

    it("not tags stay as they are", () => {
        for (const text of [
            "a < b",
            "x <3",
            "<>",
            "< span>",
            "<1abc>",
            "->",
            "a <- b",
            "<https://example.com>",
            "<user@host>",
            '<a href="x>',
            "<a b='c>",
            "<span\n\nclass=x>",
            "<a\tb=c=d>",
            "<?php ?>",
            "<!X >",
            "<![CDATA[x]]>",
            "</ a>",
            "<-x>",
            "<a/ >",
        ]) {
            expect(stripMarkdown(text)).toBe(text);
        }
    });

    it("code is untouchable: tags, entities and escapes inside it stay", () => {
        expect(stripMarkdown("`Array<string>`")).toBe("Array<string>");
        expect(stripMarkdown("```typescript\nconst a: Array<string>\n```")).toBe("const a: Array<string>");
        expect(stripMarkdown("`<span>` and `&amp;` and `\\*`")).toBe("<span> and &amp; and \\*");
        expect(stripMarkdown("```\n**bold** &lt;\n```")).toBe("**bold** &lt;");
        expect(stripMarkdown("\\<span\\>")).toBe("<span>");
    });

    it("a backslash escapes any ASCII punctuation, and nothing else", () => {
        expect(stripMarkdown("splitting\\. Don\\'t \\$var \\: \\\" \\/ \\@ \\~ \\` \\\\")).toBe(
            "splitting. Don't $var : \" / @ ~ ` \\",
        );
        expect(stripMarkdown("\\a \\1 \\ \\")).toBe("\\a \\1 \\ \\");
        expect(stripMarkdown("\\`not code`")).toBe("`not code`");
    });

    it("a code span of N backticks closes with a run of the same length; one space each side is trimmed", () => {
        expect(stripMarkdown("``a `b` c``")).toBe("a `b` c");
        expect(stripMarkdown("`` `x` ``")).toBe("`x`");
        expect(stripMarkdown("x`  a  `y")).toBe("x a y");
        expect(stripMarkdown("x`   `y")).toBe("x   y");
        expect(stripMarkdown("x` a`y")).toBe("x ay");
        expect(stripMarkdown("x`a `y")).toBe("xa y");
        expect(stripMarkdown("`a``b`")).toBe("a``b");
        expect(stripMarkdown("``a`b```c``")).toBe("a`b```c");
        expect(stripMarkdown("``a`b```c")).toBe("``a`b```c");
        expect(stripMarkdown("a ` b")).toBe("a ` b");
        expect(stripMarkdown("``a` <b>x</b>")).toBe("``a` x");
    });

    it("entities are decoded outside code, after the tags are gone", () => {
        expect(stripMarkdown("&lt;span&gt; &amp; &quot;q&quot; &apos;a&#39; x&nbsp;&nbsp;y")).toBe(
            "<span> & \"q\" 'a' x  y",
        );
        expect(stripMarkdown("&#65;&#x42;&#X43; &#0; &#x110000; &#9999999;")).toBe("ABC \uFFFD \uFFFD \uFFFD");
        expect(stripMarkdown("&#x10FFFF;")).toBe("\u{10ffff}");
        expect(stripMarkdown("&foo; &AMP; &#12345678; &#x1234567; &; &#;")).toBe(
            "&foo; &AMP; &#12345678; &#x1234567; &; &#;",
        );
        expect(stripMarkdown("&#42;not italic&#42;")).toBe("*not italic*");
    });
});

describe("splitMarkdownSections — sections by thematic break", () => {
    it("`---`, `***`, `___` (with spaces and indent up to 3) split into sections; empty ones stay", () => {
        expect(splitMarkdownSections("a\n\n---\n\nb\n\n***\n\nc\n\n_ _ _\n\nd")).toEqual(["a", "b", "c", "d"]);
        expect(splitMarkdownSections("---\n\n   - - - -  \n\ntext only\n\n---")).toEqual(["", "", "text only", ""]);
    });

    it("not a separator: two dashes, mixed characters, indent 4, trailing character", () => {
        expect(splitMarkdownSections("a\n\n--\n\n-*-\n\n    ---\n\n---x")).toEqual([
            "a\n\n--\n\n-*-\n\n    ---\n\n---x",
        ]);
    });

    it("`---` inside a fenced block is content; the closing fence is of the same kind and no shorter", () => {
        expect(splitMarkdownSections("```yaml\n---\nkey: 1\n```\n\n---\n\ndocs")).toEqual(["---\nkey: 1", "docs"]);
        // Inside a ````-block neither ``` nor ~~~~ closes it: one split, after the block.
        // (stripMarkdown strips the ```` themselves imprecisely, a known limitation; here we only check the split.)
        const sections = splitMarkdownSections("````\n```\n---\n~~~~\n````\n---\nx");
        expect(sections).toHaveLength(2);
        expect(sections[1]).toBe("x");
    });

    it("`---` under a paragraph line is a setext heading: the line drops out; `***` under a paragraph is a separator", () => {
        expect(splitMarkdownSections("Heading\n---\ntext")).toEqual(["Heading\ntext"]);
        expect(splitMarkdownSections("paragraph\n***\ntext")).toEqual(["paragraph", "text"]);
        // Below a separator and below a whitespace-only line there's no paragraph, so `---` is a separator again.
        expect(splitMarkdownSections("paragraph\n***\n---\ntext")).toEqual(["paragraph", "", "text"]);
        expect(splitMarkdownSections("paragraph\n   \n---\ntext")).toEqual(["paragraph", "text"]);
        expect(splitMarkdownSections("Heading\n  ---\ntext")).toEqual(["Heading\ntext"]);
    });

    it("sections are stripped separately", () => {
        expect(splitMarkdownSections("**a**\n\n---\n\n[b](https://x)")).toEqual(["a", "b"]);
    });
});

describe("stripMarkdownLinked — links kept as nodes", () => {
    it("a link is a node with its stripped label; the text around it is stripped as usual", () => {
        expect(
            stripMarkdownLinked("**see** [the *docs*](https://x.dev/a) and [run](command:a.b?%5B1%5D) `[no](link)`"),
        ).toEqual([
            "see ",
            { label: "the docs", href: "https://x.dev/a" },
            " and ",
            { label: "run", href: "command:a.b?%5B1%5D" },
            " [no](link)",
        ]);
    });

    it("the href is its first word: a title is dropped, `<…>` unwrapped, entities and escapes decoded", () => {
        expect(
            stripMarkdownLinked('[a](https://x.dev "Title") [b](<file:///a b.ts>) [c](https://x.dev/?a=1&amp;b=\\_2)'),
        ).toEqual([
            { label: "a", href: "https://x.dev" },
            " ",
            { label: "b", href: "file:///a b.ts" },
            " ",
            { label: "c", href: "https://x.dev/?a=1&b=_2" },
        ]);
    });

    it("spaces around the target are not part of it; `<…>` counts only at its start", () => {
        expect(stripMarkdownLinked("[a]( https://x ) [b](https://y?q=<1>)")).toEqual([
            { label: "a", href: "https://x" },
            " ",
            { label: "b", href: "https://y?q=<1>" },
        ]);
    });

    it("an image, an escaped bracket and stray control characters are text", () => {
        expect(stripMarkdownLinked("![alt](https://x.dev/i.png) \\[x](y) a\u0001b\u00030\u0002")).toEqual([
            "!alt [x](y) ab0",
        ]);
    });

    it("one level of balanced parentheses in the target and brackets in the label belong to the link", () => {
        expect(stripMarkdownLinked("[Wiki](https://w/Foo_(bar)) [a [b] c](https://x) end")).toEqual([
            { label: "Wiki", href: "https://w/Foo_(bar)" },
            " ",
            { label: "a [b] c", href: "https://x" },
            " end",
        ]);
        expect(stripMarkdown("[Wiki](https://w/Foo_(bar)) [a [b] c](https://x)")).toBe("Wiki a [b] c");
        expect(stripMarkdownLinked("[a [bc] d](https://x)")).toEqual([{ label: "a [bc] d", href: "https://x" }]);
    });

    it("plain text is one node, an empty value none", () => {
        expect(stripMarkdownLinked("just text")).toEqual(["just text"]);
        expect(stripMarkdownLinked("  ")).toEqual([]);
    });
});

describe("splitMarkdownSectionsLinked", () => {
    it("sections as in splitMarkdownSections, each with its links", () => {
        expect(splitMarkdownSectionsLinked("[a](https://a)\n\n---\n\ntext [b](https://b)", undefined)).toEqual([
            [{ label: "a", href: "https://a" }],
            ["text ", { label: "b", href: "https://b" }],
        ]);
    });

    it.each([
        [undefined, ["run", " ", "web"]],
        [false, ["run", " ", "web"]],
        [true, [{ label: "run", href: "command:a.b?%5B1%5D" }, " ", "web"]],
        [{ enabledCommands: ["a.b"] }, [{ label: "run", href: "command:a.b?%5B1%5D" }, " ", "web"]],
        [{ enabledCommands: ["a"] }, ["run", " ", "web"]],
        [true, ["run", " ", "web"], "[run](/command:a.b) [web](commands:x)"],
        [{ enabledCommands: ["a.b"] }, [{ label: "run", href: "COMMAND:a.b" }], "[run](COMMAND:a.b)"],
    ])(
        "trust %j: which command links stay links; a link of another scheme never does",
        (trust, nodes, value?: string) => {
            expect(splitMarkdownSectionsLinked(value ?? "[run](command:a.b?%5B1%5D) [web](ftp://x)", trust)).toEqual([
                nodes,
            ]);
        },
    );

    it("http(s), mailto and file links stay links whatever the trust; a link without a scheme is text", () => {
        expect(
            splitMarkdownSectionsLinked(
                "[a](HTTP://x) [b](https://x) [c](mailto:x@y) [d](file:///x) [e](x.md) [f](/http://x)",
                false,
            ),
        ).toEqual([
            [
                { label: "a", href: "HTTP://x" },
                " ",
                { label: "b", href: "https://x" },
                " ",
                { label: "c", href: "mailto:x@y" },
                " ",
                { label: "d", href: "file:///x" },
                " ",
                "e",
                " ",
                "f",
            ],
        ]);
    });
});

describe("containsMarkdownLink — upstream's naive check", () => {
    it.each([
        ["[a](b)", true],
        ["x](", true],
        ["<a href='x'>x</a>", true],
        ["[a] (b)", false],
        ["<a>", false],
        ["plain", false],
    ])("%j → %s", (value, expected) => {
        expect(containsMarkdownLink(value)).toBe(expected);
    });
});
