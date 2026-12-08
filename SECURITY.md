# Security policy

## Supported versions

SeedPlay is pre-1.0. Security fixes go into the latest release on `main` only.

## Trust model (read this first)

SeedPlay **executes your project's code** — the adapter, scripted policies and game rules — with your
permissions, like `npm test`. Running SeedPlay on a malicious repository runs malicious code; that is
expected behavior, not a vulnerability. Do not run SeedPlay on untrusted repositories or fork PRs
outside a throwaway container/VM without secrets.

`worker_threads` are used for parallelism and to stop hung code; they are **not a sandbox**.

## What counts as a vulnerability

Examples we want to hear about:

- Writing, creating or reading files outside the project root, or writing outside
  `<project>/.seedplay/` (path traversal, symlink/junction escapes, races in containment checks).
- Anything reachable **over MCP** that changes config, paths, commands, or runs code that is not
  the project's registered adapter/policies; schema-validation bypasses for params or scenarios.
- MCP tool results that can inject instructions outside the data fields, or exceed the documented
  tool-result size limits in a way that breaks clients.
- Denial of service that defeats the documented limits (episode timeouts, session caps, response
  size caps).
- Malicious result JSON or report input (`compare`, `report`) that executes script in the generated
  HTML report.

## How to report

Please **do not open a public issue**. Use GitHub Private Vulnerability Reporting: **Security →
Report a vulnerability** on this repository.

Include the SeedPlay commit, Node version, OS, and a minimal reproduction (a project folder or test
case).

We aim to acknowledge within 72 hours and to agree on a fix and disclosure timeline with you. Credit
is given in the release notes unless you prefer otherwise.
