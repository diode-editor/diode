import * as nodePath from "node:path";

import { Uri } from "../../../../../base/common/uri.ts";
import type { ILanguageService } from "../../../../../editor/common/languages/iLanguageService.ts";
import { LanguageServiceDIToken } from "../../../../../editor/common/languages/iLanguageService.ts";
import type { CommandAction } from "../../../../../platform/actions/common/commandAction.ts";
import { MenuId } from "../../../../../platform/actions/common/menuId.ts";
import { CommandRegistryDIToken } from "../../../../../platform/commands/common/commandRegistry.ts";
import { type IFileService, IFileServiceDIToken } from "../../../../../platform/files/common/files.ts";
import type { ServiceAccessor } from "../../../../../platform/instantiation/common/diContainer.ts";
import { IWorkspaceContextServiceDIToken } from "../../../../../platform/workspace/common/iWorkspaceContextServiceDIToken.ts";
import { WORKSPACE_CONFIG_FOLDER_NAME } from "../../../../../platform/workspace/common/workspaceConfigFolder.ts";
import { QuickInputServiceDIToken } from "../../../../browser/parts/quickinput/quickInputService.ts";
import type { QuickPickSessionItem } from "../../../../browser/parts/quickinput/quickPickSession.ts";
import { isValidBasename } from "../../../../services/dialogs/browser/fileDialogPaths.ts";
import { IUserDataProfileServiceDIToken } from "../../../../services/userDataProfile/common/userDataProfile.ts";
import { pickOne } from "../snippetPicker.ts";
import type { SnippetFile } from "../snippetsFile.ts";
import { SnippetsServiceDIToken } from "../snippetsService.ts";

interface IConfigurePick extends QuickPickSessionItem {
    readonly run: () => Promise<void>;
}

/** Upstream's comment template of a new `.code-snippets` file, verbatim. */
function globalTemplate(scope: string): string {
    return [
        "{",
        "\t// Place your " +
            scope +
            " snippets here. Each snippet is defined under a snippet name and has a scope, prefix, body and ",
        "\t// description. Add comma separated ids of the languages where the snippet is applicable in the scope field. If scope ",
        "\t// is left empty or omitted, the snippet gets applied to all languages. The prefix is what is ",
        "\t// used to trigger the snippet and the body will be expanded and inserted. Possible variables are: ",
        "\t// $1, $2 for tab stops, $0 for the final cursor position, and ${1:label}, ${2:another} for placeholders. ",
        "\t// Placeholders with the same ids are connected.",
        "\t// Example:",
        '\t// "Print to console": {',
        '\t// \t"scope": "javascript,typescript",',
        '\t// \t"prefix": "log",',
        '\t// \t"body": [',
        "\t// \t\t\"console.log('$1');\",",
        '\t// \t\t"$2"',
        "\t// \t],",
        '\t// \t"description": "Log output to console"',
        "\t// }",
        "\t//",
        "\t// You can also restrict snippets to specific files using include/exclude patterns:",
        '\t// "Test snippet": {',
        '\t// \t"scope": "javascript,typescript",',
        '\t// \t"prefix": "test",',
        '\t// \t"body": "test(\'$1\', () => {\\n\\t$0\\n});",',
        '\t// \t"include": ["**/*.test.ts", "*.spec.ts"],',
        '\t// \t"exclude": ["**/temp/*.ts"],',
        '\t// \t"description": "Insert test block"',
        "\t// }",
        "}",
    ].join("\n");
}

/** Upstream's comment template of a new `<language>.json`, verbatim. */
function languageTemplate(language: string): string {
    return [
        "{",
        "\t// Place your snippets for " +
            language +
            " here. Each snippet is defined under a snippet name and has a prefix, body and ",
        "\t// description. The prefix is what is used to trigger the snippet and the body will be expanded and inserted. Possible variables are:",
        "\t// $1, $2 for tab stops, $0 for the final cursor position, and ${1:label}, ${2:another} for placeholders. Placeholders with the ",
        "\t// same ids are connected.",
        "\t// Example:",
        '\t// "Print to console": {',
        '\t// \t"prefix": "log",',
        '\t// \t"body": [',
        "\t// \t\t\"console.log('$1');\",",
        '\t// \t\t"$2"',
        "\t// \t],",
        '\t// \t"description": "Log output to console"',
        "\t// }",
        "\t//",
        "\t// You can also restrict snippets to specific files using include/exclude patterns:",
        '\t// "Test snippet": {',
        '\t// \t"prefix": "test",',
        '\t// \t"body": "test(\'$1\', () => {\\n\\t$0\\n});",',
        '\t// \t"include": ["**/*.test.ts", "*.spec.ts"],',
        '\t// \t"exclude": ["**/temp/*.ts"],',
        '\t// \t"description": "Insert test block"',
        "\t// }",
        "}",
    ].join("\n");
}

/** The languages a loaded `.code-snippets` file names: up to four, a fifth one ends the list with `...`. */
function scopeNames(file: SnippetFile, languages: ILanguageService): string[] {
    const names = new Set<string>();
    for (const snippet of file.data) {
        for (const scope of snippet.scopes) {
            const name = languages.getLanguageDisplayName(scope);
            if (name === undefined) continue;
            if (names.size >= 4) return [...names, `${name}...`];
            names.add(name);
        }
    }
    return [...names];
}

