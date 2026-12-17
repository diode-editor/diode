import { onUnexpectedError } from "../../../../base/common/errors.ts";
import { Disposable, toDisposable } from "../../../../base/common/lifecycle.ts";
import { token } from "../../../../platform/instantiation/common/diContainer.ts";
import {
    type IProductIconService,
    ProductIconServiceDIToken,
} from "../../../../platform/theme/common/productIconService.ts";
import {
    type QuickInputService,
    QuickInputServiceDIToken,
} from "../../../browser/parts/quickinput/quickInputService.ts";
import {
    type AuthenticationRequestsService,
    AuthenticationRequestsServiceDIToken,
} from "../../../services/authentication/common/authenticationRequestsService.ts";
import {
    type IStatusBarEntryHandle,
    type StatusBarService,
    StatusBarServiceDIToken,
} from "../../../services/statusbar/common/statusBarService.ts";

export const AccountsStatusBarContributionDIToken = token<AccountsStatusBarContribution>(
    "AccountsStatusBarContribution",
);

/** The id under which the status bar menu hides the entry. */
export const ACCOUNTS_STATUS_ID = "status.accounts";

/** Far right, where nothing else of ours sits: upstream's Accounts is the bottom of the activity bar. */
const ACCOUNTS_PRIORITY = -100;

/**
 * Upstream's Accounts badge (`NumberBadge(n, "Sign in requested")`) and its menu's request groups. Deviation: there is
 * no activity bar, so the count is a status bar entry while there are requests, and a click opens the requests in a
 * quick pick (as the language status does instead of a hover). The account commands live in the palette.
 */
export class AccountsStatusBarContribution extends Disposable {
    public static dependencies = [
        StatusBarServiceDIToken,
        AuthenticationRequestsServiceDIToken,
        QuickInputServiceDIToken,
        ProductIconServiceDIToken,
    ] as const;

    private handle: IStatusBarEntryHandle | null = null;

    public constructor(
        private readonly statusBar: StatusBarService,
        private readonly requests: AuthenticationRequestsService,
        private readonly quickInput: QuickInputService,
        private readonly icons: IProductIconService,
    ) {
        super();
        this.register(
            requests.onDidChange(() => {
                this.update();
            }),
        );
        this.register(
            icons.onDidChange(() => {
                this.update();
            }),
        );
        this.register(
            toDisposable(() => {
                this.handle?.dispose();
            }),
        );
        this.update();
    }

    private update(): void {
        const count = this.requests.requests.length;
        if (count === 0) {
            this.handle?.dispose();
            this.handle = null;
            return;
        }
        const text = this.icons.renderCodicons(`$(account) ${String(count)}`);
        if (this.handle !== null) {
            this.handle.update({ text });
            return;
        }
        this.handle = this.statusBar.addEntry({
            id: ACCOUNTS_STATUS_ID,
            name: "Accounts",
            text,
            tooltip: "Sign in requested",
            alignment: "right",
            priority: ACCOUNTS_PRIORITY,
            onClick: () => {
                this.showRequests().catch(onUnexpectedError);
            },
        });
    }

    private async showRequests(): Promise<void> {
        const requests = this.requests.requests;
        const items = requests.map((request) => ({ label: request.label }));
        const picked = await this.quickInput.quickPick({ title: "Accounts", items });
        if (picked === undefined) return;
        await requests[items.indexOf(picked)].run();
    }
}
