// Editor features over one Easy document, computed by the real compiler
// (../../easyc.ts): diagnostics, hover and go-to-definition. Positions are
// LSP-style, 0-based; compiler tokens are 1-based.

import { Compiler, CompilerError, GenerateError, generateC, InputText, ParseError, type Token } from "../../easyc.ts";

export type Position = { line: number; character: number };
export type Range = { start: Position; end: Position };
export type Problem = { range: Range; message: string };

type Context = Compiler["context"];
type Symbol = { kind: string; name: string; type?: any; arguments?: any[]; token?: Token };

export class Analysis {
    readonly lines: string[];
    readonly context: Context;
    readonly problems: Problem[] = [];

    constructor(text: string, filename = "source.easy") {
        this.lines = text.split(/\r?\n/);
        const compiler = new Compiler(new InputText({ text, filename }));
        this.context = compiler.context;
        try {
            generateC(compiler);
        } catch (e) {
            this.problems.push(this.problem(e));
        }
    }

    get tokens(): Token[] {
        return this.context.tokens;
    }

    // The compiler stops at its first error, so there is at most one.
    private problem(e: unknown): Problem {
        const error = e instanceof Error ? e : new Error(String(e));
        let message = error.message
            .replace(/^compiler error: /, "")
            .replace(/ at <[^>]*>$/, "")
            .replace(/ at \S*:\d+:\d+$/, "");
        if (!(e instanceof CompilerError || e instanceof GenerateError)) message = `internal compiler error: ${message}`;
        if (e instanceof ParseError && e.token) return { range: this.range(e.token), message };
        const at = [...error.message.matchAll(/:(\d+):(\d+)/g)].pop();
        if (at) {
            const position = { line: Number(at[1]) - 1, character: Number(at[2]) - 1 };
            const token = this.tokenAt(position);
            return { range: token ? this.range(token) : { start: position, end: { ...position, character: position.character + 1 } }, message };
        }
        return { range: { start: { line: 0, character: 0 }, end: { line: 0, character: this.lines[0]?.length ?? 0 } }, message };
    }

    // Source length of a token; a string token's value has its quotes
    // removed and "" collapsed.
    private length(token: Token): number {
        if (token.type !== "STRING") return Math.max(token.value.length, 1);
        const line = this.lines[token.line - 1] ?? "";
        let j = token.character;
        while (j < line.length) {
            if (line[j] === '"') {
                if (line[j + 1] === '"') j += 2;
                else return j + 2 - token.character;
            } else j++;
        }
        return line.length - token.character + 1;
    }

    range(token: Token): Range {
        const start = { line: token.line - 1, character: token.character - 1 };
        return { start, end: { line: start.line, character: start.character + this.length(token) } };
    }

    tokenAt({ line, character }: Position): Token | undefined {
        return this.tokens.find((t) => {
            const { start, end } = this.range(t);
            return start.line === line && start.character <= character && character < end.character;
        });
    }

    // What an identifier token names, resolved through the scope the
    // parser consumed it in, innermost first (as find_existing_variable).
    resolve(token: Token): Symbol | undefined {
        if (token.type !== "IDENT") return undefined;
        const name = token.value;
        const variables = this.context.variables;
        const parts = (token.scope ?? "@").split(".");
        while (parts.length) {
            const variable = variables[parts.join(".") + "|" + name];
            if (variable) return { kind: "variable", name, type: variable.type, token: variable.token };
            parts.pop();
        }
        const fn = this.context.functions[name] as any;
        if (fn?.segment) return { kind: "function", name, type: fn.type, arguments: fn.arguments, token: this.nameAfter(fn.token) };
        if (fn) return { kind: "builtin", name, type: fn.type };
        const procedure = this.context.procedures[name] as any;
        if (procedure) return { kind: "procedure", name, arguments: procedure.arguments, token: this.nameAfter(procedure.token) };
        const type = this.context.types[name];
        if (type && !/^(INTEGER|REAL|BOOLEAN|STRING)$/.test(name)) {
            const at = this.tokens.findIndex((t, i) => t.value === "TYPE" && this.tokens[i + 1]?.value === name);
            return { kind: "type", name, type, token: this.tokens[at + 1] };
        }
        return undefined;
    }

    // FUNCTION/PROCEDURE nodes keep their keyword token; the name follows it.
    private nameAfter(token: Token): Token | undefined {
        const i = this.tokens.indexOf(token);
        return i >= 0 ? this.tokens[i + 1] : undefined;
    }

    hover(position: Position): string | null {
        const token = this.tokenAt(position);
        const symbol = token && this.resolve(token);
        if (!symbol) return null;
        const args = (list: any[] = []) => (list.length ? `(${list.map((a) => `${a.name} ${easyType(a.type)}`).join(", ")})` : "");
        let code: string;
        switch (symbol.kind) {
            case "variable":
                code = `DECLARE ${symbol.name} ${easyType(symbol.type)}`;
                break;
            case "function":
                code = `FUNCTION ${symbol.name}${args(symbol.arguments)} ${easyType(symbol.type)}`;
                break;
            case "builtin":
                return "```easy\nFUNCTION " + symbol.name + " " + easyType(symbol.type) + "\n```\nbuiltin function";
            case "procedure":
                code = `PROCEDURE ${symbol.name}${args(symbol.arguments)}`;
                break;
            default:
                code = `TYPE ${symbol.name} IS ${easyType(symbol.type)}`;
        }
        return "```easy\n" + code + "\n```";
    }

    definition(position: Position): Range | null {
        const token = this.tokenAt(position);
        const target = token && this.resolve(token)?.token;
        return target ? this.range(target) : null;
    }
}

// Easy spelling of a compiler type. The server bundle keeps class names
// (no identifier minification), which this relies on.
export function easyType(type: any): string {
    switch (type?.constructor?.name) {
        case "IntegerType":
            return "INTEGER";
        case "RealType":
            return "REAL";
        case "BooleanType":
            return "BOOLEAN";
        case "StringType":
            return "STRING";
        case "AliasType":
            return type.reference_name;
        case "ArrayType":
            // Constant bounds are IntegerLiterals; dynamic ones are expressions.
            return type.dynamic
                ? `ARRAY OF ${easyType(type.type)}`
                : `ARRAY [${type.lo.value}:${type.hi.value}] OF ${easyType(type.type)}`;
        case "StructType":
            return `STRUCTURE ${type.fields.map((f: any) => `FIELD ${f.name} IS ${easyType(f.type)}`).join(", ")} END STRUCTURE`;
        default:
            return "?";
    }
}
