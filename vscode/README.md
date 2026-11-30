# Easy for VS Code

Syntax highlighting and language support for **Easy**, the small Algol-family language from
Wetherell's *Etudes for Programmers* (1978), as compiled by
[`@begoon/easyc`](https://www.npmjs.com/package/@begoon/easyc).

- Keywords, types, builtin functions (`LENGTH`, `SUBSTR`, `FLOOR`, ...),
  labels and function names.
- Strings with `""` as an embedded quote, nested `/* */` comments, `//`
  comments and real literals such as `3.25e-4`, all lexed exactly as the
  compiler does.
- Comment toggling, bracket matching and auto-closing for `.easy` files.
- A language server built on the compiler itself:
  - compile errors as you type, on the offending token;
  - hover shows the declaration of variables, parameters, functions,
    procedures, types and builtins, resolved through nested scopes;
  - go to definition for the same.

Try the language in the browser at the
[Easy playground](https://demin.ws/easy/).

## Development

The grammar is generated from the compiler's own word lists, and the
language server bundles the compiler (`../easyc.ts`), so neither can drift
from it:

```sh
just vscode-grammar   # regenerate syntaxes/easy.tmLanguage.json
just test-vscode      # grammar agrees with the lexer; server agrees with the compiler
bun run build         # bundle src/ into out/extension.js and out/server.js
```

To try it, open `vscode/` in VS Code and press F5, or install a package:
`npx @vscode/vsce package --no-dependencies` and
`code --install-extension easy-lang-*.vsix`.

## Release

Set the next version in `vscode/package.json` and push it to `main`.
`just package-vscode` tests and packages it (the `.vsix` is attached to the
workflow run); `just release-vscode` publishes it to the Marketplace.

`.github/workflows/publish-vscode.yml` uses Marketplace trusted publishing:
under the `alexander-demin` publisher, authorize repository owner `begoon`,
repository `easy` and workflow `publish-vscode.yml`, with the environment
field empty.
