import { disposableTimeout } from "../../../../base/common/async.ts";
import { CancellationTokenSource } from "../../../../base/common/cancellation.ts";
import { Disposable } from "../../../../base/common/lifecycle.ts";
import type { TextEditorPane } from "../../../browser/parts/editor/textEditorPane.ts";

import type { HoverSource, IEditorHoverParticipant, IHoverAnchor, IHoverPart } from "./hoverTypes.ts";

export interface IHoverResult {
    readonly parts: readonly IHoverPart[];
    /** Every participant has answered. */
    readonly isComplete: boolean;
}

/**
 * Upstream `HoverOperation` with its `ContentHoverComputer`: the hover of one anchor. With the default delay of 300 ms,
 * the slow participants (the providers) are asked at 150 ms and the quick ones (markers, decorations) at 300 ms, when
 * the first result goes out; at 900 ms the unanswered ones are a `Loading...`. Disposing cancels it.
 */
export class HoverOperation extends Disposable {
    private readonly participants: readonly IEditorHoverParticipant[];
    /** Gives out what there is; nothing until the delay is over. */
    private fire: () => void = () => undefined;
    /** The answers of each participant so far, in the order they were asked for. */
    private readonly async: readonly (readonly IHoverPart[])[][];
    private readonly cancellation = new CancellationTokenSource();
    private unanswered = 0;
    private loading = false;

    public constructor(
        participants: readonly IEditorHoverParticipant[],
        public readonly editor: TextEditorPane,
        public readonly anchor: IHoverAnchor,
        public readonly source: HoverSource,
        private readonly onResult: (result: IHoverResult) => void,
    ) {
        super();
        this.participants = participants
            .filter((participant) => anchor.owner === undefined || anchor.owner === participant)
            .sort((a, b) => a.hoverOrdinal - b.hoverOrdinal);
        this.async = this.participants.map(() => []);
        this.register({
            dispose: () => {
                this.cancellation.cancel();
            },
        });
    }

    /** Upstream `HoverStartMode.Delayed`. */
    public schedule(delay: number): void {
        this.register(
            disposableTimeout(() => {
                void this.computeAsync();
            }, delay / 2),
        );
        this.register(
            disposableTimeout(() => {
                this.computeSync();
            }, delay),
        );
        // Without a delay all three would come at once: there is no "Loading...", as upstream.
        if (delay === 0) return;
        this.register(
            disposableTimeout(() => {
                this.loading = true;
                if (this.unanswered > 0) this.fire();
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
            return asked.map((answer, source) => {
                return answer.then((parts) => {
                    this.async[i][source] = parts;
                    this.unanswered--;
                    this.fire();
                });
            });
        });
        this.unanswered = answers.length;
        await Promise.all(answers);
    }

    private computeSync(): void {
        const sync = this.participants.map((participant) => participant.computeSync(this.editor, this.anchor));
        this.fire = () => {
            if (this.cancellation.token.isCancellationRequested) return;
            const parts = sync.flatMap((quick, i) => [...quick, ...this.async[i].flat()]);
            const isComplete = this.unanswered === 0;
            if (this.loading && !isComplete) {
                const { position } = this.anchor.target;
                parts.push({ range: { start: position, end: position }, blocks: ["Loading..."] });
            }
            this.onResult({ parts, isComplete });
        };
        this.fire();
    }
}
