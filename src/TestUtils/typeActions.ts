import { registerAction } from "../vs/platform/actions/common/commandAction.ts";
import { ContextKeyServiceDIToken } from "../vs/platform/contextkey/common/contextKeyService.ts";
import { Container } from "../vs/platform/instantiation/common/diContainer.ts";
import { KeybindingRegistry } from "../vs/platform/keybinding/common/keybindingRegistry.ts";
import { defaultTypeAction, typeAction } from "../vs/workbench/browser/actions/editorEditActions.ts";
import { EditorServiceDIToken } from "../vs/workbench/services/editor/common/editorService.ts";

import type { IExtensionHarness } from "./ExtensionTestHarness.ts";

/** The built-in `type` and `default:type` in the harness registry, acting on its group; `isFocused` is `editorTextFocus`. */
export function registerTypeActions(harness: IExtensionHarness, isFocused: () => boolean = () => true): void {
    const accessor = new Container();
    accessor.bind(EditorServiceDIToken, () => harness.group);
    accessor.bind(ContextKeyServiceDIToken, () => ({ evaluate: isFocused }) as never);
    const keybindings = new KeybindingRegistry();
    registerAction(harness.commandRegistry, keybindings, accessor, typeAction);
    registerAction(harness.commandRegistry, keybindings, accessor, defaultTypeAction);
}
