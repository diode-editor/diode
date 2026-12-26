import type { Event } from "../../../../base/common/event.ts";
import { Emitter } from "../../../../base/common/event.ts";
import { Disposable } from "../../../../base/common/lifecycle.ts";
import type { IConfigurationService } from "../../../../platform/configuration/common/iConfigurationService.ts";
import type { IDecorationsService } from "../../../services/decorations/common/decorations.ts";
import {
    type DecorationsSection,
    resolvedDecoration,
} from "../../../services/decorations/common/decorationSettings.ts";
import type { ThemeService } from "../../../services/themes/common/themeService.ts";

import type { IEditorPane } from "./iEditorPane.ts";

export interface IEditorDecorationsServices {
    readonly decorations: IDecorationsService;
    readonly configuration: IConfigurationService;
    readonly theme: ThemeService;
}

/** What the label of an editor draws of its file's decoration. */
export interface IEditorDecoration {
    readonly labelColor?: number;
    readonly badge?: string;
}

/**
 * File decorations of open editors (upstream `ResourceLabel` with `fileDecorations`), for the tabs and Open
 * Editors: each reads its own settings section. An answer comes from the service's cache, so a redraw asks no
 * provider again.
 */
export class EditorDecorations extends Disposable {
    private readonly onDidChangeEmitter = this.register(new Emitter<void>());
    /** A decoration, the theme or the settings section changed: the labels are redrawn. */
    public readonly onDidChange: Event<void> = this.onDidChangeEmitter.event;

    public constructor(
        private readonly section: DecorationsSection,
        private readonly services: IEditorDecorationsServices,
    ) {
        super();
        const fire = (): void => {
            this.onDidChangeEmitter.fire();
        };
        this.register(services.decorations.onDidChangeDecorations(fire));
        this.register(services.theme.onThemeChange(fire));
        this.register(
            services.configuration.onDidChangeConfiguration((event) => {
                if (event.affectsConfiguration(section)) fire();
            }),
        );
    }

    public decorationOf(pane: IEditorPane): IEditorDecoration {
        // Upstream `getOriginalUri(editor, BOTH)` and `toResource`: a diff is labelled by its modified side.
        const uri = pane.modifiedUri === undefined ? pane.uri : pane.modifiedUri;
        if (uri === null) return {};
        const { decorations, configuration, theme } = this.services;
        const shown = resolvedDecoration(decorations.getDecoration(uri, false), configuration, this.section, theme);
        return { labelColor: shown?.color, badge: shown?.badge };
    }
}
