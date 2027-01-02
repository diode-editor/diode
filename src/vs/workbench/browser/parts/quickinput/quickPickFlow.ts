import type { QuickInputService } from "./quickInputService.ts";
import type { QuickPickSessionItem, QuickPickSessionState } from "./quickPickSession.ts";

/** The Back button of the title (upstream `quickInputService.backButton`). */
export const BACK = "back";

export type QuickPickFlowOptions<T extends QuickPickSessionItem> = Partial<QuickPickSessionState<T>> & {
    readonly items: readonly T[];
};

/**
 * An upstream `createQuickPick` flow as one promise: the accepted items (the checked ones with `canSelectMany`),
 * {@link BACK} for the Back button, or `undefined` for Escape or another picker taking over. A row's button closes the
 * picker too: `undefined`, once `onItemButton` is done.
 */
export function showQuickPickFlow<T extends QuickPickSessionItem>(
    quickInput: Pick<QuickInputService, "createQuickPick">,
    options: QuickPickFlowOptions<T>,
    onItemButton?: (item: T) => Promise<void>,
): Promise<readonly T[] | typeof BACK | undefined> {
    return new Promise((resolve) => {
        let result: readonly T[] | typeof BACK | undefined;
        let pressed: T | undefined;
        const close = (value: readonly T[] | typeof BACK | undefined): void => {
            result = value;
            // Deferred close: the rest of this Enter must not reach what regains focus.
            queueMicrotask(() => {
                picker.dispose();
            });
        };
        const picker = quickInput.createQuickPick<T>({
            onDidChangeValue: () => undefined,
            onDidChangeActive: () => undefined,
            onDidChangeSelection: () => undefined,
            onDidAccept: () => {
                close(picker.getState().selectedItems);
            },
            onDidTriggerBack: () => {
                close(BACK);
            },
            onDidTriggerItemButton: ({ item }) => {
                pressed = item;
                close(undefined);
            },
            onDidHide: () => {
                resolve(pressed === undefined ? result : onItemButton?.(pressed).then(() => undefined));
            },
        });
        picker.update(options);
        picker.show();
    });
}

/** The row the picker accepted; `undefined` — Escape, a row's button or another picker took over. */
export async function pickOne<T extends QuickPickSessionItem>(
    quickInput: Pick<QuickInputService, "createQuickPick">,
    options: QuickPickFlowOptions<T>,
    onItemButton?: (item: T) => Promise<void>,
): Promise<T | undefined> {
    const picked = await showQuickPickFlow(quickInput, options, onItemButton);
    return picked === BACK ? undefined : picked?.[0];
}
