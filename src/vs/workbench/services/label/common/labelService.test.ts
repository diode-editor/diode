import { describe, expect, it, vi } from "vitest";

import { Uri } from "../../../../base/common/uri.ts";
import type { IExtension } from "../../../../platform/extensions/common/iExtension.ts";
import type { IResourceLabelFormatter, IResourceLabelFormatting } from "../../../../platform/label/common/label.ts";
import type { ILogger } from "../../../../platform/log/common/iLogger.ts";

import { LabelService, registerResourceLabelFormatters } from "./labelService.ts";

const HOME = "/home/me";

function service(platform: NodeJS.Platform = "linux"): LabelService {
    return new LabelService({ userHome: HOME }, platform);
}

function formatting(label: string, extra: Partial<IResourceLabelFormatting> = {}): IResourceLabelFormatting {
    return { label, separator: "/", ...extra };
}

function uri(scheme: string, authority: string, path: string, query = ""): Uri {
    return Uri.from({ scheme, authority, path, query });
}

describe("LabelService.findFormatting — upstream's choice among a scheme's formatters", () => {
    const pick = (formatters: readonly IResourceLabelFormatter[], resource: Uri) => {
        const labels = service();
        for (const formatter of formatters) labels.registerFormatter(formatter);
        return labels.findFormatting(resource)?.label;
    };

    it("matches the scheme only", () => {
        expect(pick([{ scheme: "a", formatting: formatting("A") }], uri("b", "", "/x"))).toBeUndefined();
        expect(pick([{ scheme: "a", formatting: formatting("A") }], uri("a", "host", "/x"))).toBe("A");
    });

    it("of formatters without an authority the first stands unless a later one has priority", () => {
        const first = { scheme: "a", formatting: formatting("first") };
        expect(pick([first, { scheme: "a", formatting: formatting("second") }], uri("a", "", "/x"))).toBe("first");
        expect(pick([first, { scheme: "a", priority: true, formatting: formatting("prio") }], uri("a", "", "/x"))).toBe(
            "prio",
        );
    });

    it("an authority glob matches case-insensitively and beats the fallback either way round", () => {
        const fallback = { scheme: "a", formatting: formatting("fallback") };
        const glob = { scheme: "a", authority: "Host*", formatting: formatting("glob") };
        expect(pick([fallback, glob], uri("a", "hostname", "/x"))).toBe("glob");
        expect(pick([glob, fallback], uri("a", "hostname", "/x"))).toBe("glob");
        expect(pick([fallback, glob], uri("a", "other", "/x"))).toBe("fallback");
    });

    it("a longer authority glob wins; of equal lengths a later one only with priority", () => {
        const short = { scheme: "a", authority: "*", formatting: formatting("short") };
        const long = { scheme: "a", authority: "ho*", formatting: formatting("long") };
        expect(pick([long, short], uri("a", "host", "/x"))).toBe("long");
        expect(pick([short, long], uri("a", "host", "/x"))).toBe("long");
        const same = { scheme: "a", authority: "h*", formatting: formatting("same") };
        const samePrio = { scheme: "a", authority: "*t", priority: true, formatting: formatting("prio") };
        expect(pick([same, { ...samePrio, priority: false }], uri("a", "host", "/x"))).toBe("same");
        expect(pick([same, samePrio], uri("a", "host", "/x"))).toBe("prio");
    });

    it("an empty authority is no authority", () => {
        expect(pick([{ scheme: "a", authority: "", formatting: formatting("empty") }], uri("a", "host", "/x"))).toBe(
            "empty",
        );
    });

    it("a shorter glob registered later with priority does not beat a longer one", () => {
        const long = { scheme: "a", authority: "ho*", formatting: formatting("long") };
        const shortPrio = { scheme: "a", authority: "h*", priority: true, formatting: formatting("short") };
        expect(pick([long, shortPrio], uri("a", "host", "/x"))).toBe("long");
    });

    it("disposing one formatter keeps the others", () => {
        const labels = service();
        const gone = labels.registerFormatter({ scheme: "a", formatting: formatting("gone") });
        labels.registerFormatter({ scheme: "a", formatting: formatting("kept") });
        gone.dispose();
        expect(labels.findFormatting(uri("a", "", "/x"))?.label).toBe("kept");
    });

    it("a disposed formatter is gone", () => {
        const labels = service();
        const registration = labels.registerFormatter({ scheme: "a", formatting: formatting("A") });
        registration.dispose();
        expect(labels.findFormatting(uri("a", "", "/x"))).toBeUndefined();
    });
});

