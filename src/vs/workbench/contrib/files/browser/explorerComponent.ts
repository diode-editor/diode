import type { TUIElement } from "@tuidom/core/dom/tuiElement";
import { ScrollBarDecorator } from "@tuidom/elements/scrollbar/scrollContainerElement";
import { TreeViewElement } from "@tuidom/elements/tree/treeViewElement";

import { Uri } from "../../../../base/common/uri.ts";
import { MenuId } from "../../../../platform/actions/common/menuId.ts";
import type { IFileClipboard } from "../../../../platform/clipboard/common/iFileClipboard.ts";
import { FileClipboardDIToken } from "../../../../platform/clipboard/common/iFileClipboard.ts";
import type { CommandRegistry } from "../../../../platform/commands/common/commandRegistry.ts";
import { CommandRegistryDIToken } from "../../../../platform/commands/common/commandRegistry.ts";
import type { IConfigurationService } from "../../../../platform/configuration/common/iConfigurationService.ts";
import { IConfigurationServiceDIToken } from "../../../../platform/configuration/common/iConfigurationServiceDIToken.ts";
import type { IContextKeyContributor } from "../../../../platform/contextkey/common/contextKeyContributor.ts";
import type { ContextKeyService } from "../../../../platform/contextkey/common/contextKeyService.ts";
import type { ContextMenuService } from "../../../../platform/contextview/browser/contextMenuService.ts";
import { ContextMenuServiceDIToken } from "../../../../platform/contextview/browser/contextMenuService.ts";
import { token } from "../../../../platform/instantiation/common/diContainer.ts";
import { type ILabelService, LabelServiceDIToken } from "../../../../platform/label/common/label.ts";
import type {
    IWorkspace,
    IWorkspaceContextService,
    WorkbenchState,
} from "../../../../platform/workspace/common/iWorkspaceContextService.ts";
import { IWorkspaceContextServiceDIToken } from "../../../../platform/workspace/common/iWorkspaceContextServiceDIToken.ts";
import { workspaceLabel } from "../../../../platform/workspace/common/workspaceLabel.ts";
import { Component } from "../../../browser/component.ts";
import type { ViewsService } from "../../../browser/parts/views/viewsService.ts";
import { ViewsServiceDIToken } from "../../../browser/parts/views/viewsService.ts";
import type { IViewWelcomeBlock } from "../../../browser/parts/views/viewWelcomeElement.ts";
import { onDidChangeTreeIndentGuides, treeIndentGuides } from "../../../browser/treeIndentGuides.ts";
import { type ITreeRowHoverService, TreeRowHover } from "../../../browser/treeRowHover.ts";
import {
    DecorationsServiceDIToken,
    type IDecorationsService,
} from "../../../services/decorations/common/decorations.ts";
import { resourceTitle } from "../../../services/decorations/common/resourceTitle.ts";
import type { IOpenUriOptions } from "../../../services/editor/common/editorService.ts";
import { ManagedHoverServiceDIToken } from "../../../services/hover/browser/managedHoverService.ts";
import {} from "../../../services/themes/common/themeTokens.ts";

import type { ExplorerService } from "./explorerService.ts";
import { ExplorerServiceDIToken } from "./explorerService.ts";
import type { FileTreeNode } from "./fileTreeDataProvider.ts";

export const ExplorerComponentDIToken = token<ExplorerComponent>("ExplorerComponent");

export const EXPLORER_VIEWLET_ID = "explorer";

export const EXPLORER_VIEW_ID = "workbench.explorer.fileView";

/** No folder is open (the editor was started on a file or without arguments). Upstream's text. */
const EXPLORER_WELCOME: readonly IViewWelcomeBlock[] = [
    { kind: "text", text: "You have not yet opened a folder." },
    { kind: "text", text: "" },
    { kind: "button", label: "Open Folder", command: "workbench.action.files.openFolder" },
];

/** A `.code-workspace` without folders. Upstream's text. */
const EXPLORER_WORKSPACE_WELCOME: readonly IViewWelcomeBlock[] = [
    { kind: "text", text: "You have not yet added a folder to the workspace." },
    { kind: "text", text: "" },
    { kind: "button", label: "Add Folder", command: "workbench.action.addRootFolder" },
];

/**
 * Upstream `ExplorerView.title`: the workspace label; an empty window gets upstream's `EmptyView` name.
 * Upper-cased like every section title here (upstream does it in CSS).
 */
