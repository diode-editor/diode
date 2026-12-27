import type { MenuItemEntry } from "@tuidom/elements/menu/popupMenuElement";
import { describe, expect, it } from "vitest";

import { codicon } from "../../../../base/common/codicons.ts";
import { NERD_FONT_ICONS, StaticProductIconService } from "../../../../platform/theme/common/productIconService.ts";

import { containerSwitcherEntries, switcherLabel } from "./containerSwitcher.ts";
import type { IViewContainerSnapshot } from "./viewsService.ts";

function container(id: string, title: string, location: IViewContainerSnapshot["location"]): IViewContainerSnapshot {
    return { id, title, location, badge: 0, views: [], rejectAddedViews: false };
}

describe("containerSwitcherEntries", () => {
    it("lists only sidebar containers in their order, marks the active one and opens the picked one", () => {
        const opened: string[] = [];
        const entries = containerSwitcherEntries(
            [
                container("explorer", "EXPLORER", "sidebar"),
                container("terminal", "TERMINAL", "panel"),
                container("scm", "SOURCE CONTROL", "sidebar"),
                container("outline", "OUTLINE", "auxiliarybar"),
            ],
            "scm",
            NERD_FONT_ICONS,
            (id) => opened.push(id),
        ) as MenuItemEntry[];

        expect(entries.map((entry) => [entry.icon, entry.label])).toEqual([
            [" ", "Explorer"],
            ["●", "Source Control"],
        ]);
        entries[0].onSelect?.();
        expect(opened).toEqual(["explorer"]);
    });

    it("a container's own label wins over the derived one", () => {
        const entries = containerSwitcherEntries(
            [{ ...container("tf", "HASHICORP TERRAFORM", "sidebar"), label: "HashiCorp Terraform" }],
            null,
            NERD_FONT_ICONS,
            () => {},
        );
        expect((entries[0] as MenuItemEntry).label).toBe("HashiCorp Terraform");
    });

    it("without an active container nothing is marked", () => {
        const entries = containerSwitcherEntries(
            [container("explorer", "EXPLORER", "sidebar")],
            null,
            NERD_FONT_ICONS,
            () => {},
        );
        expect((entries[0] as MenuItemEntry).icon).toBe(" ");
    });

    describe("icons and counts", () => {
        const cloud = codicon("cloud");
        const rows = (containers: readonly IViewContainerSnapshot[], nerdFont = true) =>
            (
                containerSwitcherEntries(
                    containers,
                    null,
                    new StaticProductIconService(nerdFont),
                    () => {},
                ) as MenuItemEntry[]
            ).map((entry) => [entry.label, entry.shortcut]);

        it("an icon goes before the name in the current glyph set; rows without one are blank there", () => {
            const containers = [
                container("explorer", "EXPLORER", "sidebar"),
                { ...container("demo", "DEMO", "sidebar"), icon: cloud, badge: 1001 },
            ];
            expect(rows(containers)).toEqual([
                ["  Explorer", undefined],
                [`${cloud.nerdFont} Demo`, "1K+"],
            ]);
            expect(rows(containers, false)[1]).toEqual([`${cloud.unicode} Demo`, "1K+"]);
        });

        it("no icon to draw in the sidebar list, no icon column", () => {
            const panel = { ...container("runs", "RUNS", "panel"), icon: cloud };
            const noUnicode = { ...container("demo", "DEMO", "sidebar"), icon: { nerdFont: "x", unicode: "" } };
            expect(rows([container("explorer", "EXPLORER", "sidebar"), panel])).toEqual([["Explorer", undefined]]);
            expect(rows([noUnicode], false)).toEqual([["Demo", undefined]]);
        });
    });
});

describe("switcherLabel", () => {
    it("an upper-case title reads in title case, word by word", () => {
        expect(switcherLabel("SOURCE CONTROL")).toBe("Source Control");
        expect(switcherLabel("HCP TERRAFORM")).toBe("Hcp Terraform");
        expect(switcherLabel("RUN-AND DEBUG")).toBe("Run-and Debug");
    });

    it("an author's own casing stays as is", () => {
        expect(switcherLabel("GitLens Inspect")).toBe("GitLens Inspect");
        expect(switcherLabel("")).toBe("");
    });
});
