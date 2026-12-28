import { describe, expect, it } from "vitest";

import { flushMicrotasks } from "../../../../../../TestUtils/timing.ts";
import { DEFAULT_WORD_REGEXP } from "../../../../../editor/common/core/wordHelper.ts";
import { NULL_LANGUAGE_CONFIGURATION_SERVICE } from "../../../../../editor/common/languages/iLanguageConfigurationService.ts";
import type { ILanguageConfiguration } from "../../../../../platform/extensions/common/iLanguageConfiguration.ts";
import { NULL_LOGGER } from "../../../../../platform/log/common/nullLogService.ts";
import type { HostRpc } from "../../../../api/common/extHostProtocol.ts";
import { createInProcessChannelPair } from "../../../../api/common/inProcessChannelPair.ts";
import { RpcEndpoint } from "../../../../api/common/rpcEndpoint.ts";
import type { IWireWordDefinition } from "../../../../api/common/wireTypes.ts";
import { LanguageConfigurationService } from "../../../language/common/languageConfigurationService.ts";
import { parseWireLanguageConfiguration } from "../hostWireParsers.ts";

import { LanguageConfigurationCustomer } from "./languageConfigurationCustomer.ts";

function recordingService() {
    const live: { languageId: string; configuration: ILanguageConfiguration }[] = [];
    /** Disposing the same layer twice counts too. */
    const disposals = { count: 0 };
    return {
        ...NULL_LANGUAGE_CONFIGURATION_SERVICE,
        live,
        disposals,
        register: (languageId: string, configuration: ILanguageConfiguration) => {
            const layer = { languageId, configuration };
            live.push(layer);
            return {
                dispose: () => {
                    disposals.count++;
                    const index = live.indexOf(layer);
                    if (index >= 0) live.splice(index, 1);
                },
            };
        },
    };
}

function setup() {
    const service = recordingService();
    const customer = new LanguageConfigurationCustomer(service);
    const [a, b] = createInProcessChannelPair();
    const peer = new RpcEndpoint(b);
    const spawn = customer.attach({ rpc: new RpcEndpoint(a), logger: undefined });
    return { service, peer, spawn };
}

const COMMENTS = { comments: { lineComment: "//" } };

describe("LanguageConfigurationCustomer", () => {
    it("the extension layer goes to the configuration service; removal by handle", async () => {
        const { service, peer } = setup();
        peer.notify("languages.setLanguageConfiguration", { handle: 0, languageId: "go", configuration: COMMENTS });
        peer.notify("languages.setLanguageConfiguration", { handle: 1, languageId: "go.mod", configuration: {} });
        await flushMicrotasks();
        expect(service.live).toEqual([
            { languageId: "go", configuration: COMMENTS },
            { languageId: "go.mod", configuration: {} },
        ]);

        peer.notify("languages.unsetLanguageConfiguration", { handle: 0 });
        peer.notify("languages.unsetLanguageConfiguration", { handle: 7 });
        peer.notify("languages.unsetLanguageConfiguration", { handle: "1" });
        await flushMicrotasks();
        expect(service.live.map((layer) => layer.languageId)).toEqual(["go.mod"]);
    });

    it("a repeated handle replaces the layer instead of stacking a second one", async () => {
        const { service, peer } = setup();
        peer.notify("languages.setLanguageConfiguration", { handle: 0, languageId: "go", configuration: COMMENTS });
        peer.notify("languages.setLanguageConfiguration", { handle: 0, languageId: "go", configuration: {} });
        await flushMicrotasks();
        expect(service.live).toEqual([{ languageId: "go", configuration: {} }]);
    });

    it("structurally foreign input is ignored", async () => {
        const { service, peer } = setup();
        peer.notify("languages.setLanguageConfiguration", { languageId: "go", configuration: COMMENTS });
        await flushMicrotasks();
        expect(service.live).toEqual([]);
    });

    it("subprocess death removes all its layers — already removed ones are not touched again", async () => {
        const { service, peer, spawn } = setup();
        peer.notify("languages.setLanguageConfiguration", { handle: 0, languageId: "go", configuration: COMMENTS });
        peer.notify("languages.setLanguageConfiguration", { handle: 1, languageId: "go", configuration: {} });
        peer.notify("languages.unsetLanguageConfiguration", { handle: 0 });
        await flushMicrotasks();
        expect(service.disposals.count).toBe(1);
        spawn.dispose();
        expect(service.live).toEqual([]);
        expect(service.disposals.count).toBe(2);
    });
});