export function explorerViewTitle(workspace: IWorkspace): string {
    const label = workspaceLabel(workspace);
    return (label === "" ? "No Folder Opened" : label).toUpperCase();
}

function explorerWelcome(state: WorkbenchState): readonly IViewWelcomeBlock[] {
    return state === "workspace" ? EXPLORER_WORKSPACE_WELCOME : EXPLORER_WELCOME;
}

interface ExplorerViewParts {
    readonly tree: TreeViewElement<FileTreeNode>;
    readonly scrollBars: ScrollBarDecorator;
    readonly rowHover: TreeRowHover<FileTreeNode>;
}

/**
 * Hands ViewsService only the section body ({@link ViewsService.setViewBody}), so a root change
 * doesn't recreate the viewlet or break the reference the sidebar holds.
 */
export class ExplorerComponent extends Component implements IContextKeyContributor {
    public static dependencies = [
        ExplorerServiceDIToken,
        CommandRegistryDIToken,
        FileClipboardDIToken,
        ContextMenuServiceDIToken,
        ViewsServiceDIToken,
        IConfigurationServiceDIToken,
        IWorkspaceContextServiceDIToken,
        ManagedHoverServiceDIToken,
        LabelServiceDIToken,
        DecorationsServiceDIToken,
    ] as const;

    private parts: ExplorerViewParts | null = null;

    public constructor(
        private readonly explorerService: ExplorerService,
        private readonly commands: CommandRegistry,
        private readonly fileClipboard: IFileClipboard,
        private readonly contextMenuService: ContextMenuService,
        private readonly viewsService: ViewsService,
        private readonly configurationService: IConfigurationService,
        workspaceContext: IWorkspaceContextService,
        private readonly hover: ITreeRowHoverService,
        private readonly labels: Pick<ILabelService, "getUriLabel">,
        private readonly decorations: IDecorationsService,
    ) {
        super();
        // Until a folder is open, the section draws a welcome, like VS Code's `viewsWelcome`; there is
        // no Clone Repository button since there is no clone command.
        viewsService.registerContainer({
            id: EXPLORER_VIEWLET_ID,
            title: "EXPLORER",
            // Stryker disable next-line StringLiteral: ViewsService only distinguishes "panel"; any other value (a mutated one included) goes to the sidebar, so replacing the string has no observable effect
            location: "sidebar",
            order: 0,
            isDefault: true,
        });
        viewsService.registerView({
            canMoveView: true,
            id: EXPLORER_VIEW_ID,
            containerId: EXPLORER_VIEWLET_ID,
            title: explorerViewTitle(workspaceContext.getWorkspace()),
            order: 10,
            body: null,
            placeholder: explorerWelcome(workspaceContext.getWorkbenchState()),
            focus: () => {
                this.explorerService.focus();
            },
        });
        this.register(
            workspaceContext.onDidChangeWorkspaceFolders(() => {
                viewsService.setViewTitle(EXPLORER_VIEW_ID, explorerViewTitle(workspaceContext.getWorkspace()), null);
                viewsService.setViewPlaceholder(
                    EXPLORER_VIEW_ID,
                    explorerWelcome(workspaceContext.getWorkbenchState()),
                );
            }),
        );
        this.register(
            onDidChangeTreeIndentGuides(configurationService, () => {
                this.parts?.tree.markDirty();
            }),
        );
        this.register(
            explorerService.onDidChangeRoot(() => {
                this.rebuild();
            }),
        );
        this.register(
            decorations.onDidChangeDecorations(() => {
                this.parts?.rowHover.update();
            }),
        );
        // The section collapsed or another container took the side bar: the row is no longer under the mouse.
        const hideHover = (): void => {
            this.parts?.rowHover.hide();
        };
        this.register(viewsService.onDidShowView(hideHover));
        this.register(viewsService.onDidChangeViewExpanded(hideHover));
        if (explorerService.provider) {
            this.rebuild();
        }
    }

    /** There is no tree until the first setRootPath. */
    public get view(): TUIElement {
        return this.parts?.scrollBars as TUIElement;
    }

