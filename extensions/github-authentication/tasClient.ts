// Stands in for `vscode-tas-client` in the vendored GitHub Authentication sources (`IMPORT_SUBSTITUTES` in
// scripts/import-vscode-editor.mjs). Upstream assigns A/B experiments from Microsoft's service; diode runs none, so
// the service has no assignments and its initial fetch is already done.

/** Upstream's members; the values reach no service here. */
export enum TargetPopulation {
    Team,
    Internal,
    Insiders,
    Public,
}

export interface IExperimentationTelemetry {
    setSharedProperty(name: string, value: string): void;
    postEvent(eventName: string, props: Map<string, string>): void;
}

export interface IExperimentationService {
    readonly initialFetch: Promise<void>;
}

export function getExperimentationService(
    _extensionId: string,
    _extensionVersion: string,
    _targetPopulation: TargetPopulation,
    _telemetry: IExperimentationTelemetry,
    _storage: unknown,
): IExperimentationService {
    return { initialFetch: Promise.resolve() };
}
