/**
 * Choose a look (mock-up W-08): the four built-in themes drawn as S-O01 draws them, with the accent and
 * font set for each. Continue uses the one picked, as "Use this theme" does (`overlayTheme.use`), which also
 * moves alerts on a built-in set to the theme's own set: so skipping W-09 leaves them matching. A theme of
 * the streamer's own that is in use is shown first, and stays unless another is picked; so is the theme an
 * import from V1 made, ticked until this step is done (UX-053).
 */
import { useId, useState, type ReactElement } from "react";
import type { OverlayThemeId } from "@showsteward/protocol";
import { Banner, Button } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { builtInLook, ownLook } from "../overlays/own-theme-dialogs.js";
import { useThemeData } from "../overlays/own-themes-data.js";
import { ownThemeLine, themeNameOf } from "../overlays/own-themes-format.js";
import { PreviewChat, SampleAlert, ThemeStage, type ThemeLook } from "../overlays/overlay-preview.js";
import { AwayNote, StepFailed, stepProblem, useImportMade, useStepSave } from "./look-shared.js";
import { SetupFrame } from "./setup-frame.js";
import type { SetupStepProps } from "./setup-step.js";

/** In W-08's order and words. */
const BUILT_IN: readonly { id: OverlayThemeId; name: string; line: string }[] = [
  { id: "marquee", name: "Marquee", line: "Cinema sign. Dark card, pink and cyan lights." },
  { id: "clean", name: "Clean", line: "Minimal and see-through. Works over any game." },
  { id: "neon", name: "Neon", line: "Glowing outlines and bold type. High energy." },
  { id: "cosy", name: "Cosy", line: "Soft pastel cards and gentle motion." },
];

const CHAT_LINE = { key: "line", name: "alexplays", text: "nice one", badge: null, colour: "" };

export function ThemeStep({ connection, setup, back, done, skip }: SetupStepProps): ReactElement {
  const bridge = useBridge();
  const { settings, own, problem: unread, reload } = useThemeData(connection);
  const made = useImportMade(connection);
  const [picked, setPicked] = useState<string | null>(null);
  /** The own theme that was in use when the page opened: its card stays while others are looked at. */
  const [ownId, setOwnId] = useState<string | null>(null);
  const save = useStepSave();
  const inUse = settings?.theme ?? null;
  const mine = own?.find((t) => t.id === (ownId ?? inUse)) ?? null;
  if (mine && ownId === null) setOwnId(mine.id);
  // The theme V1's import made, still there: listed first, and ticked until this step has been done.
  const fromV1 = made?.theme ? (own?.find((t) => t.id === made.theme?.id) ?? null) : null;
  const ticked = fromV1 && setup.steps.theme !== "done" ? fromV1.id : null;
  const theme = picked ?? ticked ?? inUse;
  const owns = [fromV1, mine].filter((t, i, all): t is NonNullable<typeof t> => t !== null && all.findIndex((o) => o?.id === t.id) === i);

  const go = (): void =>
    void save.run(async () => {
      // Pressed as in S-O01: the theme already in use is not used again, and changes no alerts.
      if (theme !== null && theme !== inUse) {
        try {
          await bridge.request("overlayTheme.use", { theme });
        } catch (err) {
          return stepProblem("Your theme was not changed", `use the theme ${theme}`, err);
        }
      }
      await done();
      return null;
    });

  if (save.problem) return <StepFailed step="theme" problem={save.problem} onRetry={go} onSkip={skip} onBack={() => save.setProblem(null)} />;
  return (
    <SetupFrame
      step="theme"
      heading="Choose a look"
      lead={
        fromV1
          ? `A theme styles your alerts, on-screen chat and now-playing together. ${fromV1.name} is the one made from your V1 set-up. You can change it, or adjust any part of it, later.`
          : "A theme styles your alerts, on-screen chat and now-playing together. Pick one to start with. You can change it, or adjust any part of it, later."
      }
      onBack={back}
      onSkip={() => void skip()}
      primary={<Button label="Continue" variant="primary" busy={save.busy} disabled={connection !== "connected" || settings === null} onClick={go} />}
    >
      {unread && connection === "connected" && (
        <Banner
          tone="warn"
          title="ShowSteward could not read your themes"
          text={unread}
          asWritten
          actions={<Button label="Try again" size="sm" onClick={() => void reload()} />}
        />
      )}
      <div className="setup-themes" role="group" aria-label="Themes">
        {owns.map((t) => (
          <ThemeCard
            key={t.id}
            name={t.name}
            line={t.id === fromV1?.id ? ownThemeLine(t).replace(/^Yours/, "Yours, from V1") : ownThemeLine(t)}
            look={ownLook(t)}
            chip={t.id === fromV1?.id ? made?.chip : undefined}
            on={theme === t.id}
            onPick={() => setPicked(t.id)}
          />
        ))}
        {BUILT_IN.map((t) => (
          <ThemeCard key={t.id} name={t.name} line={t.line} look={builtInLook(settings, t.id)} on={theme === t.id} onPick={() => setPicked(t.id)} />
        ))}
      </div>
      <p className="small dim">
        {fromV1 && theme === fromV1.id
          ? `${fromV1.name} plays your alerts in its own set, so the next step, Choose your alerts, is ticked for it too.`
          : mine && theme === mine.id
            ? `${themeNameOf(mine.id, own ?? []) ?? "Your theme"} is yours, and stays in use unless you pick another.`
            : "Each theme comes with a matching set of alerts, which you choose next."}
      </p>
      <AwayNote connection={connection} />
    </SetupFrame>
  );
}

function ThemeCard({
  name,
  line,
  look,
  chip,
  on,
  onPick,
}: {
  name: string;
  line: string;
  look: ThemeLook;
  /** "From V1". */
  chip?: string | undefined;
  on: boolean;
  onPick: () => void;
}): ReactElement {
  const id = useId();
  return (
    <button
      type="button"
      className={on ? "card pick on setup-theme" : "card pick setup-theme"}
      aria-pressed={on}
      aria-labelledby={`${id}-name`}
      aria-describedby={`${id}-line`}
      onClick={onPick}
    >
      {/* S-O01's stage with its parts drawn larger, as W-08 has them: at this size the real sizes can't be read. */}
      <ThemeStage look={look} label={`${name}: an alert and a chat line`}>
        <SampleAlert className="ovs-alert-card" />
        <PreviewChat lines={[CHAT_LINE]} look={{ showBadges: false, showEmotes: false, nameColours: "theme", newest: "bottom" }} />
      </ThemeStage>
      <span>
        <b id={`${id}-name`}>{name}</b>
        <span className="muted small" id={`${id}-line`}>
          {line}
        </span>
        {chip && <span className="chip info setup-theme-chip">{chip}</span>}
      </span>
    </button>
  );
}
