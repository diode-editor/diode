import * as fs from "node:fs";
import * as path from "node:path";

import { Point, Size } from "@tuidom/core/common/geometryPromitives";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createExtensionTestHarness, type IExtensionHarness } from "../../../../../TestUtils/ExtensionTestHarness.ts";
import { MARKETPLACE_OFFLINE } from "../../../../../TestUtils/marketplaceEnv.ts";
import {
    CONFLICT_POM,
    type IInstalledMaven,
    installMaven,
    MAVEN_ID,
    mavenMissing,
    writeMavenProject,
} from "../../../../../TestUtils/mavenFixture.ts";
import { TestApp } from "../../../../../TestUtils/TestApp.ts";
import { createTestConfigurationService } from "../../../../../TestUtils/testConfigurationService.ts";
import { waitUntil } from "../../../../../TestUtils/timing.ts";
import type { IExtensionManifest } from "../../../../platform/extensions/common/iExtensionManifest.ts";
import { WorkbenchTheme } from "../../../../platform/theme/common/workbenchTheme.ts";
import { ExtensionTreeViewsAdapter } from "../../../api/browser/extensionTreeViewsAdapter.ts";
import { ExtensionViewWelcomes } from "../../../api/browser/extensionViewWelcomes.ts";
import { ThemeColorResolverAdapter } from "../../../api/browser/themeColorResolverAdapter.ts";
import { registerExtensionViews } from "../../../api/browser/viewsExtensionPoint.ts";
import { makeViewsHarness, paneTitles, testView } from "../../../browser/parts/views/viewsService.testUtils.ts";
import { SetContextCommandContribution } from "../../../browser/setContextCommandContribution.ts";
import { DecorationsService } from "../../decorations/common/decorationsService.ts";
import { registerExtensionMenus } from "../../extensions/common/extensionMenuContributor.ts";
import { darkPlusTheme } from "../../themes/common/themes/darkPlus.ts";
import { ThemeService } from "../../themes/common/themeService.ts";

// Stock vscjava.vscode-maven: the MAVEN section of the Explorer lists the projects of a multi-module workspace,
// and a project opens into Lifecycle with its goals. The contract is gated hermetically on a synthetic extension
// (extensionHost.treeView.test.ts); this suite checks the real extension lands where the user looks.

const CONTAINER = "explorer";
const VIEW = "mavenProjects";
const THEME = WorkbenchTheme.fromThemeFile(darkPlusTheme);

let installed: IInstalledMaven;

interface IMavenTree {
    readonly harness: IExtensionHarness;
    readonly app: TestApp;
    frame(): string;
    click(label: string): void;
    readonly errors: readonly string[];
    readonly viewsLog: readonly string[];
}

/** The stock extension in the Explorer's MAVEN section over `writeProject`'s workspace, the section expanded. */
async function startMaven(writeProject: (root: string) => void): Promise<IMavenTree> {
    const views = makeViewsHarness();
    views.service.registerContainer({
        id: CONTAINER,
        title: "EXPLORER",
        location: "sidebar",
        order: 0,
        isDefault: true,
    });
    views.service.registerView(testView("explorer.files", CONTAINER, 0));
    const { registration } = installed;
    const viewsLog: string[] = [];
    const extension = {
        id: registration.id,
        manifest: registration.manifest as IExtensionManifest,
        location: "UserExtensions/maven/",
        isBuiltin: false,
    };
    registerExtensionMenus([extension], views.menuRegistry);
    registerExtensionViews([extension], {
        views: views.service,
        commands: views.commands,
        contextKeys: views.contextKeys,
        notify: () => undefined,
        logger: {
            warn: (line: string) => viewsLog.push(line),
            error: (line: string) => viewsLog.push(line),
        } as never,
    });
    views.service.attachRegisteredContainers();
    views.showViewlet(CONTAINER);
    const errors: string[] = [];
    const decorations = new DecorationsService();
    const adapter = new ExtensionTreeViewsAdapter({
        views: views.service,
        welcomes: new ExtensionViewWelcomes(views.service, views.contextKeys, views.commands, {
            open: () => Promise.resolve(false),
        }),
        commands: views.commands,
        menus: views.menuRegistry,
        menuService: views.menuService,
        contextMenu: views.contextMenu,
        contextKeys: views.contextKeys,
        configuration: createTestConfigurationService(),
        workspace: views.workspace,
        colors: new ThemeColorResolverAdapter(new ThemeService(THEME)),
        decorations,
        notifyError: (message) => errors.push(message),
        logger: {
            warn: (line: string) => errors.push(line),
            error: (line: string) => errors.push(line),
        } as never,
    });
    const harness: IExtensionHarness = await createExtensionTestHarness({
        activateEvents: [],
        treeViewsSink: adapter,
        commandRegistry: views.commands,
        fileDecorations: decorations,
        extensions: [registration],
    });
    const dispose = harness.dispose.bind(harness);
    harness.dispose = async () => {
        await dispose();
        decorations.dispose();
    };
    // The workbench's `setContext`: the view's `when` reads `vscode-maven:activated`.
    new SetContextCommandContribution(harness.commandRegistry, views.contextKeys);
    writeProject(harness.tmpDir);
    await harness.host.activateByEvent("workspaceContains:**/pom.xml");
    expect(harness.host.hasExtension(MAVEN_ID)).toBe(true);

    const paneView = views.paneView(CONTAINER);
    // The view's `when` reads `vscode-maven:activated`, which activation sets.
    await waitUntil("the MAVEN pane", () => paneTitles(paneView).length === 2, 30_000);
    if (paneView.isCollapsed(VIEW)) paneView.toggleCollapsed(VIEW);
    const app = TestApp.createWithContent(views.root(CONTAINER), new Size(80, 30));
    const frame = (): string => {
        app.render();
        return app.backend.screenToString();
    };
    const click = (label: string): void => {
        const lines = frame().split("\n");
        const row = lines.findIndex((line) => line.includes(label));
        for (const action of ["press", "release"] as const) {
            app.backend.simulateMouse({
                kind: "mouse",
                button: "left",
                x: (lines[row] ?? "").indexOf(label) + 1,
                y: row + 1,
                action,
                shiftKey: false,
                altKey: false,
                ctrlKey: false,
                raw: "",
            });
        }
    };
    return { harness, app, frame, click, errors, viewsLog };
}

