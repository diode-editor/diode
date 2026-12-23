import { describe, expect, it, vi } from "vitest";

import type { HostRpc } from "../../../../api/common/extHostProtocol.ts";
import { createInProcessChannelPair } from "../../../../api/common/inProcessChannelPair.ts";
import { RpcEndpoint } from "../../../../api/common/rpcEndpoint.ts";
import type { IWireUpdateWorkspaceFolders } from "../../../../api/common/wireTypes.ts";
import type { IExtensionHostContext } from "../../common/extensionHostCustomer.ts";
import { parseWireUpdateWorkspaceFolders } from "../hostWireParsers.ts";

import { WorkspaceFoldersCustomer } from "./workspaceFoldersCustomer.ts";

const METHOD = "workspace.updateWorkspaceFolders";
const REQUEST: IWireUpdateWorkspaceFolders = {
    extensionId: "golang.go",
    index: 1,
    deleteCount: 2,
    foldersToAdd: [{ uri: "file:///a", name: "A" }],
};

function attach(update?: (request: IWireUpdateWorkspaceFolders) => Promise<void>) {
    const [a, b] = createInProcessChannelPair();
    const hostRpc = new RpcEndpoint(a) as unknown as HostRpc;
    const peer = new RpcEndpoint(b);
    const customer = new WorkspaceFoldersCustomer(update && { update });
    const subscription = customer.attach({ rpc: hostRpc } as unknown as IExtensionHostContext);
    return { peer, subscription };
}

describe("WorkspaceFoldersCustomer", () => {
    it("an extension request reaches the sink and is answered when the sink is done", async () => {
        const log: unknown[] = [];
        const { peer } = attach(async (request) => {
            await Promise.resolve();
            log.push(request);
        });
        await expect(peer.request(METHOD, REQUEST)).resolves.toBeNull();
        expect(log).toEqual([REQUEST]);
    });

    it("junk is rejected without the sink; without a sink the request is answered", async () => {
        const update = vi.fn(() => Promise.resolve());
        await expect(attach(update).peer.request(METHOD, null)).rejects.toThrow(
            "workspace.updateWorkspaceFolders: expected {",
        );
        expect(update).not.toHaveBeenCalled();
        await expect(attach().peer.request(METHOD, REQUEST)).resolves.toBeNull();
    });

    it("requests are not accepted after unsubscribe", async () => {
        const { peer, subscription } = attach(() => Promise.resolve());
        subscription.dispose();
        await expect(peer.request(METHOD, REQUEST)).rejects.toThrow("No handler");
    });
});

describe("parseWireUpdateWorkspaceFolders", () => {
    it("the request as sent; an extension id that is not a string is null", () => {
        expect(parseWireUpdateWorkspaceFolders(REQUEST)).toEqual(REQUEST);
        expect(parseWireUpdateWorkspaceFolders({ ...REQUEST, extensionId: 5 })).toEqual({
            ...REQUEST,
            extensionId: null,
        });
    });

    it.each([
        null,
        { ...REQUEST, index: "1" },
        { ...REQUEST, deleteCount: undefined },
        { ...REQUEST, foldersToAdd: "/a" },
        { ...REQUEST, foldersToAdd: [...REQUEST.foldersToAdd, null] },
        { ...REQUEST, foldersToAdd: [{ uri: 5, name: "A" }] },
        { ...REQUEST, foldersToAdd: [{ uri: "file:///a" }] },
    ])("a foreign request %#", (raw) => {
        expect(parseWireUpdateWorkspaceFolders(raw)).toBeNull();
    });
});
