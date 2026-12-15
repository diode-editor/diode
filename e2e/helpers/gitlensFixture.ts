import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Stock GitLens (`eamodio.gitlens`) opens a file at a revision: a repository with two commits of `a.ts`, and the
 * palette route a user takes — "GitLens: Open File at Revision..." → the first commit. Its `resourceLabelFormatters`
 * name the `gitlens:` tab `a.ts (<short sha>)`.
 */
export const GITLENS_ID = "eamodio.gitlens";

export const FIRST_TEXT = "export const version = 1;";
export const SECOND_TEXT = "export const version = 2;";

function git(cwd: string, ...args: string[]): string {
    return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}

/** Returns the short sha of the first commit, as GitLens shows it in the quick pick and the tab. */
export function writeGitlensRepo(dir: string): string {
    mkdirSync(dir, { recursive: true });
    git(dir, "init", "-q", "-b", "main");
    git(dir, "config", "user.email", "ann@example.com");
    git(dir, "config", "user.name", "Ann Revision");
    git(dir, "config", "commit.gpgsign", "false");
    writeFileSync(join(dir, "a.ts"), `${FIRST_TEXT}\n`);
    git(dir, "add", "-A");
    git(dir, "commit", "-qm", "first");
    const first = git(dir, "rev-parse", "--short=7", "HEAD");
    writeFileSync(join(dir, "a.ts"), `${SECOND_TEXT}\n`);
    git(dir, "commit", "-qam", "second");
    return first;
}

interface IGitlensDriver {
    sendKey(name: string): Promise<void>;
    sendText(text: string): Promise<void>;
    waitForText(predicate: (text: string) => boolean, opts?: { timeoutMs?: number }): Promise<unknown>;
    waitForNode(selector: string, opts?: { timeoutMs?: number }): Promise<unknown>;
}

const COMMAND = "GitLens: Open File at Revision...";

/** With `a.ts` of the repository active: the revision tab of the first commit, opened as the user does it. */
export async function openFirstRevision(driver: IGitlensDriver, firstSha: string): Promise<void> {
    await driver.sendKey("F1");
    await driver.waitForNode("#quickInput");
    await driver.sendText(COMMAND);
    // The row, not just the typed filter: GitLens registers its commands on activation.
    await driver.waitForText((t) => t.split(COMMAND).length > 2, { timeoutMs: 60_000 });
    await driver.sendKey("Enter");
    // The commits of the file under "Choose a Branch or Tag..."; the filter keeps only the first commit.
    await driver.waitForText((t) => t.includes(firstSha), { timeoutMs: 60_000 });
    await driver.sendText("first");
    await driver.waitForText((t) => t.includes(firstSha) && !t.includes("Choose a Branch or Tag"));
    await driver.sendKey("Enter");
    await driver.waitForText((t) => t.includes(`a.ts (${firstSha})`) && t.includes(FIRST_TEXT), { timeoutMs: 60_000 });
}

/** The revision tab is active: a key typed at the start of the line is refused, the text stays the commit's. */
export async function expectRevisionReadOnly(driver: IGitlensDriver): Promise<void> {
    await driver.sendText("x");
    // Input is handled in order: once the palette is up, the `x` has been handled too.
    await driver.sendKey("F1");
    await driver.waitForNode("#quickInput");
    await driver.sendKey("Escape");
    await driver.waitForText((t) => t.includes(`1   ${FIRST_TEXT}`) && !t.includes(`x${FIRST_TEXT}`));
}
