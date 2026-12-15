import type { ICancellationToken } from "../../../base/common/cancellation.ts";
import type { QuickInputService } from "../../browser/parts/quickinput/quickInputService.ts";
import type { IExternalOpener } from "../../services/externalOpener/common/iExternalOpener.ts";
import type { NotificationService } from "../../services/notification/browser/notificationService.ts";

import type { IAuthenticationPick, IAuthenticationPrompt, IAuthenticationUi } from "./mainThreadAuthentication.ts";

/**
 * Upstream's `dialogService.prompt` is a modal message here (as `showInformationMessage({ modal: true })`), the last
 * button is the Escape one. The asking subprocess dying closes the prompt or the pick.
 */
export class AuthenticationUiAdapter implements IAuthenticationUi {
    public constructor(
        private readonly notifications: NotificationService,
        private readonly quickInput: QuickInputService,
        private readonly opener: IExternalOpener,
    ) {}

    public async prompt(prompt: IAuthenticationPrompt, token: ICancellationToken): Promise<number | undefined> {
        const handle = this.notifications.show({
            severity: prompt.severity,
            message: prompt.message,
            ...(prompt.detail !== undefined ? { detail: prompt.detail } : {}),
            modal: true,
            items: prompt.buttons,
            closeAffordance: prompt.buttons.length - 1,
        });
        const subscription = token.onCancellationRequested(() => {
            this.notifications.dismiss(handle.id);
        });
        try {
            return await handle.answered;
        } finally {
            subscription.dispose();
        }
    }

    public async pick(pick: IAuthenticationPick, token: ICancellationToken): Promise<number | undefined> {
        const items = pick.items.map((label) => ({ label }));
        const picked = this.quickInput.quickPick({ title: pick.title, placeholder: pick.placeholder, items });
        const subscription = token.onCancellationRequested(() => {
            this.quickInput.cancel();
        });
        try {
            const item = await picked;
            return item === undefined ? undefined : items.indexOf(item);
        } finally {
            subscription.dispose();
        }
    }

    public openExternal(url: string): void {
        void this.opener.open(url);
    }
}
