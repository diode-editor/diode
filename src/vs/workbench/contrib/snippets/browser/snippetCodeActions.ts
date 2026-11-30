import { combinedDisposable, Disposable, MutableDisposable } from "../../../../base/common/lifecycle.ts";
import { type IRange, isEmptyRange } from "../../../../editor/common/core/iRange.ts";
import type {
    CodeActionProvider,
    ICodeActionRequest,
    ICoreCodeAction,
} from "../../../../editor/common/languages/iCodeActionSource.ts";
import {
    type ILanguageConfigurationService,
    LanguageConfigurationServiceDIToken,
} from "../../../../editor/common/languages/iLanguageConfigurationService.ts";
import {
    type ILanguageFeaturesService,
    LanguageFeaturesServiceDIToken,
} from "../../../../editor/common/services/languageFeatures.ts";
import type { ISnippetVariableServices } from "../../../../editor/contrib/snippet/browser/snippetVariables.ts";
import { ClipboardDIToken, type IClipboard } from "../../../../platform/clipboard/common/iClipboard.ts";
import { type CommandRegistry, CommandRegistryDIToken } from "../../../../platform/commands/common/commandRegistry.ts";
import type { IConfigurationService } from "../../../../platform/configuration/common/iConfigurationService.ts";
import { IConfigurationServiceDIToken } from "../../../../platform/configuration/common/iConfigurationServiceDIToken.ts";
import { token } from "../../../../platform/instantiation/common/diContainer.ts";
import type { IWorkspaceContextService } from "../../../../platform/workspace/common/iWorkspaceContextService.ts";
import { IWorkspaceContextServiceDIToken } from "../../../../platform/workspace/common/iWorkspaceContextServiceDIToken.ts";
import type { TextEditorPane } from "../../../browser/parts/editor/textEditorPane.ts";
import { EditorServiceDIToken, type IEditorService } from "../../../services/editor/common/editorService.ts";

import { FILL_FILE_WITH_SNIPPET_ID } from "./commands/fileTemplateSnippets.ts";
import { applySnippetAt } from "./commands/insertSnippet.ts";
import { getSurroundableSnippets, SURROUND_WITH_SNIPPET_ID } from "./commands/surroundWithSnippet.ts";
import { type Snippet, snippetPathOf } from "./snippetsFile.ts";
import { type SnippetsService, SnippetsServiceDIToken } from "./snippetsService.ts";

export const SnippetCodeActionsDIToken = token<SnippetCodeActions>("SnippetCodeActions");

const SETTING = "editor.snippets.codeActions.enabled";
/** Upstream `CodeActionKind.SurroundWith`, of both providers. */
const KIND = "refactor.surround";
const MAX_CODE_ACTIONS = 4;

/** What an action does when applied: the snippet goes in, or a command runs. */
type Apply = (editor: TextEditorPane) => void;

interface IOffer {
    readonly title: string;
    readonly apply: Apply;
}

/**
 * Upstream's two snippet `CodeActionProvider`s share this: the actions of the last answer are applied by id, on the
 * document version they were offered for (upstream's workspace edit carries `versionId`).
 */
class SnippetActionProvider implements CodeActionProvider {
    public readonly providedCodeActionKinds = [KIND];
    /** The last answer's actions by id, with the document they were offered for. */
    private readonly offered = new Map<string, { readonly uri: string; readonly versionId: number; apply: Apply }>();
    private lastId = 0;

    public constructor(
        private readonly editors: IEditorService,
        private readonly offer: (editor: TextEditorPane, range: IRange) => Promise<readonly IOffer[]>,
    ) {}

    public async provideCodeActions(request: ICodeActionRequest): Promise<readonly ICoreCodeAction[]> {
        // Ours are only for the editor the menu is of: the snippet goes in there.
        const editor = this.editors.getActiveEditor();
        // Stryker disable next-line OptionalChaining: equivalent — `getCodeActions` makes a provider's throw no actions, as this returns
        if (editor?.uri.toString() !== request.uri) return [];
        const offers = await this.offer(editor, request.range);
        this.offered.clear();
        return offers.map(({ title, apply }) => {
            // Stryker disable next-line UpdateOperator: equivalent — the ids only need to differ from the earlier answers
            const id = String(++this.lastId);
            this.offered.set(id, { uri: request.uri, versionId: request.versionId, apply });
            return { id, title, kind: KIND };
        });
    }

