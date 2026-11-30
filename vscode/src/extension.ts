// VS Code client: starts the bundled language server (out/server.js) for
// Easy documents. Colouring comes from the TextMate grammar, not from here.

import * as path from "node:path";
import type { ExtensionContext } from "vscode";
import { LanguageClient, TransportKind, type ServerOptions } from "vscode-languageclient/node";

let client: LanguageClient | undefined;

export async function activate(context: ExtensionContext) {
    const module = context.asAbsolutePath(path.join("out", "server.js"));
    const server: ServerOptions = {
        run: { module, transport: TransportKind.ipc },
        debug: { module, transport: TransportKind.ipc, options: { execArgv: ["--nolazy", "--inspect=6009"] } },
    };
    client = new LanguageClient("easy", "Easy", server, { documentSelector: [{ language: "easy" }] });
    await client.start();
}

export function deactivate() {
    return client?.stop();
}
