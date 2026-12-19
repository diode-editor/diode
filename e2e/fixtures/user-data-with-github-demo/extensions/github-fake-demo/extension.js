"use strict";

/**
 * GitHub for the scenario, without the network: the built-in GitHub Authentication reads the global `fetch` when it
 * starts (on the first sign-in request), and this eager extension swaps it first. A fixed one-time code; the
 * authorization stays pending, as while the user has not entered the code yet.
 */
exports.activate = function activate() {
    const realFetch = globalThis.fetch;
    globalThis.fetch = async function (url, init) {
        const { host, pathname } = new URL(url);
        if (host !== "github.com") return realFetch(url, init);
        const body =
            pathname === "/login/device/code"
                ? {
                      device_code: "demo",
                      user_code: "DIOD-E123",
                      verification_uri: "https://github.com/login/device",
                      expires_in: 900,
                      interval: 5,
                  }
                : { error: "authorization_pending" };
        return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    };
};
