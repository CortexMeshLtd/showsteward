# Testing

A test says, in plain words, something ShowSteward does for a streamer, and it gives the same answer every time it runs.

## The rules

1. **Say what the app should do first.** See the test fail for the reason you expect, then make it pass.
2. **Test at the lowest level that can show it.** Start the whole app only for what needs the whole app.
3. **Wait for what you mean,** such as a promise, an event or words on the page. Never a fixed wait, a longer limit or a retry.
4. **Time is pretend.** The Core's parts are given their clock and schedule, so a test can move them.
5. **A test that fails now and then is a fault,** in the app or in the test. Find out which, and make it fail on purpose before fixing it.
6. **Look at the result from outside,** and exactly: what the viewer sees or what was sent. "Something changed" is not a result.
7. **Each test stands alone,** in any order, in a temporary folder, and leaves nothing running.
8. **A stand-in behaves like the real service,** slowness and refusals included. None is ever in the app itself.

## Running them

| Run | Command |
|---|---|
| Lint and formatting | `pnpm lint` |
| Type check and build | `pnpm build` |
| Unit tests: no disk, network or programs | `pnpm test` |
| Integration tests: one of those is real | `pnpm test:int` |
| The app itself, after a build | `pnpm test:e2e` |
| One package, folder or file | `pnpm test --project core`, `pnpm test --project core src/settings`, `pnpm test packages/core/src/settings/store.unit.test.ts` |

Tests sit beside the code they test: `*.unit.test.ts`, `*.int.test.ts` and `*.e2e.test.ts`. Read how many ran: a mistyped path can look like a pass.

The integration tests start Electron. If they say its program isn't there, run `node apps/desktop/node_modules/electron/install.js` once.

## Code that can be tested

- A part of the Core is made by a function that is given what it depends on: folder, clock, schedule, log, secrets. It keeps no state at module level and does nothing on import.
- `packages/core` and `packages/protocol` never import Electron, and the Core's parts import each other only through their `index.ts`. Stand-ins are in `testing.ts`, which only tests may import. `pnpm lint` checks all of this.
