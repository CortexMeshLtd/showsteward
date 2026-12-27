/**
 * The web deck (roadmap 11.3; mock-ups K-01 to K-05): the page the Core's LAN listener serves to
 * phones and tablets on the home network, at `/` and `/pair`. It talks only to its own origin.
 * Bundled with React by scripts/build-window.mjs into dist/deck-page (index.html and assets/).
 *
 * - `/pair#<secret>`: the QR code's link. The secret is read and taken out of the address at once.
 * - A key in localStorage: the deck.
 * - Otherwise: type the six digits the PC shows.
 */
import { useState, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { storedKey } from "./deck-api.js";
import { deckForm, pairSecret, showSideStrip } from "./deck-format.js";
import { useViewport } from "./deck-hooks.js";
import { Pairing } from "./deck-pairing.js";
import { DeckScreen } from "./deck-view.js";

type Mode = { kind: "pair"; secret: string | null; run: number } | { kind: "deck"; key: string };

// The QR link's secret must not stay in the address bar or the history.
const secret = pairSecret(location.pathname, location.hash);
if (secret || location.hash) history.replaceState(null, "", location.pathname === "/pair" ? "/pair" : "/");

function startMode(): Mode {
  if (secret) return { kind: "pair", secret, run: 0 };
  const key = storedKey();
  return key ? { kind: "deck", key } : { kind: "pair", secret: null, run: 0 };
}

function DeckApp(): ReactElement {
  const { width, height } = useViewport();
  const form = deckForm(width, height);
  const [mode, setMode] = useState<Mode>(startMode);

  if (mode.kind === "pair")
    return (
      <Pairing
        key={mode.run}
        form={form}
        secret={mode.secret}
        onOpenDeck={(key) => {
          history.replaceState(null, "", "/");
          setMode({ kind: "deck", key });
        }}
      />
    );
  return (
    <DeckScreen
      key={mode.key}
      deckKey={mode.key}
      form={form}
      side={showSideStrip(form, width, height)}
      onPairAgain={() => setMode({ kind: "pair", secret: null, run: Date.now() })}
    />
  );
}

const root = document.getElementById("deck");
if (!root) throw new Error("missing #deck");
createRoot(root).render(<DeckApp />);