    public applyCodeAction(id: string): Promise<boolean> {
        const editor = this.editors.getActiveEditor();
        const offered = this.offered.get(id);
        if (
            offered === undefined ||
            editor?.uri.toString() !== offered.uri ||
            editor.model.document.versionId !== offered.versionId
        ) {
            return Promise.resolve(false);
        }
        offered.apply(editor);
        return Promise.resolve(true);
    }
}

/**
 * Upstream `SnippetCodeActions`: with `editor.snippets.codeActions.enabled`, a selection offers the snippets that
 * surround it (`Surround With: <name>`, the fifth and later behind `More...`) and an empty file the file templates of
 * its language (`Start with: <name>`, the rest behind `Start with Snippet`). Deviation: upstream's titles are the bare
 * name under a `Surround With` group header; our menu has no group headers.
 */
export class SnippetCodeActions extends Disposable {
    public static dependencies = [
        LanguageFeaturesServiceDIToken,
        IConfigurationServiceDIToken,
        EditorServiceDIToken,
        SnippetsServiceDIToken,
        CommandRegistryDIToken,
        ClipboardDIToken,
        LanguageConfigurationServiceDIToken,
        IWorkspaceContextServiceDIToken,
    ] as const;

    private readonly registrations = this.register(new MutableDisposable());
    private readonly services: ISnippetVariableServices;

    public constructor(
        languageFeatures: ILanguageFeaturesService,
        configuration: IConfigurationService,
        editors: IEditorService,
        private readonly snippets: SnippetsService,
        private readonly commands: CommandRegistry,
        clipboard: IClipboard,
        languageConfigurations: ILanguageConfigurationService,
        workspace: IWorkspaceContextService,
    ) {
        super();
        this.services = { clipboard, languageConfigurations, workspace };
        const update = (): void => {
            this.registrations.clear();
            if (configuration.get<boolean>(SETTING) !== true) return;
            const surround = new SnippetActionProvider(editors, (editor, range) => this.surroundOffers(editor, range));
            const templates = new SnippetActionProvider(editors, (editor, range) => this.templateOffers(editor, range));
            this.registrations.value = combinedDisposable(
                languageFeatures.codeActionProvider.register("*", surround),
                languageFeatures.codeActionProvider.register("*", templates),
            );
        };
        update();
        this.register(
            configuration.onDidChangeConfiguration((event) => {
                if (event.affectsConfiguration(SETTING)) update();
            }),
        );
    }

    /** Upstream `SurroundWithSnippetCodeActionProvider`. */
    private async surroundOffers(editor: TextEditorPane, range: IRange): Promise<readonly IOffer[]> {
        if (isEmptyRange(range)) return [];
        const snippets = await getSurroundableSnippets(this.snippets, editor);
        return this.capped(
            snippets.map((snippet) => this.snippetOffer(`Surround With: ${snippet.name}`, range, snippet)),
            "More...",
            SURROUND_WITH_SNIPPET_ID,
        );
    }

    /** Upstream `FileTemplateCodeActionProvider`: only for an empty file, whose whole range the request's is. */
    private async templateOffers(editor: TextEditorPane, range: IRange): Promise<readonly IOffer[]> {
        if (editor.model.document.getValueLength() !== 0) return [];
        const snippets = await this.snippets.getSnippets(editor.languageId, snippetPathOf(editor.uri), {
            includeNoPrefixSnippets: true,
            fileTemplateSnippets: true,
        });
        return this.capped(
            snippets.map((snippet) => this.snippetOffer(`Start with: ${snippet.name}`, range, snippet)),
            "Start with Snippet",
            FILL_FILE_WITH_SNIPPET_ID,
        );
    }

    /** Upstream's snippet edit of the range: a session of its own. */
    private snippetOffer(title: string, range: IRange, snippet: Snippet): IOffer {
        return {
            title,
            apply: (editor) => {
                applySnippetAt(this.services, editor, range, snippet.body);
            },
        };
    }

    /** The first four, and an action running `command` in place of the rest. */
    private capped(offers: readonly IOffer[], moreTitle: string, command: string): readonly IOffer[] {
        if (offers.length <= MAX_CODE_ACTIONS) return offers;
        return [
            ...offers.slice(0, MAX_CODE_ACTIONS),
            {
                title: moreTitle,
                apply: () => {
                    void this.commands.execute(command);
                },
            },
        ];
    }
}
