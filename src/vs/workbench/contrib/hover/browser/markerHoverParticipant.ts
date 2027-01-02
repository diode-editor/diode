import { rangeContainsPosition } from "../../../../editor/common/core/iRange.ts";
import { markerOriginLabel } from "../../../../platform/markers/common/iMarker.ts";
import type { MarkerService } from "../../../../platform/markers/common/markerService.ts";
import type { TextEditorPane } from "../../../browser/parts/editor/textEditorPane.ts";

import type { IEditorHoverParticipant, IHoverAnchor, IHoverPart } from "./hoverTypes.ts";

/** Upstream `MarkerHoverParticipant`: the diagnostics at the position. */
export class MarkerHoverParticipant implements IEditorHoverParticipant {
    public readonly hoverOrdinal = 1;

    public constructor(private readonly markers: MarkerService) {}

    public computeSync(editor: TextEditorPane, { target }: IHoverAnchor): IHoverPart[] {
        return this.markers
            .read({ resource: editor.uri.toString() })
            .filter((marker) => rangeContainsPosition(marker.range, target.position))
            .map((marker) => ({
                range: marker.range,
                blocks: [`${marker.message} ${markerOriginLabel(marker)}`],
            }));
    }
}
