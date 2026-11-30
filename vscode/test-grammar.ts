// Cross-checks the TextMate grammar against the compiler's lexer. Every
// tests/*/test.easy and vscode/fixtures/*.easy is tokenised by both, and
// each character must get a scope that agrees with the lexer:
//   KEYWORD (and REPEAT/REPENT/TO) -> keyword / storage.type / constant.language
//   IDENT                        -> not keyword, string, comment or number
//   INTEGER / REAL               -> constant.numeric over the whole token
//   STRING                       -> string over the whole literal, quotes included
//   SYMBOL                       -> not string, comment or number
//   anything else not blank      -> comment
//
//   bun vscode/test-grammar.ts

import * as fs from "node:fs";
import { createRequire } from "node:module";
import * as path from "node:path";
import * as oniguruma from "vscode-oniguruma";
import * as vsctm from "vscode-textmate";
import { Compiler, CONTEXTUAL_KEYWORDS, InputText, STATEMENTS, type Token } from "../easyc.ts";
import { grammar as generate } from "./grammar.ts";

const root = path.join(import.meta.dir, "..");
const require = createRequire(import.meta.url);

const wasm = fs.readFileSync(require.resolve("vscode-oniguruma/release/onig.wasm"));
await oniguruma.loadWASM(wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength));

const grammarPath = path.join(import.meta.dir, "syntaxes", "easy.tmLanguage.json");
const grammarText = fs.readFileSync(grammarPath, "utf8");
if (grammarText !== JSON.stringify(generate(), null, 4) + "\n") {
    console.error("syntaxes/easy.tmLanguage.json is out of date; run: bun vscode/grammar.ts");
    process.exit(1);
}

const registry = new vsctm.Registry({
    onigLib: Promise.resolve({
        createOnigScanner: (patterns: string[]) => new oniguruma.OnigScanner(patterns),
        createOnigString: (s: string) => new oniguruma.OnigString(s),
    }),
    loadGrammar: async () => vsctm.parseRawGrammar(grammarText, grammarPath),
});
const grammar = (await registry.loadGrammar("source.easy"))!;

// scopes[line][column] = scope names of that character (both 0-based).
function colour(text: string): string[][][] {
    let stack = vsctm.INITIAL;
    return text.split("\n").map((line) => {
        const result = grammar.tokenizeLine(line, stack);
        stack = result.ruleStack;
        const scopes: string[][] = [];
        for (const t of result.tokens) {
            for (let i = t.startIndex; i < Math.min(t.endIndex, line.length); i++) scopes[i] = t.scopes;
        }
        return scopes;
    });
}

function lex(text: string, filename: string): Token[] {
    const compiler = new Compiler(new InputText({ text, filename }));
    try {
        compiler.compile();
    } catch {
        // Parse errors are fine: the tokens are already in the context.
    }
    if (!compiler.context.tokens.length && text.trim()) throw new Error(`${filename}: the lexer failed`);
    return compiler.context.tokens;
}

// Length in the source of the string literal starting at `i` (quotes and
// doubled quotes included; the token's value has them collapsed).
function stringLength(line: string, i: number): number {
    let j = i + 1;
    while (j < line.length) {
        if (line[j] === '"') {
            if (line[j + 1] === '"') j += 2;
            else return j + 1 - i;
        } else j++;
    }
    return line.length - i;
}

const has = (scopes: string[] | undefined, prefix: string) => (scopes ?? []).some((s) => s.startsWith(prefix));
const KEYWORDISH = ["keyword.", "storage.type.", "constant.language."];

function check(file: string): string[] {
    const text = fs.readFileSync(file, "utf8");
    const lines = text.split("\n");
    const scopes = colour(text);
    const covered = lines.map(() => new Set<number>());
    const errors: string[] = [];
    const where = (line: number, col: number) => `${path.relative(root, file)}:${line + 1}:${col + 1}`;

    for (const token of lex(text, file)) {
        const line = token.line - 1;
        const col = token.character - 1;
        const source = lines[line]!;
        const length = token.type === "STRING" ? stringLength(source, col) : token.value.length;
        for (let i = col; i < col + length; i++) covered[line]!.add(i);
        for (let i = col; i < col + length; i++) {
            const s = scopes[line]![i];
            const keyword = KEYWORDISH.some((p) => has(s, p));
            const plain = !has(s, "string.") && !has(s, "comment.") && !has(s, "constant.numeric.");
            let want = "";
            if (token.type === "KEYWORD" || (token.type === "IDENT" && (STATEMENTS.has(token.value) || CONTEXTUAL_KEYWORDS.has(token.value)))) {
                if (!keyword) want = "a keyword";
            } else if (token.type === "IDENT") {
                if (keyword || !plain) want = "an identifier";
            } else if (token.type === "INTEGER" || token.type === "REAL") {
                if (!has(s, "constant.numeric.")) want = "a number";
            } else if (token.type === "STRING") {
                if (!has(s, "string.")) want = "a string";
            } else if (!plain) want = "an operator";
            if (want) {
                errors.push(`${where(line, i)} ${token.type} '${token.value}' should be ${want}, got [${(s ?? []).join(" ")}]`);
                break;
            }
        }
    }
    lines.forEach((source, line) => {
        for (let i = 0; i < source.length; i++) {
            if (covered[line]!.has(i) || /\s/.test(source[i]!)) continue;
            if (!has(scopes[line]![i], "comment.")) {
                errors.push(`${where(line, i)} '${source[i]}' is a comment to the lexer, got [${(scopes[line]![i] ?? []).join(" ")}]`);
                break;
            }
        }
    });
    return errors;
}

const files = [
    ...fs
        .readdirSync(path.join(root, "tests"))
        .map((d) => path.join(root, "tests", d, "test.easy"))
        .filter((f) => fs.existsSync(f)),
    ...fs
        .readdirSync(path.join(import.meta.dir, "fixtures"))
        .filter((f) => f.endsWith(".easy"))
        .map((f) => path.join(import.meta.dir, "fixtures", f)),
].sort();

let failed = 0;
for (const file of files) {
    const errors = check(file);
    if (errors.length) {
        failed++;
        console.error(errors.slice(0, 10).join("\n"));
        if (errors.length > 10) console.error(`... ${errors.length - 10} more in ${path.relative(root, file)}`);
    }
}
console.log(`grammar: ${files.length - failed}/${files.length} files agree with the lexer`);
if (failed) process.exit(1);
