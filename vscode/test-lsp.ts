// Checks the language server against the compiler:
//   1. every tests/*/test.easy gets a diagnostic exactly when compileToC throws;
//   2. hover and go-to-definition on vscode/fixtures/lsp/hover.easy, scopes
//      and the first character of tokens included;
//   3. diagnostics land on the right token for lexer, parser and generator errors;
//   4. the bundled out/server.js answers over stdio like VS Code talks to it,
//      and out/extension.js exports activate/deactivate.
//
//   bun run build && bun test-lsp.ts

import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { compileToC } from "../easyc.ts";
import { Analysis, type Position } from "./src/analysis.ts";

const root = path.join(import.meta.dir, "..");
const fixtures = path.join(import.meta.dir, "fixtures", "lsp");
const read = (name: string) => fs.readFileSync(path.join(fixtures, name), "utf8");
let failures = 0;
const fail = (message: string) => {
    failures++;
    console.error(message);
};
const expect = (what: string, actual: unknown, expected: unknown) => {
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
        fail(`${what}:\n  expected ${JSON.stringify(expected)}\n  actual   ${JSON.stringify(actual)}`);
    }
};

// 1. Diagnostics agree with the compiler on the whole test corpus.
let programs = 0;
for (const dir of fs.readdirSync(path.join(root, "tests"))) {
    const file = path.join(root, "tests", dir, "test.easy");
    if (!fs.existsSync(file)) continue;
    const text = fs.readFileSync(file, "utf8");
    let compiles = true;
    try {
        compileToC(text, file);
    } catch {
        compiles = false;
    }
    const problems = new Analysis(text, file).problems;
    if (compiles !== (problems.length === 0)) fail(`tests/${dir}: compiler ${compiles ? "accepts" : "rejects"} it, server reports ${JSON.stringify(problems)}`);
    programs++;
}

// 2. Hover and definition. `at` finds the n-th occurrence of `word` on a
// line, so the fixture can change without renumbering columns.
const hover = new Analysis(read("hover.easy"));
const lines = read("hover.easy").split("\n");
const at = (line: string, word: string, nth = 0, offset = 0): Position => {
    const l = lines.findIndex((s) => s.includes(line));
    if (l < 0) throw new Error(`no line with ${line}`);
    let c = -1;
    for (let i = 0; i <= nth; i++) c = lines[l]!.indexOf(word, c + 1);
    return { line: l, character: c + offset };
};
const code = (s: string) => "```easy\n" + s + "\n```";

expect("hover.easy problems", hover.problems, []);
expect("global variable, first character", hover.hover(at("SET count := twice", "count")), code("DECLARE count INTEGER"));
expect("global variable, last character", hover.hover(at("SET count := twice", "count", 0, 4)), code("DECLARE count INTEGER"));
expect("past the end of a token", hover.hover(at("SET count := twice", "count", 0, 5)), null);
expect("shadowed in a function", hover.hover(at('SET count := "local"', "count")), code("DECLARE count STRING"));
expect("parameter", hover.hover(at("RETURN value", "value")), code("DECLARE value INTEGER"));
expect("function", hover.hover(at("SET count := twice", "twice")), code("FUNCTION twice(value INTEGER) INTEGER"));
expect("builtin", hover.hover(at("SET count := twice", "FLOOR")), code("FUNCTION FLOOR INTEGER") + "\nbuiltin function");
expect("procedure", hover.hover(at("CALL show", "show")), code("PROCEDURE show(text STRING)"));
expect("user type variable", hover.hover(at("SET p.x", "p")), code("DECLARE p Point"));
expect("array", hover.hover(at("SET grid", "grid")), code("DECLARE grid ARRAY [1:3] OF REAL"));
expect(
    "type name",
    hover.hover(at("DECLARE p Point", "Point")),
    code("TYPE Point IS STRUCTURE FIELD x IS INTEGER, FIELD y IS REAL END STRUCTURE"),
);
expect("keyword has no hover", hover.hover(at("SET count := twice", "SET")), null);

expect("definition of a global", hover.definition(at("OUTPUT count", "count")), {
    start: at("DECLARE count INTEGER", "count"),
    end: at("DECLARE count INTEGER", "count", 0, 5),
});
expect("definition of a shadowing local", hover.definition(at('SET count := "local"', "count")), {
    start: at("DECLARE count STRING", "count"),
    end: at("DECLARE count STRING", "count", 0, 5),
});
expect("definition of a function", hover.definition(at("SET count := twice", "twice")), {
    start: at("FUNCTION twice", "twice"),
    end: at("FUNCTION twice", "twice", 0, 5),
});
expect("definition of a procedure", hover.definition(at("CALL show", "show")), {
    start: at("PROCEDURE show", "show"),
    end: at("PROCEDURE show", "show", 0, 4),
});
expect("definition of a type", hover.definition(at("DECLARE p Point", "Point")), {
    start: at("TYPE Point", "Point"),
    end: at("TYPE Point", "Point", 0, 5),
});
expect("builtin has no definition", hover.definition(at("SET count := twice", "FLOOR")), null);

