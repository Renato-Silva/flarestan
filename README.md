# Flarestan

Static analysis that understands Cloudflare Workers. It reads your code, its types and your
config together, and reports where they disagree. The config can be `cloudflare.config.ts` or a
Wrangler file.

Unofficial project, not affiliated with Cloudflare. It is new and built with the help of AI: check
what it reports before you act on it, and [open an issue](https://github.com/Renato-Silva/flarestan/issues)
when it is wrong.

```sh
npm install --save-dev flarestan
npx flarestan
```

```
src/index.ts:43:5  error  A Response is stored in the global "last". Its body can only be read by the request that made it: store the text or bytes instead  (shared-io-object)
wrangler.jsonc:12:6  warning  CACHE is in wrangler.jsonc, but the code never uses it  (unused-binding)
1 error, 1 warning
```

It needs Node 22.19 or newer, and a `tsconfig.json` that includes your Worker: next to the config,
referenced from there, or closer to the Worker's main file. To read the config, it uses what your
project already has: `cf` 1.0 or newer for `cloudflare.config.ts`, or Wrangler 4.80 or newer for
`wrangler.json`, `wrangler.jsonc` and `wrangler.toml`. It brings its own TypeScript 7 without touching
yours.

## Usage

```
flarestan [folder...] [options]

  -r, --rule <name>    Run only this rule. Can be repeated
      --format <name>  text (default) or json
      --strict         Fail on warnings too
  -m, --mode <name>    Also evaluate cloudflare.config.ts with this mode. Can be repeated
  -h, --help           Show this help
  -v, --version        Show the version
```

Flarestan never runs your Worker. Every rule reads the code, the types and the config, so it needs
no secrets, no network and no Cloudflare account.

### `cloudflare.config.ts`

This config is a program, so Flarestan runs it, like `cf` does. It still never runs your Worker. If
the config reads `process.env`, it needs the same variables here.

The config can depend on `ctx.mode`. Flarestan evaluates it without a mode, with `development`,
with `production` and as a preview, and a binding counts if any of them has it. Add modes of your own
with `--mode staging`.

If there is also a Wrangler file, it is ignored. If your `Env` is generated, generate it first:
`npx cf workers types`.

### In a pipeline

It is an ordinary command, so it works in any CI system, in a git hook or in an npm script. Install
your project's dependencies first: the types come from there.

```sh
npm ci
npx flarestan workers/* --strict
```

| Exit code | Meaning                                                                   |
| --------- | ------------------------------------------------------------------------- |
| 0         | passed                                                                    |
| 1         | problems found: errors, or also warnings with `--strict`                  |
| 2         | could not check, for example because no `tsconfig.json` has the main file |

If one of several folders cannot be checked, the others still are, and the exit code is 2.

`--format json` prints `{ errors, warnings, findings }`. Each finding has `rule`, `severity`,
`message`, `file`, `line` and `column`.

### Ignoring a finding

Put a comment on the line above it, with the rule and the reason:

```ts
// flarestan-ignore-next-line shared-promise -- settles without I/O
ready ??= load()
```

It also works in the config, with `//` or `#`. Separate several rules with commas. A
comment without a rule or a reason ignores nothing, and is reported as a warning (`ignore-comment`).
So is one that has nothing left to ignore.

## Rules

| Rule                                                | Reports                                                                     | Severity         |
| --------------------------------------------------- | --------------------------------------------------------------------------- | ---------------- |
| [`undeclared-binding`](#undeclared-binding)         | `env.X` in the code, but no `X` in the config                               | error or warning |
| [`unused-binding`](#unused-binding)                 | A binding in the config that the code never uses                            | warning          |
| [`missing-export`](#missing-export)                 | A handler or class that the config needs, but the main file does not export | error            |
| [`unchecked-main`](#unchecked-main)                 | A JavaScript main file that no `tsconfig.json` includes                     | warning          |
| [`secret-in-vars`](#secret-in-vars)                 | A password or key in a plain text var                                       | warning          |
| [`request-data-in-global`](#request-data-in-global) | Data from one request that other requests can read                          | error or warning |
| [`shared-io-object`](#shared-io-object)             | A `Response` or stream kept for other requests                              | error            |
| [`shared-promise`](#shared-promise)                 | A promise kept for other requests                                           | warning          |
| [`unfinished-work`](#unfinished-work)               | Work that is cut off when the response is sent                              | warning          |
| [`global-scope-io`](#global-scope-io)               | `fetch()`, timers or random values outside a handler                        | error            |
| [`immutable-headers`](#immutable-headers)           | Changes to headers that are read-only                                       | error            |
| [`sql-interpolation`](#sql-interpolation)           | Request data in the text of a SQL query                                     | error            |

### `undeclared-binding`

The code uses `env.X`, but nothing in the config creates `X`.

|                                    | `X: T`                        | `X?: T`                                  |
| ---------------------------------- | ----------------------------- | ---------------------------------------- |
| A plain value: text, numbers, JSON | warning: it could be a secret | nothing: the type says it can be missing |
| A binding: anything with methods   | error                         | warning                                  |

List your secrets in the config and the warning goes away:

```jsonc
"secrets": { "required": ["API_KEY"] } // wrangler.jsonc
```

```ts
env: {
  API_KEY: bindings.secret()
} // cloudflare.config.ts
```

Limits:

- `env` is recognised by the name of its type: `Env`, or anything ending in `Env`, such as `MapEnv`.
  In a Hono app, the type of `c.env` can have any name, or none.
- A binding counts as declared if any environment or mode has it, not only the one you deploy.
- Each missing binding is reported once, where it is first used.

### `missing-export`

The config points at something the main file doesn't export. Always an error.

| Config                         | Needs                                                                                   |
| ------------------------------ | --------------------------------------------------------------------------------------- |
| `triggers.crons`               | a `scheduled` handler on the default export                                             |
| `queues.consumers`             | a `queue` handler on the default export                                                 |
| `durable_objects`, `workflows` | an exported class with that `class_name`, unless `script_name` points to another Worker |

In `cloudflare.config.ts`, the same goes for `triggers` (scheduled, queue and email), for `exports`,
and for bindings to the Worker itself.

### `unchecked-main`

The main file is JavaScript that no `tsconfig.json` includes, so the other rules cannot look at it.
Always a warning. Include the file and set `"allowJs": true`. Build output, such as `dist/index.js`,
is not reported.

### `request-data-in-global`

Data from a request is stored in a module-level variable. One isolate serves many requests, so
another user's request can read it.

```ts
let user: User

export default {
  async fetch(request: Request) {
    user = await getUser(request) // error
  },
}
```

The same goes for `globalThis` and for static fields of a class. Adding to a module-level array or
`Set` is a warning. Entries stored under a key that comes from the request,
such as `cache.set(url.pathname, body)`, are not reported.

Limits: data is followed through local variables and into calls, but not through the parameters of
your own functions. In `save(await getUser(request))`, what `save` does with it is not checked.

### `shared-io-object`

A `Response` or `ReadableStream` is stored in a module-level variable. Its body belongs to the
request that made it, and reading it in another one throws. Store the text or the bytes instead.

### `shared-promise`

A promise is stored in a module-level variable, usually so that requests share the work. If the
request that started it ends first, the promise can never settle, and every request that awaits it
fails. Always a warning, because it only happens when a request ends early.

```ts
const job = load(key)
jobs.set(key, job)
ctx.waitUntil(job.catch(() => jobs.delete(key))) // keeps this request alive until it is done
```

### `unfinished-work`

Nothing waits for a promise, so what it does can be cut off when the response is sent: the log line or
the email never happens, and there is no error. Always a warning.

```ts
sendEmail(user) // warning
void sendEmail(user) // warning
sendEmail(user).catch(console.error) // warning
users.forEach(async (user) => sendEmail(user)) // warning

ctx.waitUntil(sendEmail(user)) // goes on after the response
```

Writing to a stream is fine, because that goes on while the response is sent. So is code in the class
of a Durable Object or Workflow.

Limits: a promise in a variable is not followed. A function outside the class that only a Durable
Object calls is reported too.

### `global-scope-io`

`fetch()`, timers, cryptographic random values, the cache, `Response.redirect()`, or a `Response`
with a body, outside a handler. The Worker does not start, or the promise always rejects.

Limits: functions are only checked if they are called on the spot, as in `(() => { ... })()`.

### `immutable-headers`

`headers.set()`, `append()` or `delete()` on the incoming request, or on a response from `fetch()`, a
binding, the cache or `Response.redirect()`. The types allow it, the runtime throws.

### `sql-interpolation`

Request data is put into the text of a D1 or Durable Object SQL query instead of being bound.
Numbers, fixed choices, lists of `?` and values checked against a fixed list are fine. Queries built
in steps are followed, with `+=`, `push()` and `join()`, and so is a function that returns an object
such as `{ sql, params }`. Other than that, it does not follow data through the parameters of your
own functions, like `request-data-in-global`.

### `secret-in-vars`

A var is named like a secret, or its value contains a password or private key. Always a warning.

### `unused-binding`

The config creates a binding, var or required secret that the code never mentions. Always a warning.
If only a dependency reads it, the warning is wrong.

## How it works

1. `src/config.ts` loads either kind of config into one shape, and `src/worker.ts` opens the project
   with TypeScript 7.
2. Each rule in `src/rules/` receives that `Worker` and returns findings.
3. `src/cli.ts` prints them.

## How the rules are tested

Each code rule has a fixture where the lines it has to report are marked `// BAD`, and every other
line has to stay quiet. `test/runtime.test.ts` runs small Workers in workerd, the real runtime, to
prove that what the rules call an error does fail.

## Working on it

```sh
npm install
npm test
npm run flarestan -- ../path/to/worker
```

## License

MIT
