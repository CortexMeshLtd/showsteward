# Testing

Tests sit next to the code they test, under each package's `src/`.

- `*.unit.test.ts`: no disk, network, child processes or real waiting. Fast.
- `*.int.test.ts`: uses a temporary folder, sockets or child processes.
- `*.e2e.test.ts`: starts the real app.

| Run | Command |
|---|---|
| Lint and formatting | `pnpm lint` |
| Type check and build | `pnpm build` |
| All unit tests | `pnpm test` |
| All integration tests | `pnpm test:int` |
| The app itself | `pnpm test:e2e` (build first) |
| One package | `pnpm test --project core` |
| One folder | `pnpm test --project core src/settings` |
| One file | `pnpm test packages/core/src/settings/store.unit.test.ts` |

Read how many tests ran: a mistyped path can look like a pass.

The integration tests start Electron. If they say its program isn't there, run `node apps/desktop/node_modules/electron/install.js` once.

## Rules

1. Test what the change is meant to do, not every function.
2. No snapshot tests of large objects, and no tests of other people's libraries.
3. One integration test for each real boundary (file system, socket, child process, keychain) is enough. The rest are unit tests with stand-ins.
4. Every part of the Core is made by a function that is given what it depends on (folder, clock, log, secret store), so it can be tested alone.
5. `packages/core` and `packages/protocol` never import Electron.
6. The Core's parts import each other only through their `index.ts`. Stand-ins for tests are in `testing.ts`, which only tests may import.
7. Tests never touch the real settings folder, and clean up after themselves.

`pnpm lint` checks 5 and 6.
