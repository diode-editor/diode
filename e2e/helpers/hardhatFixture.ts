import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// NomicFoundation.hardhat-solidity runs its language server from the vsix, but a Hardhat project's compiler comes
// from Hardhat in the project's `node_modules`: without it the server cannot load the project and gives
// highlighting only. Hardhat 2: in Hardhat 3 projects the extension's own solc download fails on Node.js 24+.

export const HARDHAT_SOLIDITY_ID = "NomicFoundation.hardhat-solidity";

/** `contracts/Token.sol` imports `Ownable.sol` and assigns a string to a `uint256` (a solc error). */
const HARDHAT_SAMPLE_DIR = fileURLToPath(new URL("../fixtures/hardhatSample", import.meta.url));

const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));
const HARDHAT_CACHE_DIR = join(REPO_ROOT, "node_modules", ".cache", "diode-hardhat-fixture");

/** Installed once; the cache lives until node_modules is cleaned. The major is pinned: Hardhat 3 is another project kind. */
function ensureHardhat(): string {
    const nodeModules = join(HARDHAT_CACHE_DIR, "node_modules");
    if (existsSync(join(nodeModules, "hardhat", "package.json"))) return nodeModules;
    mkdirSync(dirname(HARDHAT_CACHE_DIR), { recursive: true });
    const staging = mkdtempSync(`${HARDHAT_CACHE_DIR}.`);
    writeFileSync(join(staging, "package.json"), '{ "private": true }\n');
    execFileSync("npm", ["install", "hardhat@2", "--no-audit", "--no-fund", "--loglevel=error"], {
        cwd: staging,
        stdio: "pipe",
        timeout: 300_000,
    });
    try {
        renameSync(staging, HARDHAT_CACHE_DIR);
    } catch {
        // A parallel worker got there first — its install is just as good.
        rmSync(staging, { recursive: true, force: true });
    }
    return nodeModules;
}

/** The sample project at `projectRoot` with Hardhat linked into its `node_modules`. */
export function writeHardhatProject(projectRoot: string): void {
    cpSync(HARDHAT_SAMPLE_DIR, projectRoot, { recursive: true });
    symlinkSync(ensureHardhat(), join(projectRoot, "node_modules"), "junction");
}
