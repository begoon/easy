# easy — compiler notes for Claude

An educational compiler for **Easy**, a small Algol/PL-family language from
Wetherell's *Etudes for Programmers* (1978). Written in TypeScript, emits C,
which Clang/GCC then compiles to a native binary. The `runtime.c` file is the
bare-minimum runtime.

Published on npm as **`@begoon/easyc`** and **`@easyc/cc`** (same build, two
names; unscoped `easyc`/`easylc`/`easylang` were all rejected by npm's
name-similarity filter). The bundled CLI is invoked as `easyc` (or
`npx @begoon/easyc`, `npx @easyc/cc`).

## Layout

- `easyc.ts` — single-file compiler (lexer + recursive-descent parser + tree-
  walking C emitter). Entry is `run(argv)` for the CLI; `compileToC(source,
  filename)` is the pure function used by the playground.
- `peg.ts` + `easy.peg` — experimental PEG parser, run as a cross-check by
  `test.ts` but not used for codegen.
- `runtime.c` — ~300 lines of C runtime (`STR`, `ARRAY`, `$concat`, `$output`,
  `$index`, reference-counted strings/arrays and ownership guards).
- `test.ts` — parallel golden-file test harness over `tests/*/`.
- `tests/<name>/test.easy` — source; `tests/<name>/x/*.*` — goldens
  (`test.c`, `test.output`, optional `test.tokens`, `test.json`, `test.s`,
  `test.peg.json`, `test.input`).
- `docs/` — browser playground (static files + bundled `playground.js`).
- `docs/examples/*.easy` — mirror of every `tests/*/test.easy`, fetched at
  runtime by the playground.
- `dist/easyc.js` — bundled node CLI (published to npm). Not committed;
  built by `bun run build`.

## Common commands

- `just` / `just test-compiler` — full test suite (compile + run + golden diff).
- `just quick` — compile-only, skips running the produced binaries.
- `just update` — refresh goldens (`UPDATE=1`).
- `just run NAME` — compile and execute `tests/NAME/test.easy`.
- `just test-docker` — Linux/MSAN container run.
- `just playground` — build the bundle and serve `docs/` on
  `http://localhost:8000`.
- `just test-wasm [NAME...]` — golden tests through the playground's
  in-Wasm clang + WASI shim (`bun install` first; `string_alloc` only
  when named, its 160 MB static array takes ~2 min to compile).
- `bun run build:playground` — rebuild `docs/playground.js`,
  `docs/compile-worker.js` and `docs/run-worker.js` (all committed;
  Pages serves `docs/` as-is).
- `bun run build` — bundle `easyc.ts` to `dist/easyc.js` for the npm CLI.
- `just release` — from a clean `main`: compile-only tests, `npm version
  patch`, commit `chore: bump npm release to X.Y.Z`, tag `vX.Y.Z`, push.
  The tag runs `.github/workflows/publish.yml`: a `check` job (tag equals
  `package.json` version, tag is on `main`, full `bun run test.ts`), then
  an `npm` job (a matrix over `@begoon/easyc` and `@easyc/cc`; it runs
  `npm pkg set name=...` before publishing, `package.json` keeps
  `@begoon/easyc`) in the `npm` GitHub environment that uploads through npm
  trusted publishing (GitHub OIDC, no token; provenance attached). Actions
  in both workflows are pinned to commit SHAs. Each package's
  npmjs.com trusted publisher names `begoon/easy` + `publish.yml`, so
  renaming the workflow breaks publishing. `--access public` stays because
  scoped packages default to private.
- Releases go **live directly**: the trusted publishers (`npm trust list
  @begoon/easyc`, `npm trust list @easyc/cc`) allows both `publish` and `stage publish`, with no
  environment set, and the workflow runs `npm publish`. A green run means
  the version is on npm (`npm view @begoon/easyc version --prefer-online`).
  To hold releases for 2FA approval instead, switch the workflow to
  `npm stage publish` (npm answers 202 and the version waits on
  npmjs.com); OIDC cannot approve.

## Playground architecture

- `docs/playground.ts` imports `compileToC` from `../easyc.ts` directly.
  `bun build --target=browser` bundles both into `docs/playground.js`.
- `easyc.ts` still imports `node:fs` / `node:path` / `node:process` /
  `node:child_process`; those only fire inside `run()`, so the browser bundle
  loads cleanly (bun stubs them). Do not add top-level code that actually
  calls into those modules.
- `docs/examples.js` is a plain `<script>` loaded at runtime — editing the
  example list does **not** require rebuilding the bundle. Example source
  files live in `docs/examples/` and are fetched on demand.
- Tabs, theme, and filename are persisted in `localStorage` under
  `easy-playground:*` keys.
- **C-pane syntax highlighting**: `highlightC()` in `playground.ts` tokenises
  with a single regex; `.hl-*` CSS classes (keyword / type / string / number
  / comment / preproc) are defined globally so the source-browser modal
  reuses them. Output is HTML-escaped before wrapping — never change that
  without rechecking how `#include <…>` and string contents render.
