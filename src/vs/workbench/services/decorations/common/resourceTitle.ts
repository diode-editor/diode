import type { Uri } from "../../../../base/common/uri.ts";
import type { ILabelService } from "../../../../platform/label/common/label.ts";

import type { IDecorationsService } from "./decorations.ts";

/**
 * The tooltip of upstream `ResourceLabel` with `fileDecorations`: the row's own `title`, without one the path of the
 * resource, then the tooltip of its decoration. `explorer.decorations.*` don't apply: they are about the color and
 * the badge.
 */
export function resourceTitle(
    resource: Uri,
    isFolder: boolean,
    labels: Pick<ILabelService, "getUriLabel">,
    decorations: Pick<IDecorationsService, "getDecoration">,
    title = "",
): string {
    // Upstream: "do not accidentally inline Data URIs".
    const path = resource.scheme === "data" ? "" : labels.getUriLabel(resource);
    const tooltip = decorations.getDecoration(resource, isFolder)?.tooltip;
    return [title || path, tooltip].filter(Boolean).join(" • ");
}
