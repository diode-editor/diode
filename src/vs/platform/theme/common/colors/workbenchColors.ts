import type { ColorContribution } from "../colorRegistry.ts";

export const workbenchColors = {
    "activityBar.background": {
        defaults: null,
        description: "Activity Bar background color.",
    },
    "activityBar.foreground": {
        defaults: null,
        description: "Activity Bar foreground color (for example used for the icons).",
    },
    "sideBar.background": {
        defaults: { dark: "#252526", light: "#F8F8F8" },
        description: "Side Bar background color.",
    },
    "sideBar.foreground": {
        defaults: { dark: "#CCCCCC", light: "#3B3B3B" },
        description: "Side Bar foreground color.",
    },
    // In vscode both title tokens derive from SIDE_BAR_FOREGROUND; the registry has no derived
    // colors, so the default is duplicated as hex. Keep it in lockstep with "sideBar.foreground".
    "sideBarTitle.foreground": {
        defaults: { dark: "#CCCCCC", light: "#3B3B3B" },
        description: "Side Bar title foreground color.",
    },
    "sideBarSectionHeader.foreground": {
        defaults: { dark: "#CCCCCC", light: "#3B3B3B" },
        description: "Side Bar section header foreground color.",
    },
    "toolbar.hoverBackground": {
        defaults: { dark: "#5A5D5E50", light: "#B8B8B850" },
        description: "Toolbar background when hovering over actions using the mouse.",
    },
    "editorGroup.border": {
        defaults: { dark: "#444444", light: "#E7E7E7" },
        description:
            "Color to separate multiple editor groups from each other. Editor groups are the containers of editors.",
    },
    "editorGroupHeader.tabsBackground": {
        defaults: { dark: "#252526", light: "#F8F8F8" },
        description: "Background color of the Tabs container.",
    },
    "tab.activeBackground": {
        defaults: { dark: "#1E1E1E", light: "#FFFFFF" },
        description: "Active Tab background color in an active group.",
    },
    "tab.activeForeground": {
        defaults: { dark: "#FFFFFF", light: "#3B3B3B" },
        description: "Active Tab foreground color in an active group.",
    },
    "tab.inactiveBackground": {
        defaults: { dark: "#2D2D2D", light: "#F8F8F8" },
        description: "Inactive Tab background color.",
    },
    "tab.inactiveForeground": {
        defaults: { dark: "#FFFFFF80", light: "#868686" },
        description: "Inactive Tab foreground color in an active group.",
    },
    // Deviation: upstream defaults to #252526 / #F3F3F3. Our tabs are boxes on the editor frame's top
    // line, drawn in this color; a theme without its own tab.border gets the part frames' color, so
    // the tabs and the frame below them are one line.
    "tab.border": {
        defaults: { dark: "panel.border", light: "panel.border" },
        description:
            "Border to separate tabs from each other. Tabs are the containers for editors in the editor area. Multiple tabs can be opened in one editor group. There can be multiple editor groups.",
    },
    "panel.background": {
        defaults: { dark: "#181818", light: "#F8F8F8" },
        description: "Panel background color.",
    },
    "panel.border": {
        defaults: { dark: "#2B2B2B", light: "#E5E5E5" },
        description: "Panel border color to separate the panel from the editor.",
    },
    "panelTitle.activeBorder": {
        defaults: { dark: "#E7E7E7", light: "#3B3B3B" },
        description: "Border color for the active panel title.",
    },
    "panelTitle.activeForeground": {
        defaults: { dark: "#E7E7E7", light: "#3B3B3B" },
        description: "Title color for the active panel.",
    },
    "panelTitle.inactiveForeground": {
        defaults: { dark: "#8E8E8E", light: "#8C8C8C" },
        description: "Title color for the inactive panel.",
    },
    "statusBar.background": {
        defaults: { dark: "#007ACC", light: "#F8F8F8" },
        description: "Standard Status Bar background color.",
    },
    "statusBar.foreground": {
        defaults: { dark: "#FFFFFF", light: "#3B3B3B" },
        description: "Status Bar foreground color.",
    },
    "statusBarItem.hoverBackground": {
        // The upstream default is white at alpha 0.12; here it is baked over the matching
        // statusBar.background. Themes ship a value with alpha (Dark Modern: "#F1F1F133"), and the
        // engine blends it over the bar background when painting.
        defaults: { dark: "#1E92D2", light: "#E4E4E4" },
        description: "Status Bar item background color when hovering.",
    },
    "statusBarItem.hoverForeground": {
        // Matches the statusBar.foreground defaults: a theme without hoverForeground must not
        // change the text color under the mouse.
        defaults: { dark: "#FFFFFF", light: "#3B3B3B" },
        description: "Status Bar item foreground color when hovering.",
    },
    // As upstream: darken(errorForeground, .4) of its dark/light defaults, baked as hex (the registry has no expressions).
    "statusBarItem.errorBackground": {
        defaults: { dark: "#C72E0F", light: "#611708" },
        description:
            "Status bar error items background color. Error items stand out from other status bar entries to indicate error conditions. The status bar is shown in the bottom of the window.",
    },
    "statusBarItem.errorForeground": {
        defaults: { dark: "#FFFFFF", light: "#FFFFFF" },
        description:
            "Status bar error items foreground color. Error items stand out from other status bar entries to indicate error conditions. The status bar is shown in the bottom of the window.",
    },
    "statusBarItem.errorHoverBackground": {
        defaults: { dark: "statusBarItem.hoverBackground", light: "statusBarItem.hoverBackground" },
        description:
            "Status bar error items background color when hovering. Error items stand out from other status bar entries to indicate error conditions. The status bar is shown in the bottom of the window.",
    },
    "statusBarItem.errorHoverForeground": {
        defaults: { dark: "statusBarItem.hoverForeground", light: "statusBarItem.hoverForeground" },
        description:
            "Status bar error items foreground color when hovering. Error items stand out from other status bar entries to indicate error conditions. The status bar is shown in the bottom of the window.",
    },
    // As upstream: darken(editorWarning.foreground, .4) of its dark/light defaults, baked as hex (the registry has no expressions).
    "statusBarItem.warningBackground": {
        defaults: { dark: "#7A6400", light: "#725102" },
        description:
            "Status bar warning items background color. Warning items stand out from other status bar entries to indicate warning conditions. The status bar is shown in the bottom of the window.",
    },
    "statusBarItem.warningForeground": {
        defaults: { dark: "#FFFFFF", light: "#FFFFFF" },
        description:
            "Status bar warning items foreground color. Warning items stand out from other status bar entries to indicate warning conditions. The status bar is shown in the bottom of the window.",
    },
    "statusBarItem.warningHoverBackground": {
        defaults: { dark: "statusBarItem.hoverBackground", light: "statusBarItem.hoverBackground" },
        description:
            "Status bar warning items background color when hovering. Warning items stand out from other status bar entries to indicate warning conditions. The status bar is shown in the bottom of the window.",
    },
    "statusBarItem.warningHoverForeground": {
        defaults: { dark: "statusBarItem.hoverForeground", light: "statusBarItem.hoverForeground" },
        description:
            "Status bar warning items foreground color when hovering. Warning items stand out from other status bar entries to indicate warning conditions. The status bar is shown in the bottom of the window.",
    },
    // VS Code defaults (custom title bar). Our main menu is painted with these colors via the
    // `menuBar.* ← titleBar.active*` bridge in themeStyleVars.ts: VS Code themes have no key of
    // their own for the menu bar.
    "titleBar.activeBackground": {
        defaults: { dark: "#3C3C3C", light: "#DDDDDD" },
        description: "Title Bar background when the window is active.",
    },
    "titleBar.activeForeground": {
        defaults: { dark: "#CCCCCC", light: "#333333" },
        description: "Title Bar foreground when the window is active.",
    },
    // No default, as upstream: a terminal falls back to the background of where it stands, the panel's
    // in the panel and the editor's in an editor tab (resolveTerminalColors). A theme without terminal
    // colors (Catppuccin) gets no black rectangle, an editor-area terminal no panel-colored one.
    "terminal.background": {
        defaults: null,
        description: "The background of the Integrated Terminal's viewport.",
    },
    "terminal.foreground": {
        defaults: { dark: "#CCCCCC", light: "#333333" },
        description: "The default foreground color of the Integrated Terminal.",
    },
    "terminal.selectionBackground": {
        defaults: { dark: "editor.selectionBackground", light: "editor.selectionBackground" },
        description: "The selection background color of the terminal.",
    },
    // Upstream `transparent(terminal.selectionBackground, 0.5)`: no color expressions here, so it is baked from
    // the `editor.selectionBackground` default; the terminal composites the alpha over the cell's background.
    "terminal.inactiveSelectionBackground": {
        defaults: { dark: "#264F7880", light: "#ADD6FF80" },
        description: "The selection background color of the terminal when it does not have focus.",
    },
    // Upstream defaults to `#000000` in hcDark and `#ffffff` in hcLight only; the registry has no hc slots.
    "terminal.selectionForeground": {
        defaults: null,
        description:
            "The selection foreground color of the terminal. When this is null the selection foreground will be retained and have the minimum contrast ratio feature applied.",
    },
    // Notification toasts (the stack above the status bar). In vscode these three tokens derive
    // from editorWidget.{background,foreground} and notificationCenterHeader.background; the
    // registry has no derived colors, so the defaults are duplicated as hex. Keep them in lockstep
    // with the sources.
    "notifications.background": {
        defaults: { dark: "editorWidget.background", light: "editorWidget.background" },
        description: "Notification toast background color.",
    },
    "notifications.foreground": {
        defaults: { dark: "editorWidget.foreground", light: "editorWidget.foreground" },
        description: "Notification toast foreground color.",
    },
    "notifications.border": {
        defaults: { dark: "#303031", light: "#E7E7E7" },
        description: "Notification toast border color, separating it from other notifications.",
    },
    "notificationLink.foreground": {
        defaults: { dark: "textLink.foreground", light: "textLink.foreground" },
        description: "Notification links foreground color. Notifications slide in from the bottom right of the window.",
    },
    // Severity accent, also the toast title color. The defaults duplicate
    // editorInfo/editorWarning/editorError.foreground for the same reason.
    "notificationsInfoIcon.foreground": {
        defaults: { dark: "#3794FF", light: "#1A85FF" },
        description: "The color used for the notification info icon.",
    },
    "notificationsWarningIcon.foreground": {
        defaults: { dark: "#CCA700", light: "#BF8803" },
        description: "The color used for the notification warning icon.",
    },
    "notificationsErrorIcon.foreground": {
        defaults: { dark: "#F14C4C", light: "#E51400" },
        description: "The color used for the notification error icon.",
    },
    // Upstream `miscColors.ts`: `Color.black.lighten(0.2)` baked as hex.
    "activityErrorBadge.foreground": {
        defaults: { dark: "#333333", light: "#FFFFFF" },
        description: "Foreground color of the error activity badge",
    },
    "activityErrorBadge.background": {
        defaults: { dark: "#F14C4C", light: "#E51400" },
        description: "Background color of the error activity badge",
    },
} as const satisfies ColorContribution;
