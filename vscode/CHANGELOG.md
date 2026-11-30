# Changelog

## 0.1.2

- New icon: the Easy logo, an E of three 1970s stripes (burnt orange,
  mustard, teal) on brown, with a matching Marketplace banner. The source
  is `images/icon.svg`.

## 0.1.1

- Real literals stop before a following operator: `1.5+2.0` is two numbers
  and a `+`, as the compiler now reads it (it used to swallow the operator).
- `TO` is a reserved word in the compiler and highlighted as one.
- Icon, screenshots and a full description for the Marketplace.

## 0.1.0

First release, replacing the separate `easy-vscode` and `easy-lsp`
extensions.

- Syntax highlighting generated from the compiler and checked against its
  lexer: `""` in strings, nested `/* */` comments, real literals, builtins,
  labels, function and type names.
- Language server built on the compiler: errors as you type, hover with
  declarations resolved through nested scopes, and go to definition.
