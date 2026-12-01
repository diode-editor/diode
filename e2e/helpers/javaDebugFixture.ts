import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { hasJdk } from "../../src/TestUtils/javaFixture.ts";

// vscjava.vscode-java-debug from the registry. Its debug server is a jdt.ls bundle, so redhat.java (not declared in the
// manifest) is installed next to it; the program runs on the machine's JDK.

export const JAVA_DEBUG_ID = "vscjava.vscode-java-debug";

/**
 * Release 17, not 21: the program runs on the JDK jdt.ls picks for the project, and on GitHub runners `JAVA_HOME` is
 * a 17 (21 sits beside it in `JAVA_HOME_21_X64`). A 21 target would need a 21 JDK there.
 */
const POM = `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <groupId>diode.test</groupId>
  <artifactId>java-debug</artifactId>
  <version>1.0</version>
  <properties>
    <maven.compiler.release>17</maven.compiler.release>
    <project.build.sourceEncoding>UTF-8</project.build.sourceEncoding>
  </properties>
</project>
`;

/** `int total = a + b;` is line 5; add() is called with b = 0..4, so `b == 3` stops once, with a = 0 + 1 + 2. */
export const JAVA_DEBUG_APP = `package demo;

public class App {
    static int add(int a, int b) {
        int total = a + b;
        return total;
    }

    public static void main(String[] args) {
        int sum = 0;
        for (int i = 0; i < 5; i++) {
            sum = add(sum, i);
        }
        System.out.println("sum = " + sum);
    }
}
`;

/** A Maven project with `main`; returns App.java. */
export function writeJavaDebugProject(projectRoot: string): string {
    const file = join(projectRoot, "src", "main", "java", "demo", "App.java");
    mkdirSync(join(projectRoot, "src", "main", "java", "demo"), { recursive: true });
    writeFileSync(join(projectRoot, "pom.xml"), POM);
    writeFileSync(file, JAVA_DEBUG_APP);
    return file;
}

/** redhat.java does not start without a JDK, and the debugger runs the program on it. */
export function jdkMissing(): string | undefined {
    return hasJdk() ? undefined : "no JDK (JAVA_HOME, JDK_HOME or javac in PATH) — Java debugger suites skipped";
}
