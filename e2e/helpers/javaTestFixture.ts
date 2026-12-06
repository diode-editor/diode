import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

// vscjava.vscode-java-test from the registry. Its manifest declares redhat.java and vscjava.vscode-java-debug, so the
// install brings both; the tests run on the machine's JDK, JUnit comes from Maven Central (CI caches ~/.m2).

export const JAVA_TEST_ID = "vscjava.vscode-java-test";

/** Release 17 for the same reason as the java-debug fixture: the tests run on the runner's `JAVA_HOME`. */
const POM = `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <groupId>diode.test</groupId>
  <artifactId>java-test</artifactId>
  <version>1.0</version>
  <properties>
    <maven.compiler.release>17</maven.compiler.release>
    <project.build.sourceEncoding>UTF-8</project.build.sourceEncoding>
  </properties>
  <dependencies>
    <dependency>
      <groupId>org.junit.jupiter</groupId>
      <artifactId>junit-jupiter</artifactId>
      <version>5.11.4</version>
      <scope>test</scope>
    </dependency>
  </dependencies>
</project>
`;

const CALCULATOR = `package demo;

public class Calculator {
    public int add(int a, int b) {
        return a + b;
    }
}
`;

/** `int sum = …` is line 10 (a breakpoint stops in addsNumbers); failsOnPurpose fails with expected 6, actual 5. */
const CALCULATOR_TEST = `package demo;

import static org.junit.jupiter.api.Assertions.assertEquals;

import org.junit.jupiter.api.Test;

class CalculatorTest {
    @Test
    void addsNumbers() {
        int sum = new Calculator().add(2, 3);
        assertEquals(5, sum);
    }

    @Test
    void failsOnPurpose() {
        assertEquals(6, new Calculator().add(2, 3));
    }
}
`;

/** The inline failure badge after `assertEquals(6, …)`: actual != expected. */
export const JAVA_TEST_FAILURE = "5 != 6";

export const CALCULATOR_PATH = join("src", "main", "java", "demo", "Calculator.java");
export const CALCULATOR_TEST_PATH = join("src", "test", "java", "demo", "CalculatorTest.java");

/** A Maven project with JUnit 5, one passing and one failing test; returns CalculatorTest.java. */
export function writeJavaTestProject(projectRoot: string): string {
    const testFile = join(projectRoot, CALCULATOR_TEST_PATH);
    mkdirSync(dirname(testFile), { recursive: true });
    mkdirSync(dirname(join(projectRoot, CALCULATOR_PATH)), { recursive: true });
    writeFileSync(join(projectRoot, "pom.xml"), POM);
    writeFileSync(join(projectRoot, CALCULATOR_PATH), CALCULATOR);
    writeFileSync(testFile, CALCULATOR_TEST);
    return testFile;
}
