"use strict";

/**
 * Fixture for extensionHost.githubAuthentication.test.ts: GitHub behind the global `fetch` of the extension host. The
 * built-in GitHub Authentication reads `fetch` when its bundle loads (on its first sign-in request), so this eager
 * extension swaps it first. Device code: the first poll is `authorization_pending`, the next one gives the token.
 * `test.githubFetchMock.requests` answers the requests seen, `METHOD url`.
 */
const vscode = require("vscode");

const USER_CODE = "ABCD-1234";

function json(body, headers) {
    return new Response(JSON.stringify(body), {
        status: 200,
        headers: Object.assign({ "content-type": "application/json" }, headers),
    });
}

exports.activate = function activate(context) {
    const requests = [];
    let polls = 0;
    globalThis.fetch = async function (url, init) {
        requests.push(((init && init.method) || "GET") + " " + url);
        const { host, pathname } = new URL(url);
        if (host === "github.com" && pathname === "/login/device/code") {
            return json({
                device_code: "device-1",
                user_code: USER_CODE,
                verification_uri: "https://github.com/login/device",
                expires_in: 900,
                interval: 0.01,
            });
        }
        if (host === "github.com" && pathname === "/login/oauth/access_token") {
            polls++;
            return polls === 1
                ? json({ error: "authorization_pending" })
                : json({ access_token: "gho_device", token_type: "bearer", scope: "read:user" });
        }
        const token = ((init && init.headers) || {}).Authorization;
        if (host === "api.github.com" && pathname === "/") {
            return token === "token ghp_valid"
                ? json({}, { "x-oauth-scopes": "read:user, repo" })
                : new Response("Bad credentials", { status: 401, statusText: "Unauthorized" });
        }
        if (host === "api.github.com" && pathname === "/user") {
            return json(token === "token gho_device" ? { id: 1, login: "octocat" } : { id: 2, login: "hubot" });
        }
        return new Response("not found", { status: 404, statusText: "Not Found" });
    };
    context.subscriptions.push(
        vscode.commands.registerCommand("test.githubFetchMock.requests", function () {
            return requests.slice();
        }),
    );
};
