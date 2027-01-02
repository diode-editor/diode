import { ContextMenuController } from "@tuidom/elements/contextview/contextMenuController";
import type { MenuEntry } from "@tuidom/elements/menu/popupMenuElement";

import { Emitter } from "../../../base/common/event.ts";
import type { MenuService } from "../../actions/common/menuService.ts";
import { MenuServiceDIToken } from "../../actions/common/menuService.ts";
import { token } from "../../instantiation/common/diContainer.ts";
import type { IContextMenuDelegate, IContextMenuMenuDelegate } from "../common/contextMenuDelegate.ts";

export const ContextMenuServiceDIToken = token<ContextMenuService>("ContextMenuService");

function isMenuDelegate(
    delegate: IContextMenuDelegate | IContextMenuMenuDelegate,
): delegate is IContextMenuMenuDelegate {
    return "menuId" in delegate;
}

export class ContextMenuService {
    public static dependencies = [MenuServiceDIToken] as const;

    private readonly controller = new ContextMenuController();
    private readonly onDidShowContextMenuEmitter = new Emitter<void>();
    public readonly onDidShowContextMenu = this.onDidShowContextMenuEmitter.event;

    public constructor(private readonly menuService: MenuService) {}

    public showContextMenu(delegate: IContextMenuDelegate | IContextMenuMenuDelegate): void {
        const entries = this.collectEntries(delegate);
        if (entries.length === 0) return;

        this.controller.show({
            owner: delegate.getOwner(),
            anchor: delegate.getAnchor(),
            entries,
            onHide: () => delegate.onHide?.(),
        });
        this.onDidShowContextMenuEmitter.fire();
    }

    public hideContextMenu(): void {
        this.controller.hide();
    }

    public isContextMenuVisible(): boolean {
        return this.controller.isOpen();
    }

    /** Separators as in upstream `ContextMenuMenuDelegate.transform`. */
    private collectEntries(delegate: IContextMenuDelegate | IContextMenuMenuDelegate): MenuEntry[] {
        const own = delegate.getEntries?.() ?? [];
        let registry: MenuEntry[] = [];
        if (isMenuDelegate(delegate)) {
            registry = this.menuService.getEntries(delegate.menuId, delegate.menuContext);
        }
        if (own.length > 0 && registry.length > 0) {
            return [...own, { type: "separator" }, ...registry];
        }
        return own.length > 0 ? own : registry;
    }
}
