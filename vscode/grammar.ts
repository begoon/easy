// Generates syntaxes/easy.tmLanguage.json from the compiler, so the word
// lists cannot drift from easyc.ts. The lexical rules mirror easyc.ts's
// Lexer:
//   - strings are "..." with "" as an embedded quote, no backslash escapes;
//   - /* */ comments nest, // runs to the end of the line;
//   - numbers are digits, optionally followed by "." or "e" and then any of
//     digits, "+", "-", "e", "E" (Lexer.number(), quirks included).
//
//   bun grammar.ts           write the grammar
//   bun grammar.ts --check   fail if the committed grammar is out of date

import * as fs from "node:fs";
import * as path from "node:path";
import { BUILTINS, CONTEXTUAL_KEYWORDS, KEYWORDS, STATEMENTS } from "../easyc.ts";

const TYPES = ["INTEGER", "REAL", "BOOLEAN", "STRING"];
const CONSTANTS = ["TRUE", "FALSE"];
const OPERATOR_WORDS = ["NOT", "MOD", "XOR"];

const words = [
    ...new Set([...KEYWORDS, ...CONTEXTUAL_KEYWORDS, ...[...STATEMENTS].filter((s) => /^[A-Z]+$/.test(s))]),
];
for (const w of [...TYPES, ...CONSTANTS, ...OPERATOR_WORDS]) {
    if (!KEYWORDS.has(w)) throw new Error(`${w} is no longer an easyc.ts keyword`);
}
const special = new Set([...TYPES, ...CONSTANTS, ...OPERATOR_WORDS]);
const control = words.filter((w) => !special.has(w));

const alt = (list: readonly string[]) => [...list].sort().join("|");
const IDENT = "[A-Za-z_][A-Za-z0-9_]*";

export function grammar() {
    return {
        $schema: "https://raw.githubusercontent.com/martinring/tmlanguage/master/tmlanguage.json",
        name: "Easy",
        scopeName: "source.easy",
        patterns: [
            { include: "#comments" },
            { include: "#strings" },
            { include: "#numbers" },
            { include: "#declarations" },
            { include: "#labels" },
            { include: "#calls" },
            { include: "#words" },
            { include: "#operators" },
        ],
        repository: {
            comments: {
                patterns: [{ include: "#block-comment" }, { name: "comment.line.double-slash.easy", match: "//.*$" }],
            },
            "block-comment": {
                name: "comment.block.easy",
                begin: "/\\*",
                end: "\\*/",
                patterns: [{ include: "#block-comment" }],
            },
            strings: {
                name: "string.quoted.double.easy",
                begin: '"',
                end: '"(?!")',
                patterns: [{ name: "constant.character.escape.easy", match: '""' }],
            },
            numbers: {
                patterns: [
                    { name: "constant.numeric.float.easy", match: "\\b\\d+[.eE][\\d+\\-eE]*" },
                    { name: "constant.numeric.integer.easy", match: "\\b\\d+\\b" },
                ],
            },
            declarations: {
                patterns: [
                    {
                        match: `\\b(FUNCTION|PROCEDURE)\\s+(${IDENT})`,
                        captures: {
                            1: { name: "keyword.control.easy" },
                            2: { name: "entity.name.function.easy" },
                        },
                    },
                    {
                        match: `\\b(PROGRAM)\\s+(${IDENT})`,
                        captures: {
                            1: { name: "keyword.control.easy" },
                            2: { name: "entity.name.type.program.easy" },
                        },
                    },
                    {
                        match: `\\b(TYPE)\\s+(${IDENT})`,
                        captures: {
                            1: { name: "keyword.control.easy" },
                            2: { name: "entity.name.type.easy" },
                        },
                    },
                ],
            },
            // A label starts a line: `name: statement`. Keywords such as
            // OTHERWISE are excluded; `:=` is assignment, not a label.
            labels: {
                match: `^\\s*(?!(?:${alt(words)})\\b)(${IDENT})\\s*(:)(?!=)`,
                captures: {
                    1: { name: "entity.name.label.easy" },
                    2: { name: "punctuation.separator.label.easy" },
                },
            },
            calls: {
                patterns: [
                    {
                        match: `\\b(CALL)\\s+(${IDENT})`,
                        captures: {
                            1: { name: "keyword.control.easy" },
                            2: { name: "entity.name.function.easy" },
                        },
                    },
                    {
                        match: `\\b(REPEAT|REPENT)\\s+(${IDENT})`,
                        captures: {
                            1: { name: "keyword.control.easy" },
                            2: { name: "entity.name.label.easy" },
                        },
                    },
                    { name: "support.function.builtin.easy", match: `\\b(?:${alt(BUILTINS)})\\b` },
                    { name: "entity.name.function.easy", match: `\\b(?!(?:${alt(words)})\\b)${IDENT}(?=\\s*\\()` },
                ],
            },
            words: {
                patterns: [
                    { name: "storage.type.easy", match: `\\b(?:${alt(TYPES)})\\b` },
                    { name: "constant.language.boolean.easy", match: `\\b(?:${alt(CONSTANTS)})\\b` },
                    { name: "keyword.operator.word.easy", match: `\\b(?:${alt(OPERATOR_WORDS)})\\b` },
                    { name: "keyword.control.easy", match: `\\b(?:${alt(control)})\\b` },
                    { name: "variable.other.easy", match: `\\b${IDENT}\\b` },
                ],
            },
            operators: {
                patterns: [
                    { name: "keyword.operator.assignment.easy", match: ":=" },
                    { name: "keyword.operator.easy", match: "\\|\\||<>|<=|>=|[-+*/|&=<>]" },
                    { name: "punctuation.separator.easy", match: "[;,:.]" },
                ],
            },
        },
    };
}

const target = path.join(import.meta.dir, "syntaxes", "easy.tmLanguage.json");

if (import.meta.main) {
    const text = JSON.stringify(grammar(), null, 4) + "\n";
    if (process.argv.includes("--check")) {
        const current = fs.existsSync(target) ? fs.readFileSync(target, "utf8") : "";
        if (current !== text) {
            console.error(`${path.relative(process.cwd(), target)} is out of date; run: bun vscode/grammar.ts`);
            process.exit(1);
        }
    } else {
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, text);
    }
}
