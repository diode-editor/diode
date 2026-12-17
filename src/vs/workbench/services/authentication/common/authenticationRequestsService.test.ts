import { describe, expect, it, vi } from "vitest";

import { AuthenticationRequestsService, type IAuthenticationRequest } from "./authenticationRequestsService.ts";

function request(group: IAuthenticationRequest["group"], label: string): IAuthenticationRequest {
    return { group, label, run: () => Promise.resolve() };
}

describe("AuthenticationRequestsService — upstream's Accounts menu requests", () => {
    it("lists by group, then by title, as upstream's menu; disposing takes a request away once", () => {
        const service = new AuthenticationRequestsService();
        const changes = vi.fn();
        service.onDidChange(changes);
        const access = service.add(request("3_accessRequests", "Grant access to P for A... (1)"));
        service.add(request("2_signInRequests", "Sign in with P to use B (1)"));
        service.add(request("2_signInRequests", "Sign in with P to use A (1)"));
        expect(service.requests.map((r) => r.label)).toEqual([
            "Sign in with P to use A (1)",
            "Sign in with P to use B (1)",
            "Grant access to P for A... (1)",
        ]);
        expect(changes).toHaveBeenCalledTimes(3);

        access.dispose();
        access.dispose();
        expect(service.requests).toHaveLength(2);
        expect(changes).toHaveBeenCalledTimes(4);
    });
});