describe("LanguageConfigurationCustomer — word definitions for the subprocess", () => {
    const CSS = { languageId: "css", pattern: "[\\w-]+", flags: "" };
    const DEFAULT = { pattern: DEFAULT_WORD_REGEXP.source, flags: DEFAULT_WORD_REGEXP.flags };

    function wordSetup() {
        const configurations = new LanguageConfigurationService(
            { readText: () => Promise.resolve(JSON.stringify({ wordPattern: CSS.pattern })) } as never,
            { getLanguage: (id) => ({ configurationPath: id === "css" ? "css.json" : undefined }) },
            NULL_LOGGER,
        );
        const customer = new LanguageConfigurationCustomer(configurations);
        const pushed: IWireWordDefinition[] = [];
        const attach = () => {
            const [a, b] = createInProcessChannelPair();
            const peer = new RpcEndpoint(b);
            peer.handleNotification("languages.setWordDefinition", (params) => {
                pushed.push(params as IWireWordDefinition);
            });
            const rpc: HostRpc = new RpcEndpoint(a);
            return { peer, rpc, spawn: customer.attach({ rpc, logger: undefined }) };
        };
        /** What has come since the last call. */
        const received = async () => {
            await flushMicrotasks();
            return pushed.splice(0);
        };
        return { configurations, customer, attach, received };
    }

    it("on start: every loaded language, one without a wordPattern gets the default", async () => {
        const { configurations, customer, attach, received } = wordSetup();
        await configurations.ensureLoaded("css");
        await configurations.ensureLoaded("plaintext");
        customer.pushInitialState(attach().rpc);
        expect(await received()).toEqual([CSS, { languageId: "plaintext", ...DEFAULT }]);
    });

    it("a document's language is loaded, and its definition goes out by itself", async () => {
        const { customer, attach, received } = wordSetup();
        attach();
        customer.didOpenTextDocument("css");
        expect(await received()).toEqual([CSS]);
    });

    it("the extension's setLanguageConfiguration wins over the file, dispose brings the file's back", async () => {
        const { configurations, attach, received } = wordSetup();
        const { peer } = attach();
        await configurations.ensureLoaded("css");
        await received();

        const configuration = { wordPattern: { pattern: "[a-z]+", flags: "i" } };
        peer.notify("languages.setLanguageConfiguration", { handle: 0, languageId: "css", configuration });
        expect(await received()).toEqual([{ languageId: "css", pattern: "[a-z]+", flags: "i" }]);

        peer.notify("languages.unsetLanguageConfiguration", { handle: 0 });
        expect(await received()).toEqual([CSS]);
    });

    it("the layers going with the subprocess are not news for it", async () => {
        const { configurations, attach, received } = wordSetup();
        const { peer, spawn } = attach();
        await configurations.ensureLoaded("css");
        const configuration = { wordPattern: "[a-z]+" };
        peer.notify("languages.setLanguageConfiguration", { handle: 0, languageId: "css", configuration });
        await received();

        spawn.dispose();
        expect(await received()).toEqual([]);
    });

    it("a dead subprocess gets nothing, the next one starts anew", async () => {
        const { configurations, customer, attach, received } = wordSetup();
        attach().spawn.dispose();
        await configurations.ensureLoaded("css");
        expect(await received()).toEqual([]);

        customer.pushInitialState(attach().rpc);
        expect(await received()).toEqual([CSS]);
    });
});

describe("parseWireLanguageConfiguration", () => {
    it("shape with handle, language and a configuration object", () => {
        expect(parseWireLanguageConfiguration({ handle: 2, languageId: "go", configuration: COMMENTS })).toEqual({
            handle: 2,
            languageId: "go",
            configuration: COMMENTS,
        });
    });

    it.each([
        ["not an object", null],
        ["without handle", { languageId: "go", configuration: {} }],
        ["fractional handle", { handle: 1.5, languageId: "go", configuration: {} }],
        ["language not a string", { handle: 1, languageId: 3, configuration: {} }],
        ["without configuration", { handle: 1, languageId: "go" }],
        ["configuration null", { handle: 1, languageId: "go", configuration: null }],
        ["configuration array", { handle: 1, languageId: "go", configuration: [] }],
        ["configuration string", { handle: 1, languageId: "go", configuration: "x" }],
    ])("%s — null", (_what, raw) => {
        expect(parseWireLanguageConfiguration(raw)).toBeNull();
    });
});
