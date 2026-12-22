import { ButtonElement } from "@tuidom/elements/button/buttonElement";
import { HFlexElement, hflexFill, hflexFit, hflexFixed } from "@tuidom/elements/layout/hFlexElement";
import { TextLabelElement } from "@tuidom/elements/text/textLabelElement";

import { DIALOG_STYLES, DialogComponent } from "./dialogComponent.ts";

// "Don't Save"=14, "Cancel"=10, "Save"=8, two spacers=4 → total=36
const BUTTONS_TOTAL_WIDTH = 14 + 2 + 10 + 2 + 8;
const MAX_INNER_WIDTH = 70;
const INDENT = "   ";
const MAX_FILENAME_DISPLAY = MAX_INNER_WIDTH - INDENT.length - 1; // the "?" suffix

/** Lines are not wrapped: about 50 columns fit a split terminal pane. */
export interface IConfirmSaveQuestion {
    readonly message: readonly string[];
    readonly detail: readonly string[];
}

export function saveFileQuestion(filename: string): IConfirmSaveQuestion {
    const display =
        filename.length > MAX_FILENAME_DISPLAY ? "..." + filename.slice(-(MAX_FILENAME_DISPLAY - 3)) : filename;
    return {
        message: ["Do you want to save the changes you made to", `${display}?`],
        detail: ["Your changes will be lost if you don't save", "them."],
    };
}

/** Save, Don't Save, Cancel; a new instance for each question. */
export class ConfirmSaveDialog extends DialogComponent {
    public onSave?: () => void;
    public onDontSave?: () => void;
    public onCancel?: () => void;

    private readonly dontSaveButton: ButtonElement;
    private readonly cancelButton: ButtonElement;
    private readonly saveButton: ButtonElement;

    public constructor(question: IConfirmSaveQuestion) {
        super("confirmSaveDialog");

        this.dontSaveButton = new ButtonElement("Don't Save");
        this.cancelButton = new ButtonElement("Cancel");
        this.saveButton = new ButtonElement("Save");

        this.dontSaveButton.onActivate = () => this.onDontSave?.();
        this.cancelButton.onActivate = () => this.onCancel?.();
        this.saveButton.onActivate = () => this.onSave?.();

        const stack = this.buildFrame("Visual Studio Code");
        const addLine = (text: string): TextLabelElement => {
            const label = new TextLabelElement(text);
            stack.addChild(label, { width: "stretch", height: 1 });
            return label;
        };

        const message = question.message.map((line, index) => (index === 0 ? "! " : INDENT) + line);
        const detail = question.detail.map((line) => INDENT + line);
        for (const [index, line] of message.entries()) {
            const label = addLine(line);
            if (index === 0) label.setCharStyle(0, { fg: DIALOG_STYLES.warningFg });
        }
        addLine("");
        for (const line of detail) addLine(line).style = { fg: DIALOG_STYLES.descriptionFg };
        addLine("");

        const innerWidth = Math.max(...[...message, ...detail].map((line) => line.length));
        const buttonsLeftPad = Math.floor((innerWidth - BUTTONS_TOTAL_WIDTH) / 2);
        const row = new HFlexElement();
        row.addChild(new TextLabelElement(""), { width: hflexFixed(buttonsLeftPad), height: 1 });
        row.addChild(this.dontSaveButton, { width: hflexFit(), height: 1 });
        row.addChild(new TextLabelElement(""), { width: hflexFixed(2), height: 1 });
        row.addChild(this.cancelButton, { width: hflexFit(), height: 1 });
        row.addChild(new TextLabelElement(""), { width: hflexFixed(2), height: 1 });
        row.addChild(this.saveButton, { width: hflexFit(), height: 1 });
        row.addChild(new TextLabelElement(""), { width: hflexFill(), height: 1 });
        stack.addChild(row, { width: "stretch", height: 1 });
    }

    public focusDefault(): void {
        this.saveButton.focus();
    }

    protected override rowButtons(): readonly ButtonElement[] {
        return [this.dontSaveButton, this.cancelButton, this.saveButton];
    }

    protected override onDismiss(): void {
        this.onCancel?.();
    }
}
