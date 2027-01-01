import type { IConfigurationNode } from "../../../platform/configuration/common/configurationRegistry.ts";
import { DEFAULT_COLOR_THEME, DEFAULT_LIGHT_COLOR_THEME } from "../../services/themes/common/themes/builtinThemes.ts";

export const workbenchConfiguration = {
    id: "workbench",
    title: "Workbench",
    properties: {
        // The schema generator adds the enum of built-in themes from ThemeRegistry to the completion catalog
        // (here and in both preferred keys).
        "workbench.colorTheme": {
            scope: "window",
            type: "string",
            default: DEFAULT_COLOR_THEME,
            description:
                "Specifies the color theme used in the workbench when `#window.autoDetectColorScheme#` is not enabled.",
        },
        // The "system color mode" is the host terminal's scheme here: diode can only learn it from the terminal.
        // Upstream defaults are Dark 2026 / Light 2026; ours pair with the `workbench.colorTheme` default.
        "workbench.preferredDarkColorTheme": {
            scope: "window",
            type: "string",
            default: DEFAULT_COLOR_THEME,
            description:
                "Specifies the color theme when system color mode is dark and `#window.autoDetectColorScheme#` is enabled.",
        },
        "workbench.preferredLightColorTheme": {
            scope: "window",
            type: "string",
            default: DEFAULT_LIGHT_COLOR_THEME,
            description:
                "Specifies the color theme when system color mode is light and `#window.autoDetectColorScheme#` is enabled.",
        },
        // Upstream's `allOf: [{ $ref: workbenchColorsSchemaId }]` (completion of color ids) is not ported.
        "workbench.colorCustomizations": {
            scope: "window",
            type: "object",
            default: {},
            description: "Overrides colors from the currently selected color theme.",
        },
        // Only the Explorer opens previews: upstream's `enablePreviewFromQuickOpen` and
        // `enablePreviewFromCodeNavigation` are off by default.
        "workbench.editor.enablePreview": {
            scope: "window",
            type: "boolean",
            default: true,
            description:
                "Controls whether preview mode is used when editors open. There is a maximum of one preview " +
                "mode editor per editor group. Its contents will be replaced by the next editor opened in " +
                "preview mode. Making a change in a preview mode editor will persist it, as will the " +
                "'Keep Open' option in its tab context menu.",
        },
        // We have no window title, so `titleBar` hides the editor actions, like upstream without a custom title bar.
        "workbench.editor.editorActionsLocation": {
            scope: "window",
            type: "string",
            default: "default",
            enum: ["default", "titleBar", "hidden"],
            enumDescriptions: [
                "Show editor actions in the window title bar when `#workbench.editor.showTabs#` is set to `none`. Otherwise, editor actions are shown in the editor tab bar.",
                "Show editor actions in the window title bar. If `#window.customTitleBarVisibility#` is set to `never`, editor actions are hidden.",
                "Editor actions are not shown.",
            ],
            description: "Controls where the editor actions are shown.",
        },
        // Upstream builds the keys from the editor resolver; ours are the editor ids we have. Webview ids
        // (`mainThreadWebview-*`) and `workbench.editor.processExplorer` have no editor here.
        "workbench.editor.autoLockGroups": {
            scope: "window",
            type: "object",
            default: {
                default: false,
                terminalEditor: true,
            },
            description:
                "If an editor matching one of the listed types is opened as the first in an editor group and more " +
                "than one group is open, the group is automatically locked. Locked groups will only be used for " +
                "opening editors when explicitly chosen by a user gesture (for example drag and drop), but not by " +
                "default. Consequently, the active editor in a locked group is less likely to be replaced " +
                "accidentally with a different editor.",
        },
        "workbench.editor.decorations.badges": {
            scope: "window",
            type: "boolean",
            default: true,
            description: "Controls whether editor file decorations should use badges.",
        },
        "workbench.editor.decorations.colors": {
            scope: "window",
            type: "boolean",
            default: true,
            description: "Controls whether editor file decorations should use colors.",
        },
        "workbench.editor.closeOnFileDelete": {
            scope: "window",
            type: "boolean",
            default: false,
            description:
                "Controls whether editors showing a file that was opened during the session should close " +
                "automatically when getting deleted or renamed by some other process. Disabling this will keep " +
                "the editor open  on such an event. Note that deleting from within the application will always " +
                "close the editor and that editors with unsaved changes will never close to preserve your data.",
        },
        "workbench.quickOpen.closeOnFocusLost": {
            scope: "window",
            type: "boolean",
            default: true,
            description: "Controls whether Quick Open should close automatically once it loses focus.",
        },
        "workbench.tree.expandMode": {
            scope: "window",
            type: "string",
            enum: ["singleClick", "doubleClick"],
            default: "singleClick",
            description:
                "Controls how tree folders are expanded when clicking the folder names. Note that some trees and " +
                "lists might choose to ignore this setting if it is not applicable.",
        },
        // Explorer, extension trees and Problems: all of them are `TreeViewElement`.
        "workbench.tree.renderIndentGuides": {
            scope: "window",
            type: "string",
            enum: ["none", "onHover", "always"],
            default: "onHover",
            description: "Controls whether the tree should render indent guides.",
        },
        // Read by the Explorer, Open Editors, extension tree views and the Extensions view; other trees and
        // lists open on Enter and double click.
        "workbench.list.openMode": {
            scope: "window",
            type: "string",
            enum: ["singleClick", "doubleClick"],
            default: "singleClick",
            description:
                "Controls how to open items in trees and lists using the mouse (if supported). Note that some " +
                "trees and lists might choose to ignore this setting if it is not applicable.",
        },
        // Deviation: upstream defaults to 300. A one-cell sash in a terminal barely flickers when the
        // cursor flies past, and instant feedback was preferred. `workbench.sash.size` is not
        // supported: our sash is always one cell.
        "workbench.sash.hoverDelay": {
            scope: "window",
            type: "number",
            default: 0,
            minimum: 0,
            maximum: 2000,
            description:
                "Controls the hover feedback delay in milliseconds of the dragging area in between views/editors.",
        },
        // Deviation: upstream defaults to 1500 on macOS. The registry is plain module-level data that can't read the
        // platform (V8 snapshot), so it takes the other platforms' value, like `debug.console.fontSize`.
        "workbench.hover.delay": {
            scope: "window",
            type: "number",
            default: 500,
            minimum: 0,
            description:
                "Controls the delay in milliseconds after which the hover is shown for workbench items (ex. some " +
                "extension provided tree view items). Already visible items may require a refresh before reflecting " +
                "this setting change.",
        },
        // We can't maximize a part, so `maximized*` means "visible". Like upstream, an empty part is not shown.
        "workbench.secondarySideBar.defaultVisibility": {
            scope: "window",
            type: "string",
            enum: ["hidden", "visibleInWorkspace", "visible", "maximizedInWorkspace", "maximized"],
            default: "visibleInWorkspace",
            description:
                "Controls the default visibility of the secondary side bar in workspaces or empty windows that are " +
                "opened for the first time. Can be overridden by the agent sessions startup editor setting.",
            enumDescriptions: [
                "The secondary side bar is hidden by default.",
                "The secondary side bar is visible by default if a workspace is opened.",
                "The secondary side bar is visible by default.",
                "The secondary side bar is visible and maximized by default if a workspace is opened.",
                "The secondary side bar is visible and maximized by default.",
            ],
        },
    },
} as const satisfies IConfigurationNode;
