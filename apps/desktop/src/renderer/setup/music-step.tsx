/** Where is your music? (mock-ups W-11). */
import { useId, useState, type ReactElement } from "react";
import type { SetupMusicChoice } from "@showsteward/protocol";
import { Button, Icon, useBusy, useToaster, spell, type IconName } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { musicFailure } from "../music/failure.js";
import { useMusicLive } from "../music/live.js";
import { afterMusicPage, choicesOf, picksNow, pressed, type MusicPicks } from "./media-format.js";
import { SetupFrame } from "./setup-frame.js";
import type { SetupStepProps } from "./setup-step.js";

const CARDS: readonly { id: SetupMusicChoice | "none"; icon: IconName; title: string; text: string }[] = [
  {
    id: "folders",
    icon: "folder",
    title: "Folders on this computer",
    text: "MP3, FLAC, WAV, OGG and M4A files, including tracks you have downloaded.",
  },
  { id: "plex", icon: "disc", title: "Plex", text: "Play from the music library on your own Plex server." },
  {
    id: "websites",
    icon: "external",
    title: "Music websites, such as Epidemic Sound",
    text: "Opens the site inside ShowSteward and sends what it plays to your stream. You sign in on the site's own page.",
  },
  {
    id: "other-app",
    icon: "monitor",
    title: "Show what another app is playing",
    text: "For music in another app, such as Spotify. Its song shows on your overlay, and the mixer sends its sound to your stream. Windows only.",
  },
  { id: "none", icon: "x", title: "No music for now", text: "You can add music later in Studio → Music." },
];

export function MusicStep({ connection, setup, back, go, done, skip }: SetupStepProps): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const textId = useId();
  const sources = useMusicLive("music.sources", connection).value?.sources ?? null;
  const plex = useMusicLive("plex.state", connection).value;
  const otherApps = useMusicLive("otherApps.state", connection);
  const others = otherApps.value;
  // What the streamer has ticked here; until they press something, what is set up now.
  const [mine, setMine] = useState<MusicPicks | null>(null);
  const [busy, run] = useBusy();
  const picks = mine ?? picksNow(setup.music, setup.steps.music === "skipped", { sources, plex, otherApps: others });
  const connected = connection === "connected";

  const carryOn = async (): Promise<void> => {
    const music = choicesOf(picks);
    try {
      // As S-M10's switch does. It is switched off only when its tick, there because it was on, was taken away here.
      const show = music.includes("other-app");
      if (others?.available && others.on !== show) otherApps.put(await bridge.request("otherApps.set", { on: show }));
      await bridge.request("setup.setMusic", { music });
    } catch (err) {
      toaster.show({ kind: "problem", title: "Your choices were not saved", text: musicFailure(err) });
      return;
    }
    const to = afterMusicPage("music", music, false);
    if (to === "done") await done();
    else if (to === "skipped") await skip();
    else go(to);
  };

  /** What a ticked card adds: where the rest is, as there is nothing more to set up here. */
  const more = (id: SetupMusicChoice | "none"): string | null => {
    if (id === "other-app" && others && !others.available) return others.why ?? "This computer doesn't say what other apps are playing.";
    if (id !== "none" && !picks.music.has(id)) return null;
    if (id === "websites") return "Nothing to set up here. Open one at any time in Studio → Music → Web player.";
    if (id === "other-app" && others?.follow.length === 0) return "Choose the apps in Studio → Music → Settings → Sources.";
    return null;
  };

  return (
    <SetupFrame
      step="music"
      heading="Where is your music?"
      lead={
        'ShowSteward plays music to your stream through the "ShowSteward Music" source, with separate volumes for your viewers and for you. Pick any that apply.'
      }
      onBack={back}
      onSkip={() => void skip()}
      primary={<Button label="Continue" variant="primary" disabled={!connected} busy={busy} onClick={() => void run(carryOn)} />}
    >
      <div className="col" role="group" aria-label="Where your music is">
        {CARDS.map(({ id, icon, title, text: line }) => {
          const text = spell(line);
          const off = id === "other-app" && others?.available === false;
          const extra = more(id);
          return (
            <label key={id} className={off ? "card pick setup-pick is-off" : "card pick setup-pick"} data-choice={id}>
              <input
                type="checkbox"
                className="sr-only"
                checked={id === "none" ? picks.none : picks.music.has(id)}
                disabled={off}
                aria-label={title}
                aria-describedby={`${textId}-${id}`}
                onChange={() => setMine(pressed(picks, id))}
              />
              <Icon name={icon} size="lg" />
              <span className="grow" id={`${textId}-${id}`}>
                <b>{title}</b>
                <span className="muted small">{text}</span>
                {extra && <span className="small setup-pick-more">{extra}</span>}
              </span>
            </label>
          );
        })}
      </div>
    </SetupFrame>
  );
}
