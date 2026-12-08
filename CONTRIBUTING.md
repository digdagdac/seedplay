# Contributing to SeedPlay

Thanks for your interest! SeedPlay is small and maintained part-time, so clear, focused
contributions get merged fastest. [한국어 안내](CONTRIBUTING.ko.md)

## Ways to help

- **Try it on your game** and tell us what broke or was confusing (an issue with your adapter's
  shape is very valuable, even without code).
- **Pick a starter task** from [docs/good-first-issues.md](docs/good-first-issues.md): personas,
  metrics, report tweaks, CLI conveniences, doctor hints, small example games.
- **Docs and translations** (README, protocol, Korean/English parity).
- **Bug fixes** with a failing test.

For anything larger than a starter task (new protocol fields, new CLI commands, MCP tools,
dependencies), please open an issue first so we can agree on the shape before you write code.

## Setup

```sh
git clone https://github.com/digdagdac/seedplay && cd seedplay
npm ci       # dev dependencies only: the official MCP SDK client (conformance test) and TypeScript (type check)
npm test     # node:test; about 15 s
node bin/seedplay.js doctor --project examples/toy-market
```

Node 22 or newer. Runtime code has **no dependencies** — please keep it that way (dev dependencies
for tests are fine when justified).

## Ground rules for code

- Plain ESM JavaScript with JSDoc; public API changes must update `types/*.d.ts`
  (`test/types.test.js` checks runtime exports against the declarations).
- **Every fix or feature comes with a test** in `test/`. Use the helpers in `test/helpers.js`
  (`counterProject`, `makeProject`) instead of touching real games.
- Determinism and safety are features: never add `Math.random`/`Date` to metrics or runners, never
  write outside `<project>/.seedplay/`, never let MCP change config, paths or commands.
- MCP tool result text must stay within the 18,000-byte JSON-escaped budget (under 20,000 bytes
  with the JSON-RPC wrapper; there is a test).
- Keep reports self-contained (no external requests from the HTML).
- Run `npm test` on your machine before opening a PR. CI runs Linux, macOS and Windows × Node 22/24.

## Pull requests

- One topic per PR; describe *why*, not only *what*. Link the issue.
- Fill in the PR template (tests, docs, breaking changes).
- **Sign off your commits** (`git commit -s`) to certify the
  [Developer Certificate of Origin](https://developercertificate.org/). There is no CLA.
- We aim to give a first response within 72 hours.

## AI-assisted contributions

Using AI tools is fine. You are responsible for the change: only submit code you understand and have
run, and say in the PR description which parts were AI-assisted. Large unreviewed generated PRs will
be closed.

## Security issues

Do not open public issues for vulnerabilities — see [SECURITY.md](SECURITY.md).

## Conduct

This project follows the [Code of Conduct](CODE_OF_CONDUCT.md).
