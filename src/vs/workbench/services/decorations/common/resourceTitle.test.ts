import { describe, expect, it, vi } from "vitest";

import { TEST_LABELS } from "../../../../../TestUtils/rowHover.ts";
import { Uri } from "../../../../base/common/uri.ts";

import { resourceTitle } from "./resourceTitle.ts";

const FILE = Uri.file("/home/me/w/a.ts");

function title(tooltip: string | undefined, own?: string, resource = FILE): string {
    return resourceTitle(
        resource,
        false,
        TEST_LABELS,
        { getDecoration: () => (tooltip === undefined ? undefined : { tooltip }) },
        own,
    );
}

describe("resourceTitle — the tooltip of a resource's row", () => {
    it("[api:FileDecoration.tooltip] the path, then the decoration's tooltip", () => {
        expect(title("Modified")).toBe("~/w/a.ts • Modified");
        expect(title("")).toBe("~/w/a.ts");
        expect(title(undefined)).toBe("~/w/a.ts");
    });

    it("[api:TreeItem.tooltip] the row's own title replaces the path, an empty one does not", () => {
        expect(title("Modified", "own")).toBe("own • Modified");
        expect(title(undefined, "own")).toBe("own");
        expect(title(undefined, "")).toBe("~/w/a.ts");
    });

    it("a data: URI is not shown", () => {
        const data = Uri.parse("data:image/png;base64,AAAA");
        expect(title(undefined, undefined, data)).toBe("");
        expect(title(undefined, "own", data)).toBe("own");
    });

    it("asks for the descendants' decorations of a folder only", () => {
        const getDecoration = vi.fn().mockReturnValue(undefined);
        resourceTitle(FILE, true, TEST_LABELS, { getDecoration });
        expect(getDecoration).toHaveBeenLastCalledWith(FILE, true);
        resourceTitle(FILE, false, TEST_LABELS, { getDecoration });
        expect(getDecoration).toHaveBeenLastCalledWith(FILE, false);
    });
});
