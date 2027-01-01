import { Size } from "@tuidom/core/common/geometryPromitives";
import { vi } from "vitest";

import { Event } from "../vs/base/common/event.ts";
import type { ILogger } from "../vs/platform/log/common/iLogger.ts";
import { computeThemeVars } from "../vs/platform/theme/browser/themeStyleVars.ts";
import { NERD_FONT_ICONS } from "../vs/platform/theme/common/productIconService.ts";
import { WorkbenchTheme } from "../vs/platform/theme/common/workbenchTheme.ts";
import {
    ExtensionTreeView,
    type IExtensionTreeViewHost,
    type IExtensionTreeViewOptions,
} from "../vs/workbench/api/browser/extensionTreeView.ts";
import type { IExtensionTreeDataSource } from "../vs/workbench/api/common/iExtensionTreeViewsSink.ts";
import type { IWireTreeItem, IWireTreeItemCheckboxUpdate } from "../vs/workbench/api/common/treeViewWireTypes.ts";
import { darkPlusTheme } from "../vs/workbench/services/themes/common/themes/darkPlus.ts";

import { TestApp } from "./TestApp.ts";
import { flushMicrotasks } from "./timing.ts";

export function item(handle: string, label: string, extra: Partial<IWireTreeItem> = {}): IWireTreeItem {
    return { handle, label, collapsibleState: 0, ...extra };
}

export interface IFakeSource extends IExtensionTreeDataSource {
    /** `""` — the root. */
    children: Record<string, readonly IWireTreeItem[]>;
    readonly requests: (string | undefined)[];
    readonly executed: string[];
    readonly visibility: boolean[];
    readonly expansions: [string, boolean][];
    readonly selections: [readonly string[], string | undefined][];
    readonly checkboxes: (readonly IWireTreeItemCheckboxUpdate[])[];
    fail: Error | null;
    commandError: Error | null;
    /** A provider with `resolveTreeItem`: assign it. */
    resolve?: IExtensionTreeDataSource["resolve"];
}

export function fakeSource(children: Record<string, readonly IWireTreeItem[]>): IFakeSource {
    const source: IFakeSource = {
        children,
        requests: [],
        executed: [],
        visibility: [],
        expansions: [],
        selections: [],
        checkboxes: [],
        fail: null,
        commandError: null,
        getChildren: (parentHandle) => {
            source.requests.push(parentHandle);
            if (source.fail !== null) return Promise.reject(source.fail);
            return Promise.resolve(source.children[parentHandle ?? ""] ?? []);
        },
        executeCommand: (handle) => {
            source.executed.push(handle);
            return source.commandError === null ? Promise.resolve() : Promise.reject(source.commandError);
        },
        setVisible: (visible) => {
            source.visibility.push(visible);
        },
        setExpanded: (handle, expanded) => {
            source.expansions.push([handle, expanded]);
        },
        setSelection: (handles, focused) => {
            source.selections.push([handles, focused]);
        },
        setCheckboxState: (items) => {
            source.checkboxes.push(items);
        },
    };
    return source;
}

export interface IFixture {
    readonly tree: ExtensionTreeView;
    readonly app: TestApp;
    readonly errors: string[];
    readonly logged: string[];
    lines(): string[];
    settle(): Promise<void>;
}

export function mount(
    source: IExtensionTreeDataSource,
    options: Partial<IExtensionTreeViewOptions> & { width?: number; host?: Partial<IExtensionTreeViewHost> } = {},
): IFixture {
    const errors: string[] = [];
    const logged: string[] = [];
    const logger = { error: (message: string) => logged.push(message) } as unknown as ILogger;
    const tree = new ExtensionTreeView(
        "test.view",
        source,
        {
            canSelectMany: options.canSelectMany ?? false,
            manageCheckboxStateManually: options.manageCheckboxStateManually ?? false,
        },
        {
            openOnSingleClick: vi.fn().mockReturnValue(true),
            expandOnRowClick: () => true,
            renderIndentGuides: () => "none",
            onDidChangeRenderIndentGuides: Event.None,
            notifyError: (message) => errors.push(message),
            hasColor: (token) => typeof vars[token] === "number",
            relativeDirectory: (uri) => `dir-of(${uri})`,
            icons: NERD_FONT_ICONS,
            resourceTitle: (uri, _isFolder, title) => title ?? `path-of(${uri})`,
            itemMenu: () => [],
            onDidChangeItemMenu: Event.None,
            showContextMenu: vi.fn(),
            executeCommand: vi.fn(),
            decoration: () => undefined,
            onDidChangeDecorations: Event.None,
            logger,
            ...options.host,
        },
    );
    const app = TestApp.createWithContent(tree.view, new Size(options.width ?? 40, 8));
    return {
        tree,
        app,
        errors,
        logged,
        lines: () => {
            app.render();
            return app.backend
                .screenToString()
                .split("\n")
                .map((line) => line.trimEnd())
                .filter((line) => line !== "");
        },
        settle: async () => {
            await flushMicrotasks(10);
        },
    };
}

export const vars = computeThemeVars(WorkbenchTheme.fromThemeFile(darkPlusTheme));
