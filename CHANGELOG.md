# Changelog

## 0.3.0

Added:

- `unfinished-work`: warns about a promise that nothing waits for, also with `void` or `.catch()`. The
  runtime cuts that work off when the response is sent. With `--strict`, this can make a pipeline fail
  that passed with 0.2.0.

## 0.2.0

These can make a pipeline fail that passed with 0.1.0:

- Exit with code 2 when the Worker's main file is in no `tsconfig.json`, or when there is nothing to
  check. 0.1.0 reported "0 errors" without having looked at the Worker.
- Find more problems:
  - `sql-interpolation` follows queries built in steps, with `+=`, `push()`, `join()`, `concat()` and
    conditionals.
  - `immutable-headers` follows headers kept in a variable.
  - `request-data-in-global`, `shared-io-object` and `shared-promise` see `Object.assign()`,
    destructuring, `Set.add()`, `globalThis` and static fields.
  - `global-scope-io` reports `Response.json()`, `Response.redirect()` and functions that are called
    on the spot.
  - `unchecked-main` is new: it warns about a JavaScript main file that no `tsconfig.json` includes.

Added:

- Support for `cloudflare.config.ts`, and `--mode` to evaluate it with modes of your own. If there is
  also a Wrangler file, that one is ignored.
- `// flarestan-ignore-next-line <rule> -- <reason>`, in the code and in the config.
- `--version`.

Changed:

- Find the Worker through the `references` in `tsconfig.json`, or in a `tsconfig.json` closer to the
  main file.
- When one of several folders cannot be checked, still report the others.
- `wrangler` and `cf` are optional peer dependencies. You need the one that reads your config.

Fixed:

- `sql-interpolation` no longer reports values that are looked up in, or checked against, a fixed
  list.
- `shared-io-object` and `shared-promise` no longer report a `WeakMap` with the request as its key.
- `global-scope-io` no longer reports `new Response(undefined)`.
- Findings in the config no longer point at a comment that mentions the same name.

## 0.1.0

First release.
