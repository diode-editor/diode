import { Size } from "@tuidom/core/common/geometryPromitives";

import { DefaultShellResolverDIToken } from "../vs/workbench/contrib/terminal/common/defaultShell.ts";
import { TerminalSessionFactoryDIToken } from "../vs/workbench/contrib/terminal/common/terminalSessionFactory.ts";
import { EmbeddedTerminalSession } from "../vs/workbench/contrib/terminal/node/embeddedTerminalSession.ts";

import { createAppTestHarness, type IAppHarness } from "./AppTestHarness.ts";
import { tasksJsonOf } from "./taskServiceHarness.ts";
import { createTempWorkspace, type ITempWorkspace } from "./TempWorkspace.ts";

/** The whole workbench over a folder with these tasks in tasks.json; they run for real, in `/bin/sh`. */
export async function openTasksWorkbench(
    tasks: readonly Record<string, unknown>[],
): Promise<IAppHarness & { readonly workspace: ITempWorkspace; screen(): string }> {
    const files = { ".diode/tasks.json": tasksJsonOf(tasks, 4) };
    const ws = createTempWorkspace({ prefix: "diode-tasks-", files });
    const h = createAppTestHarness({
        workspaceFolder: ws.dir,
        size: new Size(120, 40),
        containerOverrides: (container) => {
            container.bind(TerminalSessionFactoryDIToken, () => (options) => new EmbeddedTerminalSession(options));
            container.bind(DefaultShellResolverDIToken, () => () => "/bin/sh");
        },
    });
    await h.workbench.activate();
    return {
        ...h,
        workspace: ws,
        screen: () => {
            h.testApp.render();
            return h.testApp.backend.screenToString();
        },
        dispose: () => {
            h.dispose();
            ws.dispose();
        },
    };
}
