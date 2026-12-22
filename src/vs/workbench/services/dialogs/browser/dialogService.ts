import { Point } from "@tuidom/core/common/geometryPromitives";
import type { OverlaySessionHandle } from "@tuidom/core/dom/overlayLayer";
import type { BodyElement } from "@tuidom/elements/body/bodyElement";

import { Disposable } from "../../../../base/common/lifecycle.ts";
import { token } from "../../../../platform/instantiation/common/diContainer.ts";
import { AboutDialog } from "../../../browser/parts/dialogs/aboutDialog.ts";
import { ConfirmDialog, type ConfirmDialogOptions } from "../../../browser/parts/dialogs/confirmDialog.ts";
import {
    ConfirmSaveDialog,
    type IConfirmSaveQuestion,
    saveFileQuestion,
} from "../../../browser/parts/dialogs/confirmSaveDialog.ts";
import type { DialogComponent } from "../../../browser/parts/dialogs/dialogComponent.ts";

export const DialogServiceDIToken = token<DialogService>("DialogService");

export type ConfirmSaveChoice = "save" | "dontSave" | "cancel";

/**
 * Counterpart of vscode `IDialogService`. A host with an overlay layer attaches via {@link attachHost}
 * after building its view.
 */
export class DialogService extends Disposable {
    public static dependencies = [] as const;
    private host: BodyElement | null = null;

    private confirmSaveDialog: ConfirmSaveDialog | null = null;
    private confirmSaveSession: OverlaySessionHandle | null = null;

    private confirmDialog: ConfirmDialog | null = null;
    private confirmSession: OverlaySessionHandle | null = null;

    private aboutDialog: AboutDialog | null = null;
    private aboutSession: OverlaySessionHandle | null = null;

    public constructor() {
        super();
        this.register({
            dispose: () => {
                this.confirmSaveDialog?.dispose();
                this.confirmDialog?.dispose();
                this.aboutDialog?.dispose();
            },
        });
    }

    public attachHost(host: BodyElement): void {
        this.host = host;
    }

    /** Save, Don't Save or Cancel for unsaved changes of a file. */
    public confirmSave(filename: string): Promise<ConfirmSaveChoice> {
        return this.askToSave(saveFileQuestion(filename));
    }

    public askToSave(question: IConfirmSaveQuestion): Promise<ConfirmSaveChoice> {
        this.confirmSaveSession?.close();
        const dialog = new ConfirmSaveDialog(question);
        const session = this.openQuestion(dialog, () => {
            this.confirmSaveDialog = null;
            this.confirmSaveSession = null;
        });
        this.confirmSaveDialog = dialog;
        this.confirmSaveSession = session;
        return new Promise((resolve) => {
            const answer = (choice: ConfirmSaveChoice) => (): void => {
                session.close();
                resolve(choice);
            };
            dialog.onSave = answer("save");
            dialog.onDontSave = answer("dontSave");
            dialog.onCancel = answer("cancel");
        });
    }

    public getOpenConfirmSaveDialog(): ConfirmSaveDialog | null {
        return this.confirmSaveDialog;
    }

    public showConfirmDialog(
        options: ConfirmDialogOptions,
        callbacks: { onConfirm: () => void; onCancel?: () => void },
    ): void {
        this.hideConfirmDialog();
        const dialog = new ConfirmDialog(options);
        dialog.onConfirm = () => {
            this.hideConfirmDialog();
            callbacks.onConfirm();
        };
        dialog.onCancel = () => {
            this.hideConfirmDialog();
            callbacks.onCancel?.();
        };
        const session = this.openQuestion(dialog, () => {
            this.confirmDialog = null;
            this.confirmSession = null;
        });
        this.confirmDialog = dialog;
        this.confirmSession = session;
    }

    /** `false`: cancelled, including Escape. */
    public confirm(options: ConfirmDialogOptions): Promise<boolean> {
        return new Promise((resolve) => {
            this.showConfirmDialog(options, {
                onConfirm: () => {
                    resolve(true);
                },
                onCancel: () => {
                    resolve(false);
                },
            });
        });
    }

    public getOpenConfirmDialog(): ConfirmDialog | null {
        return (this.confirmSession?.isOpen() ?? false) ? this.confirmDialog : null;
    }

    public hideConfirmDialog(): void {
        this.confirmSession?.close();
        this.confirmSession = null;
        this.confirmDialog = null;
    }

    /** Single instance; showing it again reopens it. */
    public showAboutDialog(): void {
        const host = this.requireHost();
        if (!this.aboutDialog) {
            this.aboutDialog = new AboutDialog();
            this.aboutDialog.onClose = () => {
                this.aboutSession?.close();
            };
            this.aboutSession = host.overlayLayer.createSession(this.aboutDialog.view, new Point(0, 0), {
                visible: false,
                restoreFocus: true,
                closeOnEscape: true,
                pointerPolicy: "modal",
            });
        }

        this.openCentered(this.aboutSession, this.aboutDialog);
        this.aboutDialog.focusDefault();
    }

    public getOpenAboutDialog(): AboutDialog | null {
        return (this.aboutSession?.isOpen() ?? false) ? this.aboutDialog : null;
    }

    /**
     * A new component per question. Every close path (an answer, Escape, a replacement by a new question) goes through
     * the session, so the component is disposed there.
     */
    private openQuestion(dialog: ConfirmDialog | ConfirmSaveDialog, onClosed: () => void): OverlaySessionHandle {
        const session = this.requireHost().overlayLayer.createSession(dialog.view, new Point(0, 0), {
            visible: false,
            restoreFocus: true,
            closeOnEscape: true,
            pointerPolicy: "modal",
            disposeOnClose: true,
            onClose: () => {
                onClosed();
                dialog.dispose();
            },
        });
        this.openCentered(session, dialog);
        dialog.focusDefault();
        return session;
    }

    private openCentered(session: OverlaySessionHandle | null, dialog: DialogComponent): void {
        const host = this.requireHost();
        const screenW = host.layoutSize.width;
        const screenH = host.layoutSize.height;
        const dialogW = dialog.view.getMaxIntrinsicWidth(0);
        const dialogH = dialog.view.getMaxIntrinsicHeight(dialogW);
        const px = Math.max(0, Math.floor((screenW - dialogW) / 2));
        const py = Math.max(0, Math.floor((screenH - dialogH) / 2));
        session?.setPosition(new Point(px, py));
        session?.open();
    }

    private requireHost(): BodyElement {
        if (this.host === null) {
            throw new Error("DialogService: host is not attached (attachHost must be called before showing dialogs)");
        }
        return this.host;
    }
}
