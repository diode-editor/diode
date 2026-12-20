import { Emitter } from "../../../../base/common/event.ts";
import type { IDisposable } from "../../../../base/common/lifecycle.ts";
import { Disposable } from "../../../../base/common/lifecycle.ts";
import type { ContextKeyService } from "../../../../platform/contextkey/common/contextKeyService.ts";
import { ContextKeyServiceDIToken } from "../../../../platform/contextkey/common/contextKeyService.ts";
import { token } from "../../../../platform/instantiation/common/diContainer.ts";
import type { ILogService, LogEntry } from "../../../../platform/log/common/iLogService.ts";
import { ILogServiceDIToken } from "../../../../platform/log/common/iLogServiceDIToken.ts";
import { logLevelName } from "../../../../platform/log/common/logLevel.ts";
import { formatLogLine } from "../../../../platform/log/common/logLineFormat.ts";

import type { ILogHistory, IOutputChannelDescriptor, IOutputChannelRegistry } from "./output.ts";
import { LogHistoryDIToken, OUTPUT_LANGUAGE_ID, OutputChannelRegistryDIToken } from "./output.ts";

export const OutputServiceDIToken = token<OutputService>("OutputService");

/** Entry arguments as the line tail. Non-serializable values (cycles, BigInt) go through String(). */
function formatArgs(args: readonly unknown[]): string {
    if (args.length === 0) return "";
    const parts = args.map((arg) => {
        // An error prints as its message, like `format` in upstream loggers
        // (`toErrorMessage`): JSON of an `Error` is `{}` (non-enumerable fields), and of
        // one received over RPC the internal `{"name":…,"message":…}` instead of text.
        if (arg instanceof Error) return arg.message;
        try {
            // JSON.stringify(undefined) returns undefined although the type promises string;
            // print the raw form then.
            const json = JSON.stringify(arg) as string | undefined;
            return json ?? String(arg);
        } catch {
            return String(arg);
        }
    });
    return ` ${parts.join(" ")}`;
}

/**
 * Upstream keeps a plain channel's text in a file; here it is memory: past this many characters the oldest whole
 * lines go, down to {@link TRIMMED_TEXT_CHANNEL_LENGTH}. The slack keeps a chatty channel from copying its whole text
 * on every append.
 */
export const MAX_TEXT_CHANNEL_LENGTH = 1_000_000;
export const TRIMMED_TEXT_CHANNEL_LENGTH = 750_000;

/** The stock `log` grammar highlights the level only in square brackets, giving colors without our own. */
export function formatOutputLine(entry: LogEntry): string {
    return formatLogLine(entry.timestamp, logLevelName(entry.level), `${entry.message}${formatArgs(entry.args)}`);
}

/**
 * Counterpart of `IOutputService`. Channels labeled by the logger creator are copied into the registry from
 * `ILogService` (like vscode `logs.contribution`); an undeclared channel that receives
 * entries is registered with `label = id`: `createLogger` is ad hoc, otherwise the subsystem would be missing from the selector.
 */
export class OutputService extends Disposable {
    public static dependencies = [
        LogHistoryDIToken,
        ILogServiceDIToken,
        OutputChannelRegistryDIToken,
        ContextKeyServiceDIToken,
    ] as const;

    private activeChannelId: string | null = null;
    private readonly onDidChangeActiveChannelEmitter = this.register(new Emitter<string>());
    /** Plain extension channels: the text exactly as written, a last line without `\n` included. */
    private readonly texts = new Map<string, string>();
    private readonly onDidAppendToActiveChannelEmitter = this.register(new Emitter<string>());
    private readonly onDidClearActiveChannelEmitter = this.register(new Emitter<void>());