- **Run**: `docs/run.ts` drives two module workers. `compile-worker.ts`
  imports YoWASP Clang from jsDelivr (version + flags pinned in
  `docs/toolchain.ts`; keep in sync with the `@yowasp/clang`
  devDependency — `test-wasm.ts` checks) and compiles C + inlined
  `runtime.c` to WASI wasm. It prefetches resources itself because
  `commands.clang()` drops `fetchProgress` on its internal `clang -###`
  call. `run-worker.ts` executes via `docs/wasi-run.ts` (shared with
  `test-wasm.ts`); stop = `worker.terminate()`. Per-tab stdin lives in
  the tab state; examples with a `test.input` list `input:` in
  `docs/examples.js` and ship `docs/examples/<name>.input`.
- **Easy highlighting**: `docs/highlight-easy.ts` draws into a `<pre>`
  behind the transparent `#source` textarea; both must share font,
  padding and `white-space`. Keywords and builtins come from `easyc.ts`'s
  exported `KEYWORDS`, `STATEMENTS` and `BUILTINS`.
- **Runtime source modal**: the first-line `#include "runtime.c"` in the
  C pane is rendered as a clickable `.hl-include` span with
  `data-runtime-link`. Click delegation on `#c-output` opens `#source-modal`
  which lazy-fetches `docs/runtime.c` (copied there by `build:playground`)
  and renders it with the same highlighter. Esc and backdrop-click close.

## VS Code extension (`vscode/`)

- VS Code Marketplace id `alexander-demin.easy-lang`
  (replaces the separate `easy-vscode` and `easy-lsp` repos). It has its own
  `package.json` and `bun.lock`; it is not part of the npm package.
- `vscode/grammar.ts` generates `syntaxes/easy.tmLanguage.json` from
  `easyc.ts`'s exported `KEYWORDS`, `STATEMENTS` and `BUILTINS`; its
  lexical rules mirror `Lexer` (`""` in strings, nested `/* */`,
  `Lexer.number()`). Never edit the JSON by hand: run
  `just vscode-grammar`.
- `just test-vscode` (in CI) fails if the grammar is stale, and colours every
  `tests/*/test.easy` plus `vscode/fixtures/*.easy` with vscode-textmate,
  checking each character's scope against the compiler's tokens.
- Language server: `vscode/src/server.ts` (vscode-languageserver) runs
  `src/analysis.ts`, which calls `generateC(compiler)` on each change and
  derives diagnostics (first compiler error, located via `ParseError.token`
  or the `file:line:col` in the message), hover and go-to-definition.
  Names resolve through `Token.scope`, which `Parser.eat/accept` records.
  `src/extension.ts` is the client. `bun run build` bundles both into
  `out/` (CJS, `vscode` external, no identifier minification: `easyType()`
  relies on class names). `test-lsp.ts` checks the corpus, hover/definition
  on `fixtures/lsp/hover.easy`, error ranges, and the bundled server over stdio.
- Publishing: `.github/workflows/publish-vscode.yml`, run by hand on `main`
  (`just package-vscode` = dry run with the `.vsix` as an artifact,
  `just release-vscode` = publish). `vsce publish --oidc` uses Marketplace
  trusted publishing; the `alexander-demin` publisher authorizes
  `begoon/easy` + `publish-vscode.yml` (environment empty), so renaming the
  workflow breaks publishing. The version comes from `vscode/package.json`,
  independent of the npm version.
- When adding a keyword or builtin, update
  those exports in `easyc.ts`; the playground (`docs/highlight-easy.ts`) and
  the grammar both read them.

## Conventions that matter

- Value semantics everywhere — structs, strings, fixed-size arrays are
  deep-copied on assignment, argument pass, and return. **Dynamic arrays
  (size unknown at compile time) are the one exception**: shallow-copied,
  called out in the README.
- Strings use immutable reference-counted storage. Generated ownership guards
  release locals and temporaries on scope exit; `$exit` drains active guards.
  Dynamic arrays share reference-counted backing storage. `bun test-ownership.ts`
  checks reclamation and bounded memory with ASan/UBSan at O0/O2.
- Test goldens live in `tests/<name>/x/`; `.gitignore` keeps the sibling
  `tests/<name>/*.c|*.s|*.tokens|...` build artifacts out of git but
  whitelists the `x/` directory.
- `EXTERNAL` / `NAME` / multiple `PROGRAM` segments are parsed but not
  semantically supported — see the README.

## Before editing `easyc.ts`

- The file is ~2300 lines and single-module by intent (pedagogical). If you
  add exports for external consumers (e.g., the playground), keep the
  top-level import set node-only; defer anything browser-hostile into
  `run()`.
- Node-only imports must be namespace-form (`import * as url from "node:url"`),
  not named-form. Bun's browser polyfills expose a `*` namespace but not
  every named export — `import { fileURLToPath } from "node:url"` broke the
  browser bundle and had to be rewritten as `import * as url from "node:url"`.
- The parser throws on the first error (`ParseError`). Don't silently swallow
  them — the playground relies on their `toString()` formatting.

## CLI runtime.c handling

- Emitted C starts with `#include "runtime.c"`. The CLI auto-copies the
  packaged `runtime.c` next to the output `.c` so `cc out.c` works after
  `npx @begoon/easyc foo.easy`. `findPackagedRuntime()` tries both
  `<dirname(import.meta.url)>/runtime.c` (in-tree) and
  `<dirname>/../runtime.c` (bundled at `dist/easyc.js`).
- Self-copy is skipped via `realpathSync` equality — important for in-tree
  runs at the repo root where source and destination are the same file.
- `--no-runtime` skips the copy. `test.ts` passes it so test dirs stay free
  of generated `runtime.c` artifacts.
