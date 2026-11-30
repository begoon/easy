// Easy language server: compiles each open document with the real compiler
// on every change and serves diagnostics, hover and go-to-definition.

import { TextDocument } from "vscode-languageserver-textdocument";
import {
    createConnection,
    DiagnosticSeverity,
    ProposedFeatures,
    TextDocuments,
    TextDocumentSyncKind,
} from "vscode-languageserver/node";
import { Analysis } from "./analysis";

const connection = createConnection(ProposedFeatures.all);
const documents = new TextDocuments(TextDocument);
const analyses = new Map<string, Analysis>();

const filename = (uri: string) => {
    try {
        return decodeURIComponent(new URL(uri).pathname.split("/").pop() || "source.easy");
    } catch {
        return "source.easy";
    }
};

connection.onInitialize(() => ({
    capabilities: {
        textDocumentSync: TextDocumentSyncKind.Full,
        hoverProvider: true,
        definitionProvider: true,
    },
}));

documents.onDidChangeContent(({ document }) => {
    const analysis = new Analysis(document.getText(), filename(document.uri));
    analyses.set(document.uri, analysis);
    connection.sendDiagnostics({
        uri: document.uri,
        diagnostics: analysis.problems.map((p) => ({
            range: p.range,
            message: p.message,
            severity: DiagnosticSeverity.Error,
            source: "easyc",
        })),
    });
});

documents.onDidClose(({ document }) => {
    analyses.delete(document.uri);
    connection.sendDiagnostics({ uri: document.uri, diagnostics: [] });
});

connection.onHover(({ textDocument, position }) => {
    const value = analyses.get(textDocument.uri)?.hover(position);
    return value ? { contents: { kind: "markdown", value } } : null;
});

connection.onDefinition(({ textDocument, position }) => {
    const range = analyses.get(textDocument.uri)?.definition(position);
    return range ? { uri: textDocument.uri, range } : null;
});

documents.listen(connection);
connection.listen();
