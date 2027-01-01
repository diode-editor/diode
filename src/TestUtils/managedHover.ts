import { BodyElement } from "@tuidom/elements/body/bodyElement";
import { MockTerminalBackend } from "@tuidom/testing/mockTerminalBackend";
import { vi } from "vitest";

import type { IConfigurationService } from "../vs/platform/configuration/common/iConfigurationService.ts";
import { ContextKeyService } from "../vs/platform/contextkey/common/contextKeyService.ts";
import { KeybindingRegistry } from "../vs/platform/keybinding/common/keybindingRegistry.ts";
import { NERD_FONT_ICONS } from "../vs/platform/theme/common/productIconService.ts";
import { ManagedHoverService } from "../vs/workbench/services/hover/browser/managedHoverService.ts";
import type { OpenerService } from "../vs/workbench/services/opener/browser/openerService.ts";

import type { TestApp } from "./TestApp.ts";
import { createTestConfigurationService } from "./testConfigurationService.ts";
import { testLayoutService } from "./testLayoutService.ts";

/**
 * Mounted on `root`'s overlay layer, with `backend`'s resizes; `configuration` holds `workbench.hover.delay`,
 * `opener` gets the clicked links.
 */
export function createManagedHover(
    root: BodyElement = new BodyElement(),
    backend: MockTerminalBackend = new MockTerminalBackend(),
    configuration: IConfigurationService = createTestConfigurationService(),
    keybindings: KeybindingRegistry = new KeybindingRegistry(),
    // Stryker disable next-line ObjectLiteral: equivalent — no test of the bar alone clicks a tooltip link
    opener: Pick<OpenerService, "open"> = { open: vi.fn() },
): ManagedHoverService {
    return new ManagedHoverService(
        testLayoutService(root),
        configuration,
        NERD_FONT_ICONS,
        keybindings,
        new ContextKeyService(),
        backend,
        opener,
    );
}

/** The first line of the popup in the frame, `null` when it is closed. */
export function popupLine(app: TestApp, hover: ManagedHoverService): string | null {
    app.render();
    if (!hover.isOpen()) return null;
    const { x, y } = hover.view.globalPosition;
    return app.backend.screenToString().split("\n")[y + 1].slice(x).split("│")[1].trim();
}
