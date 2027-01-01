import { Point, Size } from "@tuidom/core/common/geometryPromitives";
import { describe, expect, it, vi } from "vitest";

import { simulateClick, simulateMouse } from "../../../../../TestUtils/simulateClick.ts";
import { liveThemeVars, TestApp } from "../../../../../TestUtils/TestApp.ts";

import { QuickPickElement } from "./quickPickElement.ts";

function mount(configure: (picker: QuickPickElement) => void, width = 30) {
    const picker = new QuickPickElement();
    picker.preferredWidth = width;
    picker.placeholder = "";
    configure(picker);
    picker.items = [{ label: "alpha" }, { label: "beta" }];
    const app = TestApp.createWithContent(picker, new Size(width, picker.getMinIntrinsicHeight(width)));
    const field = (): string => {
        app.render();
        return app.backend.screenToString().split("\n")[1];
    };
    return { picker, app, field };
}

describe("QuickPickElement — the OK button", () => {
    it("is there for a multi-select or for a label, and not otherwise", () => {
        const { picker, field } = mount(() => undefined, 40);
        expect(field()).toBe("│                                      │");
        picker.canPickMany = true;
        expect(field()).toBe("│                               [ OK ] │");
        picker.okLabel = "Import";
        expect(field()).toBe("│                           [ Import ] │");
        picker.canPickMany = false;
        expect(field()).toBe("│                           [ Import ] │");
        picker.resetFlavorState();
        expect(field()).toBe("│                                      │");
    });

    it("stands right of the inline buttons, a column apart from a long query", () => {
        const { field } = mount((picker) => {
            picker.okLabel = "Go";
            picker.setButtons([{ id: 0, label: "R", location: "inline" }]);
            picker.setQuery("0123456789abcdefghijklmnop");
        });
        expect(field()).toMatch(/[a-p] {2}R {2}\[ Go \] │$/);
    });

    it("leaves ten columns to the query or is not drawn", () => {
        // 2 borders, 2 pads, 10 for the query, 1 for the gap and 8 for "[ Open ]".
        const open = (picker: QuickPickElement): void => {
            picker.okLabel = "Open";
        };
        expect(mount(open, 23).field()).toBe("│            [ Open ] │");
        const narrow = mount(open, 22);
        narrow.picker.setQuery("0123456789abcdefg");
        expect(narrow.field()).toBe("│ 0123456789abcdefg  │");
    });

    it("gives way to the other buttons", () => {
        const { field } = mount((picker) => {
            picker.okLabel = "Open";
            picker.setButtons([
                { id: 0, label: "In", location: "input" },
                { id: 1, label: "Out", location: "inline" },
            ]);
        }, 31);
        expect(field()).toBe("│                    In  Out  │");
    });

    it("measures a wide label in columns", () => {
        const { field } = mount((picker) => {
            picker.okLabel = "选择";
        });
        expect(field()).toContain("[ 选择 ] │");
    });

    it("a left click accepts as Enter does; another button and the gap do not", () => {
        const onAccept = vi.fn();
        const { picker, app } = mount((element) => {
            element.okLabel = "Open";
            element.onAccept = onAccept;
        });
        app.render();
        simulateClick(app, 22, 1, "right");
        simulateClick(app, 19, 1);
        expect(onAccept).not.toHaveBeenCalled();

        picker.setActiveIndex(1);
        simulateClick(app, 20, 1);
        expect(onAccept).toHaveBeenCalledExactlyOnceWith({ label: "beta" }, 1);
        // The field keeps the focus: typing goes on after a click that the owner has turned down.
        expect(picker.inputElement.isFocused).toBe(true);

        picker.validationMessage = "No such path";
        simulateClick(app, 27, 1);
        expect(onAccept).toHaveBeenCalledOnce();
    });

    it("has the colors of a button: under the mouse and disabled too", () => {
        const { picker, app } = mount((element) => {
            element.okLabel = "Open";
        });
        const at = new Point(22, 1);
        const colors = (): number[] => {
            app.render();
            return [app.backend.getFgAt(at), app.backend.getBgAt(at)];
        };
        const theme = liveThemeVars();
        expect(colors()).toEqual([theme["button.foreground"], theme["button.background"]]);
        simulateMouse(app, "move", at.x, at.y);
        expect(colors()).toEqual([theme["button.foreground"], theme["button.hoverBackground"]]);
        picker.enabled = false;
        expect(colors()).toEqual([theme.disabledForeground, theme["button.secondaryBackground"]]);
    });
});
