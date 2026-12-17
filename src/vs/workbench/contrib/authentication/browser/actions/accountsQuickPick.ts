import type { QuickInputService } from "../../../../browser/parts/quickinput/quickInputService.ts";
import type { QuickPickSessionItem } from "../../../../browser/parts/quickinput/quickPickSession.ts";

/** The Back button of the title (upstream `quickInputService.backButton`). */
export const BACK = "back";

export interface IAccountsPickOptions<T extends QuickPickSessionItem> {
    readonly title?: string;
    readonly placeholder: string;
    readonly validationMessage?: string;
    readonly items: readonly T[];
    readonly matchOnDescription?: boolean;
    readonly back?: boolean;
    readonly canSelectMany?: boolean;
    readonly selectedItems?: readonly T[];
}

/**
 * Upstream's `createQuickPick` flows of the account actions as one promise: the accepted items (the checked ones
 * with `canSelectMany`), {@link BACK}, or `undefined` for Escape.
 */
export function showAccountsPick<T extends QuickPickSessionItem>(
    quickInput: QuickInputService,
    options: IAccountsPickOptions<T>,
): Promise<readonly T[] | typeof BACK | undefined> {
    return new Promise((resolve) => {
        let result: readonly T[] | typeof BACK | undefined;
        const close = (value: readonly T[] | typeof BACK): void => {
            result = value;
            // Deferred, as the promise flavors close: the rest of this Enter must not reach what regains focus.
            queueMicrotask(() => {
                session.hide();
            });
        };
        const session = quickInput.createQuickPick<T>({
            onDidChangeValue: () => undefined,
            onDidChangeActive: () => undefined,
            onDidChangeSelection: () => undefined,
            onDidAccept: () => {
                close(session.getState().selectedItems);
            },
            onDidTriggerBack: () => {
                close(BACK);
            },
            onDidHide: () => {
                session.dispose();
                resolve(result);
            },
        });
        session.update({
            title: options.title,
            placeholder: options.placeholder,
            validationMessage: options.validationMessage,
            items: options.items,
            matchOnDescription: options.matchOnDescription === true,
            back: options.back === true,
            canSelectMany: options.canSelectMany === true,
            selectedItems: options.selectedItems ?? [],
        });
        session.show();
    });
}
