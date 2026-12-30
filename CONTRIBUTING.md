# Contributing to ShowSteward

Thank you for wanting to help.

## Before you send anything

Read the **Contributions** notice in Part C of [LICENSE.md](LICENSE.md). In short: when you send a change, suggestion or other material to the project, you confirm you have the right to send it, and you give Cortex Mesh Ltd a permanent licence to use it in ShowSteward or otherwise. You keep the copyright in your work. The project does not have to accept or use what you send.

Permission 4 in Part B of the licence lets you change the code in order to propose the change, and keep a copy of the repository on GitHub for that purpose only. It does not let you publish or share a changed version anywhere else.

## How

- **Problems:** report them as issues in the project's official repository on GitHub, https://github.com/CortexMeshLtd/showsteward. A security problem goes to help@cortexmesh.com instead.
- **Changes:** open a pull request against that repository. Keep each one to a single change, and say what it fixes or adds. ShowSteward is worked on in a private repository and each release is put in the public one, so a change we take is added there by hand, and appears with the next release. For anything big, open an issue first.
- **Checks:** `pnpm install`, then `pnpm lint`, `pnpm build` and `pnpm test` must pass. A change to what the app does comes with a test that says so in plain words: [TESTING.md](TESTING.md) shows how.
- **Words:** British English, plain and short, in anything a streamer will read. The name is written ShowSteward.

Please do not include files you did not make yourself, such as sounds, music, fonts or pictures, unless their licence allows them to ship inside ShowSteward, and say where they came from.