/** Upstream `computePicks`, the existing files: `.code-snippets` first, then `<language>.json`, each by name. */
async function existingFiles(
    files: readonly SnippetFile[],
    languages: ILanguageService,
): Promise<{ existing: { label: string; description: string; location: string }[]; languagesWithFile: Set<string> }> {
    await Promise.all(files.filter((file) => file.isGlobalSnippets).map((file) => file.load()));
    const rank = (file: SnippetFile): number => (file.isGlobalSnippets ? 0 : 1);
    const label = (file: SnippetFile): string => nodePath.basename(file.location);
    const sorted = [...files].sort((a, b) => rank(a) - rank(b) || label(a).localeCompare(label(b)));
    const languagesWithFile = new Set<string>();
    const existing = sorted.map((file) => {
        // A user `<language>.json` serves the one language it is named after.
        const language = file.defaultScopes?.[0];
        let description: string;
        if (language === undefined) {
            const names = scopeNames(file, languages);
            description = names.length === 0 ? "(global)" : `(${names.join(", ")})`;
        } else {
            description = `(${languages.getLanguageDisplayName(language) ?? language})`;
            languagesWithFile.add(language);
        }
        return { label: label(file), description, location: file.location };
    });
    return { existing, languagesWithFile };
}

/** Upstream `createSnippetFile`: asks for the name, writes the template and opens the file. */
async function createSnippetFile(accessor: ServiceAccessor, scope: string, folder: string): Promise<void> {
    const files = accessor.get(IFileServiceDIToken);
    const locationOf = (input: string): string =>
        nodePath.join(folder, nodePath.extname(input) === ".code-snippets" ? input : `${input}.code-snippets`);
    await files.createFolder(Uri.file(folder));
    const input = await accessor.get(QuickInputServiceDIToken).input({
        placeholder: "Type snippet file name",
        async validateInput(value) {
            if (value === "") return "Invalid file name";
            if (!isValidBasename(value)) return `'${value}' is not a valid file name`;
            if (await files.exists(Uri.file(locationOf(value)))) return `'${value}' already exists`;
            return null;
        },
    });
    if (input === undefined) return;
    const location = locationOf(input);
    await write(files, location, globalTemplate(scope));
    open(accessor, location);
}

function write(files: IFileService, location: string, content: string): Promise<unknown> {
    return files.writeFile(Uri.file(location), new TextEncoder().encode(content));
}

function open(accessor: ServiceAccessor, location: string): void {
    accessor.get(CommandRegistryDIToken).execute("workbench.openFile", location);
}

/**
 * Upstream `ConfigureSnippetsAction`: the existing user and workspace files, then a new global file, a new file per
 * workspace folder (in its `.diode/`, where our folder settings live) and a `<language>.json` per language that has
 * none. Deviation: our row is one line, so two files of one name (a user and a workspace one) show no path apart.
 */
async function configureSnippets(accessor: ServiceAccessor): Promise<void> {
    const languages = accessor.get(LanguageServiceDIToken);
    const files = accessor.get(IFileServiceDIToken);
    const snippetsHome = accessor.get(IUserDataProfileServiceDIToken).currentProfile.snippetsHome;
    const { existing, languagesWithFile } = await existingFiles(
        await accessor.get(SnippetsServiceDIToken).getUserSnippetFiles(),
        languages,
    );

    const items: IConfigurePick[] = existing.map((file, i) => ({
        label: file.label,
        description: file.description,
        separatorLabel: i === 0 ? "Existing Snippets" : undefined,
        run: () => {
            open(accessor, file.location);
            return Promise.resolve();
        },
    }));
    items.push({
        label: "New Global Snippets file...",
        separatorLabel: "New Snippets",
        run: () => createSnippetFile(accessor, "global", snippetsHome),
    });
    for (const folder of accessor.get(IWorkspaceContextServiceDIToken).getWorkspace().folders) {
        items.push({
            label: `New Snippets file for '${folder.name}'...`,
            run: () =>
                createSnippetFile(
                    accessor,
                    `${folder.name} workspace`,
                    nodePath.join(folder.uri.fsPath, WORKSPACE_CONFIG_FOLDER_NAME),
                ),
        });
    }
    const future: IConfigurePick[] = [];
    for (const language of languages.getRegisteredLanguageIds()) {
        const name = languages.getLanguageDisplayName(language);
        if (name === undefined || languagesWithFile.has(language)) continue;
        const location = nodePath.join(snippetsHome, `${language}.json`);
        future.push({
            label: language,
            description: `(${name})`,
            run: async () => {
                // Upstream `createLanguageSnippetFile`: an existing file is kept.
                if (!(await files.exists(Uri.file(location)))) await write(files, location, languageTemplate(language));
                open(accessor, location);
            },
        });
    }
    future.sort((a, b) => a.label.localeCompare(b.label));
    items.push(...future);

    const picked = await pickOne(accessor.get(QuickInputServiceDIToken), {
        placeholder: "Select Snippets File or Create Snippets",
        items,
    });
    await picked?.run();
}

const configureSnippetsAction: CommandAction = {
    id: "workbench.action.openSnippets",
    title: "Snippets: Configure Snippets",
    shortTitle: "Snippets",
    // Upstream: the Preferences menu and the gear menu; ours is the File menu's preferences group.
    menus: [{ menuId: MenuId.MenubarFileMenu, group: "4_preferences", order: 30 }],
    run: configureSnippets,
};

export const CONFIGURE_SNIPPETS_ACTIONS: readonly CommandAction[] = [configureSnippetsAction];
