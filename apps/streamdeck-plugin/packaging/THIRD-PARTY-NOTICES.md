# Third-party notices: ShowSteward Stream Deck plugin

The ShowSteward Stream Deck plugin includes software made by other people, bundled into its
`bin/plugin.js`. Each item stays under its own licence, listed here; the full licence texts are in
the `licences` folder beside this file. Nothing in ShowSteward's own licence (`LICENSE.md`, beside
this file) limits the rights these licences give you.

The build (`apps/streamdeck-plugin/scripts/build.mjs`) checks that every package in the bundle is
listed here, and stops if one is not.

| Package | Version | Licence | Copyright | Where it comes from |
|---|---|---|---|---|
| `@elgato/streamdeck` (the Stream Deck SDK) | 3.0.9 | MIT | Corsair Memory Inc. | https://github.com/elgatosf/streamdeck |
| `@elgato/schemas` | 0.7.1 | MIT | Corsair Memory Inc. | https://www.npmjs.com/package/@elgato/schemas |
| `@elgato/utils` | 0.7.2 | MIT | Corsair Memory Inc. | https://www.npmjs.com/package/@elgato/utils |
| `@streamdeck/core` | 0.1.3 | MIT | Corsair Memory Inc. | https://www.npmjs.com/package/@streamdeck/core |
| `ws` | 8.23.4 | MIT | Einar Otto Stangvik, Arnout Kazemier, Luigi Pinca and contributors | https://github.com/websockets/ws |
| `zod` | 4.6.7 | MIT | Colin McDonnell | https://github.com/colinhacks/zod |

Elgato and Stream Deck are trademarks of Corsair Memory Inc. ShowSteward is not affiliated with
Elgato or Corsair. Their names belong to them.

The icons on the keys and in the Stream Deck app's action list were drawn for ShowSteward; no
third-party icon set is used.