describe("LabelService.formatUri — upstream's substitution", () => {
    const format = (label: string, resource: Uri, extra: Partial<IResourceLabelFormatting> = {}, os = "linux") =>
        service(os as NodeJS.Platform).formatUri(resource, formatting(label, extra));

    it("substitutes scheme, authority, authoritySuffix and path", () => {
        const resource = uri("ssh", "remote+box", "/src/a.ts");
        expect(format("${scheme}|${authority}|${authoritySuffix}|${path}", resource)).toBe(
            "ssh|remote+box|box|/src/a.ts",
        );
        expect(format("${authoritySuffix}", uri("ssh", "box", "/"))).toBe("box");
    });

    it("a query key of a JSON query; an empty string for a missing key, a falsy value or a query that is not JSON", () => {
        const json = uri("gitlens", "", "/a.ts", JSON.stringify({ ref: "1a2b3c4", n: 7, empty: "" }));
        expect(format("${query.ref}/${query.n}/${query.missing}/${query.empty}", json)).toBe("1a2b3c4/7//");
        expect(format("[${query.ref}]", uri("a", "", "/x", "ref=1"))).toBe("[]");
        expect(format("[${query.ref}]", uri("a", "", "/x", "{broken}"))).toBe("[]");
        expect(format("[${query.ref}]", uri("a", "", "/x", '{"ref":1'))).toBe("[]");
        // Valid JSON that is not between braces is not read either.
        expect(format("[${query.0}]", uri("a", "", "/x", '["x"]'))).toBe("[]");
        expect(format("[${query.ref}]", uri("a", "", "/x", '{"ref":"r"} '))).toBe("[]");
        expect(format("[${query.ref}]", uri("a", "", "/x", ' {"ref":"r"}'))).toBe("[]");
    });

    it("leaves any other token as written, as upstream's pattern does not match it", () => {
        expect(format("${unknown} ${path}", uri("a", "", "/x"))).toBe("${unknown} /x");
    });

    it("stripPathSegments drops leading segments, as far as there are any", () => {
        const resource = uri("a", "", "/scheme/authority/rest/of/path");
        expect(format("${path}", resource, { stripPathSegments: 2 })).toBe("/rest/of/path");
        expect(format("${path}", uri("a", "", "/one"), { stripPathSegments: 3 })).toBe("/one");
        expect(format("${path}", uri("a", "", "/one/two"), { stripPathSegments: 0 })).toBe("/one/two");
    });

    it("stripPathStartingSeparator drops the leading separator of the path", () => {
        expect(format("${path}", uri("a", "", "/x/y"), { stripPathStartingSeparator: true })).toBe("x/y");
        expect(format("${path}", uri("a", "", "/x/y"), { stripPathStartingSeparator: true, separator: "\\" })).toBe(
            "\\x\\y",
        );
    });

    it("an empty separator strips no starting character", () => {
        expect(format("${path}", uri("a", "", "abc"), { stripPathStartingSeparator: true, separator: "" })).toBe("abc");
    });

    it("normalizeDriveLetter turns /c:/x into C:/x", () => {
        expect(format("${path}", uri("a", "", "/c:/x"), { normalizeDriveLetter: true })).toBe("C:/x");
        expect(format("${path}", uri("a", "", "/c:/x"))).toBe("/c:/x");
        expect(format("${path}", uri("a", "", "/cx/x"), { normalizeDriveLetter: true })).toBe("/cx/x");
    });

    it("tildify replaces the home: case-sensitively on Linux, not on macOS", () => {
        expect(format("${path}", uri("a", "", "/home/me/repo/a.ts"), { tildify: true })).toBe("~/repo/a.ts");
        expect(format("${path}", uri("a", "", "/home/me/repo/a.ts"))).toBe("/home/me/repo/a.ts");
        expect(format("${path}", uri("a", "", "/home/meow/a.ts"), { tildify: true })).toBe("/home/meow/a.ts");
        expect(format("${path}", uri("a", "", "/Home/Me/a.ts"), { tildify: true })).toBe("/Home/Me/a.ts");
        expect(format("${path}", uri("a", "", "/Home/Me/a.ts"), { tildify: true }, "darwin")).toBe("~/a.ts");
        expect(format("${path}", uri("a", "", "/Home/Mex/a.ts"), { tildify: true }, "darwin")).toBe("/Home/Mex/a.ts");
    });

    it("tildify without a home, and a home given with its slash", () => {
        const resource = uri("a", "", "/home/me/a.ts");
        expect(new LabelService({ userHome: "" }).formatUri(resource, formatting("${path}", { tildify: true }))).toBe(
            "/home/me/a.ts",
        );
        expect(
            new LabelService({ userHome: "/home/me/" }, "linux").formatUri(
                resource,
                formatting("${path}", { tildify: true }),
            ),
        ).toBe("~/a.ts");
    });

    it("authorityPrefix only with an authority", () => {
        expect(format("${path}", uri("a", "box", "/x"), { authorityPrefix: "@" })).toBe("@/x");
        expect(format("${path}", uri("a", "", "/x"), { authorityPrefix: "@" })).toBe("/x");
    });

    it("the separator replaces every slash of the label", () => {
        expect(format("${path}", uri("a", "", "/x/y"), { separator: "\\" })).toBe("\\x\\y");
        expect(format("${path}", uri("a", "", "/x/y"), { separator: "" })).toBe("xy");
    });
});