// 3. Diagnostics point at the offending token.
const range = (line: number, from: number, to: number) => ({ start: { line, character: from }, end: { line, character: to } });
expect("generator error", new Analysis(read("undefined.easy")).problems, [
    { range: range(3, 6, 13), message: "undefined variable 'missing' in scope 'PROGRAM:Broken'" },
]);
expect("parser error", new Analysis(read("syntax.easy")).problems, [
    { range: range(2, 11, 12), message: "expected an identifier or INTEGER/REAL/BOOLEAN/STRING literal or '+', '-', '(', 'TRUE/FALSE'" },
]);
expect("lexer error", new Analysis(read("lexer.easy")).problems, [{ range: range(1, 9, 10), message: "unterminated string" }]);

// 4. The bundled server over stdio, as VS Code runs it.
async function server() {
    const out = path.join(import.meta.dir, "out");
    const child = spawn("node", [path.join(out, "server.js"), "--stdio"], { stdio: ["pipe", "pipe", "inherit"] });
    let buffer = Buffer.alloc(0);
    const waiting: { test: (m: any) => boolean; resolve: (m: any) => void }[] = [];
    child.stdout.on("data", (chunk: Buffer) => {
        buffer = Buffer.concat([buffer, chunk]);
        while (true) {
            const sep = buffer.indexOf("\r\n\r\n");
            if (sep < 0) return;
            const length = Number(/Content-Length: (\d+)/i.exec(buffer.subarray(0, sep).toString())![1]);
            if (buffer.length < sep + 4 + length) return;
            const message = JSON.parse(buffer.subarray(sep + 4, sep + 4 + length).toString());
            buffer = buffer.subarray(sep + 4 + length);
            const i = waiting.findIndex((w) => w.test(message));
            if (i >= 0) waiting.splice(i, 1)[0]!.resolve(message);
        }
    });
    const send = (message: object) => {
        const body = Buffer.from(JSON.stringify({ jsonrpc: "2.0", ...message }));
        child.stdin.write(`Content-Length: ${body.length}\r\n\r\n`);
        child.stdin.write(body);
    };
    const receive = (test: (m: any) => boolean) =>
        Promise.race([
            new Promise<any>((resolve) => waiting.push({ test, resolve })),
            new Promise<any>((_, reject) => setTimeout(() => reject(new Error("server timed out")), 10000)),
        ]);
    const request = (id: number, method: string, params: object) => {
        send({ id, method, params });
        return receive((m) => m.id === id);
    };
    const open = (uri: string, text: string) =>
        send({ method: "textDocument/didOpen", params: { textDocument: { uri, languageId: "easy", version: 1, text } } });

    try {
        const init = await request(1, "initialize", { processId: null, rootUri: null, capabilities: {} });
        expect("server capabilities", [init.result.capabilities.hoverProvider, init.result.capabilities.definitionProvider], [true, true]);
        send({ method: "initialized", params: {} });

        const broken = "file:///tmp/broken.easy";
        const diagnostics = receive((m) => m.method === "textDocument/publishDiagnostics" && m.params.uri === broken);
        open(broken, read("undefined.easy"));
        const published = (await diagnostics).params.diagnostics;
        expect("published diagnostics", published.map((d: any) => [d.range, d.severity, d.source]), [[range(3, 6, 13), 1, "easyc"]]);

        const good = "file:///tmp/hover.easy";
        const clean = receive((m) => m.method === "textDocument/publishDiagnostics" && m.params.uri === good);
        open(good, read("hover.easy"));
        expect("no diagnostics for a valid program", (await clean).params.diagnostics, []);
        const h = await request(2, "textDocument/hover", { textDocument: { uri: good }, position: at("CALL show", "show") });
        expect("hover over stdio", h.result?.contents, { kind: "markdown", value: code("PROCEDURE show(text STRING)") });
        const d = await request(3, "textDocument/definition", { textDocument: { uri: good }, position: at("CALL show", "show") });
        expect("definition over stdio", d.result, { uri: good, range: hover.definition(at("CALL show", "show")) });

        await request(4, "shutdown", {});
        send({ method: "exit" });
    } finally {
        setTimeout(() => child.kill(), 1000).unref();
    }

    // out/extension.js must load in VS Code's CommonJS host (Node) and
    // export the activation hooks; `vscode` only exists there, so stub it.
    // Run under node: bun's require ignores Module._load.
    const probe = [
        "const Module = require('node:module');",
        "const load = Module._load;",
        // vscode-languageclient subclasses vscode classes at load time.
        "const vscode = new Proxy({}, { get: () => class {} });",
        "Module._load = function (r, ...a) { return r === 'vscode' ? vscode : load.call(this, r, ...a); };",
        "const e = require(process.argv[1]);",
        "console.log(typeof e.activate, typeof e.deactivate);",
    ].join("\n");
    const exports = await new Promise<string>((resolve) => {
        const p = spawn("node", ["-e", probe, path.join(out, "extension.js")], { stdio: ["ignore", "pipe", "inherit"] });
        let text = "";
        p.stdout.on("data", (c) => (text += c));
        p.on("close", () => resolve(text.trim()));
    });
    expect("extension exports", exports, "function function");
}

try {
    await server();
} catch (e) {
    fail(`server: ${e instanceof Error ? e.message : e}`);
}

console.log(`lsp: ${programs} programs, ${failures ? `${failures} failure(s)` : "all checks passed"}`);
if (failures) process.exit(1);
