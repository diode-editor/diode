import type { TypeDelegate } from "../../../../editor/browser/editorElement.ts";
import type { CommandRegistry } from "../../../../platform/commands/common/commandRegistry.ts";

/** Upstream `Handler.Type`. */
export const TYPE_COMMAND_ID = "type";

/**
 * Upstream `CodeEditorWidget` `commandDelegate.type`: a typed key runs the `type` command, so an extension that
 * overrides it (vim) gets every key instead of the text. Without an override the editor types the key itself:
 * synchronously, with the same latency, as the built-in command would on the focused editor anyway.
 */
export function typeThroughCommand(commands: CommandRegistry): TypeDelegate {
    return (text) => {
        if (!commands.isOverridden(TYPE_COMMAND_ID)) return false;
        commands.execute(TYPE_COMMAND_ID, { text });
        return true;
    };
}