    public updateContextKeys(contextKeys: ContextKeyService, active: TUIElement | null): void {
        contextKeys.set("filesExplorerFocus", this.containsFocus(active));
        const selected = this.parts?.tree.getSelectedNode() ?? null;
        contextKeys.set(
            "explorerResourceIsRoot",
            selected !== null && this.explorerService.isRoot(this.explorerService.nodePath(selected)),
        );
        // Upstream's keys for the compact row under the cursor (`explorerView.onFocusChanged`
        // + `updateCompressedNavigationContextKeys`): they gate Left/Right/Home/End.
        const compressed = this.explorerService.getCompressedFocus();
        contextKeys.set("explorerViewletCompressedFocus", compressed !== null);
        contextKeys.set("explorerViewletCompressedFirstFocus", compressed?.first ?? false);
        contextKeys.set("explorerViewletCompressedLastFocus", compressed?.last ?? false);
    }

    private containsFocus(active: TUIElement | null): boolean {
        if (this.parts === null) return false;
        for (let element = active; element !== null; element = element.getParent()) {
            if (element === this.parts.scrollBars) return true;
        }
        return false;
    }

    private rebuild(): void {
        const provider = this.explorerService.provider;
        /* v8 ignore start -- defensive: onDidChangeRoot only fires from setRootPath, where the provider is (re)created */
        if (!provider) return;
        /* v8 ignore stop */
        this.parts?.rowHover.hide();
        // A closed folder, or a `.code-workspace` without folders.
        if (provider.roots.length === 0) {
            this.parts = null;
            this.explorerService.attachView(null);
            this.viewsService.setViewBody(EXPLORER_VIEW_ID, null);
            return;
        }
        // The 1-column indent is inside the tree, not outer padding: the cursor highlight fills the
        // row from the panel edge. `workbench.tree.expandMode` (upstream's `expandOnlyOnTwistieClick`)
        // and `workbench.list.openMode` (upstream's `openOnSingleClick`) are read on every gesture —
        // a settings.json edit takes effect at once.
        const tree = new TreeViewElement<FileTreeNode>(provider, {
            leftPadding: 1,
            expandOnlyOnTwistieClick: () =>
                this.configurationService.get("workbench.tree.expandMode") === "doubleClick",
            openOnSingleClick: () => this.configurationService.get("workbench.list.openMode") !== "doubleClick",
            renderIndentGuides: treeIndentGuides(this.configurationService),
        });
        const scrollBars = new ScrollBarDecorator(tree);
        scrollBars.id = "explorerView";
        scrollBars.style = { fg: "sideBar.foreground", bg: "sideBar.background" };
        // A compact row's path is its last folder's, as upstream.
        const rowHover = new TreeRowHover(tree, this.hover, ({ path, isDirectory }) =>
            resourceTitle(Uri.file(path), isDirectory, this.labels, this.decorations),
        );
        this.parts = { tree, scrollBars, rowHover };

        tree.onExpandedChanged = (node, expanded) => {
            if (expanded) {
                provider.watchNode(node);
            } else {
                provider.unwatchNode(node);
            }
        };
        tree.onActivate = (node, { pinned, preserveFocus }) => {
            if (!node.isDirectory) {
                // Upstream `explorerView.onDidOpen`: a click previews and keeps focus in the tree, a double
                // click and Enter pin. Only the tree asks for preview: Quick Open and code navigation don't.
                const options: IOpenUriOptions = { preview: !pinned, focus: !preserveFocus };
                this.commands.execute("workbench.openFile", node.path, options);
            }
        };
        tree.onContextMenu = (node, screenX, screenY) => {
            // Compact row: the menu is for the current segment's folder (the tree has already
            // made the right-clicked segment current).
            this.showContextMenu(tree, this.explorerService.nodePath(node), screenX, screenY);
        };

        this.explorerService.attachView(tree);
        this.viewsService.setViewBody(EXPLORER_VIEW_ID, scrollBars);
    }

    private showContextMenu(
        tree: TreeViewElement<FileTreeNode>,
        filePath: string,
        screenX: number,
        screenY: number,
    ): void {
        this.contextMenuService.showContextMenu({
            getOwner: () => tree,
            getAnchor: () => ({ screenX, screenY }),
            menuId: MenuId.ExplorerContext,
            menuContext: {
                path: filePath,
                targets: this.explorerService.getContextTargets(filePath),
                canPaste: this.fileClipboard.read() !== null,
                isRoot: this.explorerService.isRoot(filePath),
            },
        });
    }
}