describe.skipIf(MARKETPLACE_OFFLINE)("ExtensionHost — stock vscjava.vscode-maven tree view", () => {
    beforeAll(async () => {
        installed = await installMaven();
        expect(installed.registration.id).toBe(MAVEN_ID);
    }, 120_000);

    afterAll(() => {
        installed.dispose();
    });

    it(
        "lists both modules of the workspace; a project opens into Lifecycle and its goals",
        { timeout: 120_000 },
        async () => {
            const maven = await startMaven((root) => {
                writeMavenProject(root);
            });
            try {
                await waitUntil(
                    "both modules in the tree",
                    () => {
                        const text = maven.frame();
                        return text.includes("b a:b") && text.includes("child a:child");
                    },
                    60_000,
                );

                maven.click("child a:child");
                await waitUntil("Lifecycle under the project", () => maven.frame().includes("Lifecycle"), 30_000);
                expect(maven.errors).toEqual([]);
                expect(maven.viewsLog).toEqual([]);
            } finally {
                await maven.harness.dispose();
            }
        },
    );

    // The dependency graph comes from `mvn` (depgraph-maven-plugin from Maven Central).
    it.skipIf(mavenMissing() !== undefined)(
        "Dependencies mark the conflict and its ancestors with C in list.warningForeground, from the extension's decoration provider",
        { timeout: 120_000 },
        async () => {
            const maven = await startMaven((root) => {
                fs.writeFileSync(path.join(root, "pom.xml"), CONFLICT_POM);
            });
            try {
                await waitUntil("the project", () => maven.frame().includes("conflict a:conflict"), 60_000);
                maven.click("conflict a:conflict");
                await waitUntil("Dependencies under the project", () => maven.frame().includes("Dependencies"), 30_000);
                maven.click("Dependencies");
                const HTTPCLIENT = "org.apache.httpcomponents:httpclient:4.5.13";
                await waitUntil("the dependency graph", () => maven.frame().includes(HTTPCLIENT), 90_000);
                maven.click(HTTPCLIENT);
                const CONFLICT = "commons-codec:commons-codec:1.11";
                await waitUntil(
                    "the conflict's badge",
                    () =>
                        (
                            maven
                                .frame()
                                .split("\n")
                                .find((line) => line.includes(CONFLICT)) ?? ""
                        )
                            .trimEnd()
                            .endsWith("C"),
                    30_000,
                );

                const lines = maven.frame().split("\n");
                const rowOf = (label: string): number => lines.findIndex((line) => line.includes(label));
                const badgeColor = (y: number): number | undefined =>
                    maven.app.backend.getFgAt(new Point(lines[y].trimEnd().length - 1, y));
                const warning = THEME.getColor("list.warningForeground");
                for (const label of [HTTPCLIENT, CONFLICT]) {
                    const y = rowOf(label);
                    expect(lines[y].trimEnd(), lines.join("\n")).toMatch(/ C$/);
                    expect(badgeColor(y)).toBe(warning);
                }
                // A dependency without a conflict has no badge.
                const clean = rowOf("org.apache.httpcomponents:httpcore");
                expect(lines[clean].trimEnd()).not.toMatch(/ [CD]$/);
                expect(maven.errors).toEqual([]);
            } finally {
                await maven.harness.dispose();
            }
        },
    );
});