describe("LabelService.getUriLabel — the whole path", () => {
    it("without a formatter: normalized, the home as ~, the scheme and the query dropped", () => {
        expect(service().getUriLabel(uri("file", "", "/home/me/w/../a.ts"))).toBe("~/a.ts");
        expect(service().getUriLabel(uri("maven", "", "/home/me/a.jar", "conflict"))).toBe("~/a.jar");
        expect(service().getUriLabel(uri("file", "", "/opt//a.ts"))).toBe("/opt/a.ts");
        expect(service().getUriLabel(uri("file", "", HOME))).toBe(HOME);
    });

    it("by the formatter of its scheme", () => {
        const labels = service();
        labels.registerFormatter({ scheme: "a", formatting: formatting("${authority}:${path}") });
        expect(labels.getUriLabel(uri("a", "host", "/home/me/x"))).toBe("host:/home/me/x");
    });
});

describe("LabelService.getUriBasenameLabel — the tab name", () => {
    it("GitLens's revision: the basename of the tildified label with the short sha", () => {
        const labels = service();
        labels.registerFormatter({
            scheme: "gitlens",
            authority: "*",
            formatting: formatting("${path} (${query.ref})", { tildify: true, normalizeDriveLetter: true }),
        });
        const resource = uri("gitlens", "repo", "/home/me/repo/src/a.ts", JSON.stringify({ ref: "1a2b3c4" }));
        expect(labels.getUriBasenameLabel(resource)).toBe("a.ts (1a2b3c4)");
    });

    it("is taken after the separator of the formatting", () => {
        const labels = service();
        labels.registerFormatter({ scheme: "w", formatting: formatting("${path}", { separator: "\\" }) });
        labels.registerFormatter({ scheme: "n", formatting: formatting("x/${path}", { separator: "" }) });
        expect(labels.getUriBasenameLabel(uri("w", "", "/dir/a.ts"))).toBe("a.ts");
        // `/` keeps a backslash as part of the name, as on posix.
        labels.registerFormatter({ scheme: "p", formatting: formatting("${path}") });
        expect(labels.getUriBasenameLabel(uri("p", "", "/dir/a\\b.ts"))).toBe("a\\b.ts");
        expect(labels.getUriBasenameLabel(uri("n", "", "/dir/a.ts"))).toBe("xdira.ts");
    });

    it("is undefined without a formatter", () => {
        expect(service().getUriBasenameLabel(uri("gitlens", "", "/a.ts"))).toBeUndefined();
    });
});

