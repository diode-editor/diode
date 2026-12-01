import * as fs from "node:fs";
import * as path from "node:path";

// streetsidesoftware.code-spell-checker from the registry: the CSpell server and its dictionaries ship inside the
// extension, nothing to install.

export const CSPELL_ID = "streetsidesoftware.code-spell-checker";

/** The misspelled word of `notes.md` and its diagnostic, as the Spelling Issues tree shows it. */
export const CSPELL_MD_ISSUE = '"smple": Unknown word.';

/**
 * Writes `notes.md` (one misspelled word) and `src/greet.ts` (`Calculte` with a preferred fix and `greting` in the
 * comment, `wrld` in the string); returns both paths.
 */
export function writeCSpellProject(projectRoot: string): { readonly markdown: string; readonly typescript: string } {
    fs.mkdirSync(path.join(projectRoot, "src"), { recursive: true });
    const markdown = path.join(projectRoot, "notes.md");
    fs.writeFileSync(markdown, "# Notes\n\nThis is a smple note.\n");
    const typescript = path.join(projectRoot, "src", "greet.ts");
    fs.writeFileSync(typescript, '// Calculte the greting\nexport const greeting = "hello wrld";\n');
    return { markdown, typescript };
}