    public constructor(
        private readonly history: ILogHistory,
        logService: ILogService,
        private readonly registry: IOutputChannelRegistry,
        private readonly contextKeys: ContextKeyService,
    ) {
        super();
        for (const descriptor of logService.getRegisteredChannels()) this.registry.registerChannel(descriptor);
        this.register(
            logService.onDidRegisterChannel((descriptor) => {
                this.registry.registerChannel(descriptor);
            }),
        );
        // Channels that wrote before the UI came up, but have no label.
        for (const channel of this.history.getChannels()) this.ensureChannel(channel);
        this.setActiveChannel(this.registry.getChannels()[0]?.id ?? null);
        this.register(
            logService.onDidAppend((entry) => {
                this.ensureChannel(entry.channel);
                if (entry.channel !== this.activeChannelId) return;
                this.onDidAppendToActiveChannelEmitter.fire(`${formatOutputLine(entry)}\n`);
            }),
        );
        // A channel may be declared after the service came up (extensions); then
        // it becomes active if there was no active one yet.
        this.register(
            this.registry.onDidRegisterChannel((descriptor) => {
                if (this.activeChannelId === null) this.setActiveChannel(descriptor.id);
            }),
        );
    }

    private ensureChannel(id: string): void {
        if (this.registry.getChannel(id) !== undefined) return;
        this.registry.registerChannel({ id, label: id });
    }

    public getChannels(): readonly IOutputChannelDescriptor[] {
        return this.registry.getChannels();
    }

    public onDidRegisterChannel(listener: (descriptor: IOutputChannelDescriptor) => void): IDisposable {
        return this.registry.onDidRegisterChannel(listener);
    }

    /** Upstream: the channel's `languageId`, otherwise the log grammar. */
    public getLanguageId(id: string): string {
        return this.registry.getChannel(id)?.languageId ?? OUTPUT_LANGUAGE_ID;
    }

    public getActiveChannelId(): string | null {
        return this.activeChannelId;
    }

    /** VS Code `showChannel`. An unknown id is a no-op. */
    public showChannel(id: string): void {
        if (this.registry.getChannel(id) === undefined || this.activeChannelId === id) return;
        this.setActiveChannel(id);
        this.onDidChangeActiveChannelEmitter.fire(id);
    }

    /**
     * The key is set here, not in a subscriber: selector items' `toggled` hangs on it, and
     * a subscriber could run after whoever re-reads the items.
     */
    private setActiveChannel(id: string | null): void {
        this.activeChannelId = id;
        this.contextKeys.set("activeOutputChannel", id ?? "");
    }

    /**
     * Upstream plain `OutputChannel.append`: `text` goes to the channel as is, without time or level, and continues
     * its last line. The channel is registered by its writer (it knows the label).
     */
    public appendText(id: string, text: string): void {
        let all = (this.texts.get(id) ?? "") + text;
        if (all.length > MAX_TEXT_CHANNEL_LENGTH) {
            // The first line start that leaves at most the trimmed length; a line longer than that stays whole.
            all = all.slice(all.indexOf("\n", all.length - TRIMMED_TEXT_CHANNEL_LENGTH - 1) + 1);
        }
        this.texts.set(id, all);
        if (id === this.activeChannelId) this.onDidAppendToActiveChannelEmitter.fire(text);
    }

    /** Upstream `IOutputChannel.clear`: the channel is empty, later entries start over; the panel learns it if it is active. */
    public clearChannel(id: string): void {
        this.history.clear(id);
        this.texts.delete(id);
        if (id === this.activeChannelId) this.onDidClearActiveChannelEmitter.fire();
    }

    public renderChannel(id: string): string {
        const text = this.texts.get(id);
        if (text !== undefined) return text;
        const entries = this.history.getEntries(id);
        if (entries.length === 0) return "";
        return `${entries.map(formatOutputLine).join("\n")}\n`;
    }

    public readonly onDidChangeActiveChannel = this.onDidChangeActiveChannelEmitter.event;

    /** The text to append to the active channel's view: a formatted log line or a plain channel's text as written. */
    public readonly onDidAppendToActiveChannel = this.onDidAppendToActiveChannelEmitter.event;

    public readonly onDidClearActiveChannel = this.onDidClearActiveChannelEmitter.event;
}
