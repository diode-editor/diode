import { disposableTimeout } from "../../../../base/common/async.ts";
import { CancellationTokenSource } from "../../../../base/common/cancellation.ts";
import { Disposable } from "../../../../base/common/lifecycle.ts";
import type { TextEditorPane } from "../../../browser/parts/editor/textEditorPane.ts";

import type { IEditorHoverParticipant, IHoverAnchor, IHoverPart } from "./hoverTypes.ts";

export interface IHoverResult {
    readonly parts: readonly IHoverPart[];
    /** Every participant has answered. */
    readonly isComplete: boolean;
}

/** What one participant gave so far; the answers keep the order they were asked in. */
interface IParticipantParts {
    sync: readonly IHoverPart[];
    readonly async: (readonly IHoverPart[])[];
}

/**
 * Upstream `HoverOperation` with its `ContentHoverComputer`: the hover of one anchor. With the default delay of 300 ms,
 * the slow participants (the providers) are asked at 150 ms and the quick ones (markers, decorations) at 300 ms, when
 * the first result goes out; at 900 ms the unanswered ones are a `Loading...`. Disposing cancels it.
 */
export class HoverOperation extends Disposable {
    private readonly participants: readonly IEditorHoverParticipant[];
    private readonly parts: readonly IParticipantParts[];
    private readonly cancellation = new CancellationTokenSource();
    private unanswered = 0;
    /** The delay is over: results go out as they come. */
    private due = false;
    private loading = false;

    public constructor(
        participants: readonly IEditorHoverParticipant[],
        public readonly editor: TextEditorPane,
        public readonly anchor: IHoverAnchor,
        private readonly onResult: (result: IHoverResult) => void,
    ) {
        super();
        this.participants = participants
            .filter((participant) => anchor.owner === undefined || anchor.owner === participant)
            .sort((a, b) => a.hoverOrdinal - b.hoverOrdinal);
        this.parts = this.participants.map(() => ({ sync: [], async: [] }));
        this.register({
            dispose: () => {
                this.cancellation.cancel();
            },
        });
    }

    /** Upstream `HoverStartMode.Delayed`. */
    public schedule(delay: number): void {
        const firstWait = delay / 2;
        this.register(
            disposableTimeout(() => {
                void this.computeAsync();
                this.register(
                    disposableTimeout(() => {
                        this.computeSync();
                    }, delay - firstWait),
                );
            }, firstWait),
        );
        this.register(
            disposableTimeout(() => {
                // Without a delay this comes before the first result, and there is no "Loading...", as upstream.
                if (!this.due || this.unanswered === 0) return;
                this.loading = true;
                this.fire();
            }, 3 * delay),
        );
    }

    /** Upstream `HoverStartMode.Immediate`; resolves with the last answer. */
    public run(): Promise<void> {
        const answered = this.computeAsync();
        this.computeSync();
        return answered;
    }

    private async computeAsync(): Promise<void> {
        const answers = this.participants.flatMap((participant, i) => {
            const asked = participant.computeAsync?.(this.editor, this.anchor, this.cancellation.token) ?? [];
            const { async } = this.parts[i];
            return asked.map((answer, source) => {
                async[source] = [];
                return answer.then((parts) => {
                    async[source] = parts;
                    this.unanswered--;
                    if (this.due) this.fire();
                });
            });
        });
        this.unanswered = answers.length;
        await Promise.all(answers);
    }

    private computeSync(): void {
        this.participants.forEach((participant, i) => {
            this.parts[i].sync = participant.computeSync(this.editor, this.anchor);
        });
        this.due = true;
        this.fire();
    }

    private fire(): void {
        if (this.cancellation.token.isCancellationRequested) return;
        const parts = this.parts.flatMap(({ sync, async }) => [...sync, ...async.flat()]);
        const isComplete = this.unanswered === 0;
        if (this.loading && !isComplete) {
            const { position } = this.anchor.target;
            parts.push({ range: { start: position, end: position }, blocks: ["Loading..."] });
        }
        this.onResult({ parts, isComplete });
    }
}