describe("registerResourceLabelFormatters — the contribution point", () => {
    function extension(resourceLabelFormatters: unknown): Pick<IExtension, "id" | "manifest"> {
        return {
            id: "pub.ext",
            manifest: {
                name: "ext",
                publisher: "pub",
                version: "1.0.0",
                engines: { vscode: "*" },
                contributes: { resourceLabelFormatters },
            },
        };
    }

    function logger(): ILogger & { error: ReturnType<typeof vi.fn>; warn: ReturnType<typeof vi.fn> } {
        return { error: vi.fn(), warn: vi.fn() } as never;
    }

    it("registers GitLens's entries; disposing takes them away", () => {
        const labels = service();
        const registration = registerResourceLabelFormatters(
            [
                extension([
                    {
                        scheme: "gitlens",
                        authority: "*",
                        formatting: { label: "${path} (${query.ref})", tildify: true, workspaceSuffix: "GitLens" },
                    },
                    { scheme: "gitlens-ai-markdown", authority: "*", formatting: { label: "${query.label}" } },
                ]),
            ],
            labels,
        );
        const revision = uri("gitlens", "repo", "/home/me/a.ts", JSON.stringify({ ref: "abc" }));
        expect(labels.getUriBasenameLabel(revision)).toBe("a.ts (abc)");
        expect(labels.findFormatting(revision)).toEqual({
            label: "${path} (${query.ref})",
            tildify: true,
            workspaceSuffix: "GitLens",
            separator: "/",
        });
        expect(
            labels.getUriBasenameLabel(uri("gitlens-ai-markdown", "x", "/p", JSON.stringify({ label: "Summary" }))),
        ).toBe("Summary");

        registration.dispose();
        expect(labels.getUriBasenameLabel(revision)).toBeUndefined();
    });

    it("keeps the authority, the priority and the separator given", () => {
        const labels = service();
        registerResourceLabelFormatters(
            [
                extension([
                    { scheme: "a", formatting: { label: "fallback" } },
                    { scheme: "a", authority: "h*", priority: true, formatting: { label: "${path}", separator: "\\" } },
                ]),
            ],
            labels,
        );
        expect(labels.getUriBasenameLabel(uri("a", "host", "/x/y"))).toBe("y");
        expect(labels.findFormatting(uri("a", "host", "/x/y"))?.separator).toBe("\\");
        expect(labels.getUriBasenameLabel(uri("a", "other", "/x/y"))).toBe("fallback");
    });

    it("a later fallback wins only with priority: true", () => {
        const pickOf = (priority: unknown) => {
            const labels = service();
            registerResourceLabelFormatters(
                [
                    extension([
                        { scheme: "a", formatting: { label: "first" } },
                        { scheme: "a", priority, formatting: { label: "later" } },
                    ]),
                ],
                labels,
            );
            return labels.findFormatting(uri("a", "", "/x"))?.label;
        };
        expect(pickOf(true)).toBe("later");
        expect(pickOf("yes")).toBe("first");
        expect(pickOf(undefined)).toBe("first");
    });

    it("without a logger the invalid entries are still skipped", () => {
        const labels = service();
        expect(() =>
            registerResourceLabelFormatters(
                [
                    extension({ scheme: "a" }),
                    extension([{ scheme: "a" }, { scheme: "file", formatting: { label: "F" } }]),
                ],
                labels,
            ),
        ).not.toThrow();
        expect(labels.findFormatting(uri("a", "", "/x"))).toBeUndefined();
    });

    it("skips an entry without a string scheme or formatting.label, with an error", () => {
        const labels = service();
        const log = logger();
        registerResourceLabelFormatters(
            [
                extension([
                    null,
                    "text",
                    { formatting: { label: "x" } },
                    { scheme: "a" },
                    { scheme: "a", formatting: { label: 1 } },
                    { scheme: 1, formatting: { label: "x" } },
                    { scheme: "a", authority: 5, priority: "yes", formatting: { label: "ok", separator: 3 } },
                ]),
            ],
            labels,
            log,
        );
        expect(log.error).toHaveBeenCalledTimes(6);
        expect(log.error).toHaveBeenCalledWith(
            "pub.ext: resourceLabelFormatters: properties `scheme` and `formatting.label` are mandatory and must be strings",
        );
        expect(labels.findFormatting(uri("a", "any", "/x"))).toEqual({ label: "ok", separator: "/" });
    });

    it("a contribution that is not an array is an error; an extension without one is skipped", () => {
        const labels = service();
        const log = logger();
        registerResourceLabelFormatters(
            [
                extension({ scheme: "a" }),
                {
                    id: "pub.none",
                    manifest: { name: "none", publisher: "pub", version: "1", engines: { vscode: "*" } },
                },
            ],
            labels,
            log,
        );
        expect(log.error).toHaveBeenCalledExactlyOnceWith("pub.ext: resourceLabelFormatters must be an array");
    });

    it("a file and an untitled buffer are never formatted, with a warning", () => {
        const labels = service();
        const log = logger();
        registerResourceLabelFormatters(
            [
                extension([
                    { scheme: "file", formatting: { label: "F" } },
                    { scheme: "untitled", formatting: { label: "U" } },
                ]),
            ],
            labels,
            log,
        );
        expect(labels.findFormatting(uri("file", "", "/a"))).toBeUndefined();
        expect(labels.findFormatting(uri("untitled", "", "Untitled-1"))).toBeUndefined();
        expect(log.warn).toHaveBeenCalledWith("pub.ext: resourceLabelFormatters: the `file` scheme is not formatted");
        expect(log.warn).toHaveBeenCalledTimes(2);
    });
});
