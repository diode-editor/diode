import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import type { GridSnapshot } from "@tuidom/core/rendering/gridSnapshot";

import { findShell } from "../../src/TestUtils/findShell.ts";
import { hasJdk } from "../../src/TestUtils/javaFixture.ts";

import { findTextCell } from "./frame.ts";

// fwcd.kotlin from the registry. On first start it downloads kotlin-language-server and kotlin-debug-adapter from GitHub,
// and the unpacking hangs on Node.js 26 (its extract-zip → yauzl 2 → fd-slicer marks its stream destroyed before the
// end, and Node 26 no longer resumes a destroyed stream): the suites hand it the servers through
// `kotlin.languageServer.path` / `kotlin.debugAdapter.path`, the workaround the registry readme gives users. The
// servers are the releases the extension would download (CI unpacks them, `.github/actions/kotlin-tools`); the
// server resolves the project's classpath with the machine's `gradle` on the JDK.

export const KOTLIN_ID = "fwcd.kotlin";

const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));

/** Same path as `.github/actions/kotlin-tools`. */
const KOTLIN_TOOLS_DIR = join(REPO_ROOT, "node_modules", ".cache", "diode-kotlin-fixture");
const LANGUAGE_SERVER = join(KOTLIN_TOOLS_DIR, "server", "bin", "kotlin-language-server");
const DEBUG_ADAPTER = join(KOTLIN_TOOLS_DIR, "adapter", "bin", "kotlin-debug-adapter");

/**
 * A JDK the server starts on. Its bundled Kotlin 2.1 compiler throws on JDK 25 (`IllegalArgumentException: 25.0.5.1`
 * from `JavaVersion.parse`), and the GitHub runner's `JAVA_HOME` is 25: CI points this at the runner's JDK 21
 * (`.github/actions/kotlin-tools`). The extension hands it to the server and to Gradle as `JAVA_HOME`.
 */
export const KOTLIN_JAVA_HOME = process.env.KOTLIN_JAVA_HOME ?? process.env.JAVA_HOME;

export const KOTLIN_SETTINGS: Readonly<Record<string, unknown>> = {
    "kotlin.languageServer.path": LANGUAGE_SERVER,
    "kotlin.debugAdapter.path": DEBUG_ADAPTER,
    ...(KOTLIN_JAVA_HOME !== undefined ? { "kotlin.java.home": KOTLIN_JAVA_HOME } : {}),
};

export function kotlinToolsMissing(): string | undefined {
    if (!hasJdk()) return "no JDK (JAVA_HOME, JDK_HOME or javac in PATH) — Kotlin suites skipped";
    if (findShell("gradle") === undefined) return "gradle not found in PATH — Kotlin suites skipped";
    if (!existsSync(LANGUAGE_SERVER) || !existsSync(DEBUG_ADAPTER)) {
        return `kotlin-language-server / kotlin-debug-adapter not unpacked into ${KOTLIN_TOOLS_DIR} — Kotlin suites skipped (CI: .github/actions/kotlin-tools)`;
    }
    return undefined;
}

/** `kotlin("jvm")` brings kotlin-stdlib: without the Gradle classpath `println` is an unresolved reference. */
const BUILD_GRADLE = `plugins {
    kotlin("jvm") version "2.0.21"
    application
}

repositories {
    mavenCentral()
}

application {
    mainClass.set("demo.MainKt")
}
`;

const GREETER_KT = `package demo

class Greeter(private val name: String) {
    fun greet(): String = "Hello, $name"
}
`;

/** Line 5: `greet()` returns a String, so `message: Int` is TYPE_MISMATCH; `println` resolves only from the stdlib. */
const MAIN_KT =`package demo

fun main() {
    val greeter = Greeter("Kotlin")
    val message: Int = greeter.greet()
    println(message)
}
`;

export const TYPE_MISMATCH = "Type mismatch: inferred type is String but Int was expected";

/** A Gradle project; returns Main.kt. */
export function writeKotlinProject(projectRoot: string): string {
    const sources = join(projectRoot, "src", "main", "kotlin", "demo");
    mkdirSync(sources, { recursive: true });
    writeFileSync(join(projectRoot, "settings.gradle.kts"), 'rootProject.name = "demo"\n');
    writeFileSync(join(projectRoot, "build.gradle.kts"), BUILD_GRADLE);
    writeFileSync(join(sources, "Greeter.kt"), GREETER_KT);
    const main = join(sources, "Main.kt");
    writeFileSync(main, MAIN_KT);
    return main;
}

interface IFirstRunDriver {
    waitForText(predicate: (text: string) => boolean, opts?: { timeoutMs?: number }): Promise<GridSnapshot>;
    click(x: number, y: number): Promise<void>;
}

/**
 * The first activation asks whether to download the servers; the extension's activate() awaits the answer, and a
 * dismissed question (Diode closes an unanswered one after a minute) turns the servers off in the user settings.
 */
export async function acceptKotlinFirstRun(driver: IFirstRunDriver): Promise<void> {
    const frame = await driver.waitForText((t) => t.includes("Ok, continue"), { timeoutMs: 60_000 });
    const button = findTextCell(frame, "Ok, continue");
    if (button === null) throw new Error("the Kotlin first-run question has no Ok, continue button");
    await driver.click(button.x, button.y);
}
