/**
 * What a theme's alerts look and sound like (S-O84, decision 92): every alert and each of its variations on the left with what
 * it plays, and the one that is picked beside them on a whole stream in this theme. Another animation is picked for it in this
 * theme only; a built-in theme takes one without being copied. What makes it play and what it says is the alert's own page.
 */
import { useEffect, useRef, useState, type ReactElement } from "react";
import { animationHasCard, assetPath, builtInAnimation, type LookPlace, type LookSummary, type OwnTheme, type ThemeAlert } from "@showsteward/protocol";
import { Banner, Button, Chip, Icon, spell, useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { optionIn, useAlertCatalogue } from "../alert-looks/alert-sound.js";
import { AlertStage } from "../alert-looks/alert-stage.js";
import type { AlertTry } from "../alert-looks/alert-view.js";
import { useAlertClock, useClockCommand } from "../alert-looks/time-line.js";
import { AlertArt } from "../alerts/alert-art.js";
import { listenAsset, soundChoice } from "../alerts/alerts-format.js";
import { AnimationPicker } from "../animations/animation-picker.js";
import { useAnimations } from "../animations/animations-data.js";
import { useSoundPlayer } from "../assets/media.js";
import { useBridge, useTopic } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { lessMotion } from "../less-motion.js";
import { themeTabRoute } from "./look-routes.js";
import { StreamAround, type ThemeLook } from "./overlay-preview.js";
import { useThemeAlerts } from "./theme-alerts-data.js";
import { folderWords, isPicked, openAlert, placeOf, plays, playsLine, soundLine, themeAlertLook } from "./theme-alerts-format.js";

const NO_LOOKS: readonly LookSummary[] = [];
const LISTEN_KEY = "theme-alert-listen";

export function ThemeAlertsTab({
  theme,
  look,
  own,
  open,
  onHtml,
  connection,
}: {
  theme: { readonly id: string; readonly name: string };
  look: ThemeLook;
  /** The theme when it is one of the streamer's own, for the HTML its alerts have. */
  own: OwnTheme | null;
  /** The one the address names. */
  open: string | null;
  /** Opens its HTML; in a built-in theme that is in a copy of it. */
  onHtml: (place: LookPlace) => void;
  connection: ConnectionState | null;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const player = useSoundPlayer();
  const { alerts, problem, pick, reload } = useThemeAlerts(theme.id, connection);
  const state = useTopic("alertLooks.state");
  const looks = useTopic("widgetLooks.state")?.looks ?? NO_LOOKS;
  const catalogue = useAlertCatalogue();
  const animations = useAnimations();
  const clock = useAlertClock();
  const { playing } = useClockCommand(clock);
  const [choosing, setChoosing] = useState(false);
  const change = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const see = useRef<HTMLElement>(null);
  const offline = connection !== "connected";
  const alert = alerts && openAlert(alerts, open);
  const typeOf = (a: ThemeAlert): AlertTry["kind"] => state?.alerts.find((x) => x.id === a.alert)?.type ?? "cheer";

  // Opened on one from its own page: that one's row is in view. Not where the list is under the preview, which would go out of sight.
  const known = alerts !== null;
  useEffect(() => {
    const rows = list.current;
    if (!known || !rows || !see.current) return;
    if (see.current.getBoundingClientRect().bottom <= rows.getBoundingClientRect().top) return;
    rows.querySelector("[aria-pressed=true]")?.scrollIntoView({ block: "nearest" });
  }, [known]);

  if (!alerts || !alert)
    return problem ? (
      <Banner
        tone="warn"
        title="This theme's alerts could not be loaded"
        text={problem}
        asWritten
        actions={<Button label="Try again" size="sm" onClick={reload} />}
      />
    ) : (
      <p className="muted" role="status">
        {alerts ? "You have no alerts." : "Getting this theme's alerts…"}
      </p>
    );

  /** Another animation for it, or null for the theme's own again. */
  const use = async (animation: string | null): Promise<void> => {
    const why = await pick(alert.key, animation);
    if (why !== null) {
      toaster.show({ kind: "problem", title: `${alert.label} still plays what it did`, text: why });
      return;
    }
    toaster.show(
      animation === null
        ? { kind: "done", title: `${alert.label} plays ${theme.name}'s own animation again` }
        : { kind: "done", title: `${alert.label} plays it from now on`, text: `Only in ${theme.name}. Your other themes keep their own.` },
    );
    if (!lessMotion()) clock.again();
    // The button that was pressed may have gone.
    if (animation === null) change.current?.focus();
  };

  const listening = player.playing === LISTEN_KEY;
  const listen = async (): Promise<void> => {
    if (listening) return player.stop();
    try {
      const { sound, volume } = await bridge.request("alerts.get", { id: alert.alert });
      const asset = listenAsset(soundChoice(sound), optionIn(catalogue, plays(alert)));
      if (asset !== null) player.toggle(LISTEN_KEY, assetPath(asset), volume);
    } catch (err) {
      toaster.show({ kind: "problem", title: "It can't be played here", text: failureText(err, "change") });
    }
  };

  const animation = plays(alert);
  const picked = isPicked(alert);
  const builtIn = builtInAnimation(animation);
  // A video, or one made to be on its own, plays as it is: the theme's HTML is for a card.
  const html = !picked || (builtIn && animationHasCard(builtIn)) ? themeAlertLook(own, alert, looks) : "built-in";
  const canListen = alert.sound !== null && (alert.ownSound || Boolean(optionIn(catalogue, animation)?.sound));
  const from = animations.entries?.find((e) => e.id === animation);
  return (
    <div className="th-two th-alerts">
      <div className="th-set">
        <ul className="th-rows" aria-label={`Alerts in ${theme.name}`} ref={list}>
          {alerts.map((a) => (
            <li key={a.key}>
              <button
                type="button"
                className="th-row"
                aria-pressed={a.key === alert.key}
                onClick={() => {
                  location.replace(themeTabRoute(theme.id, "alerts", a.key));
                  if (!lessMotion()) clock.again();
                }}
              >
                <AlertArt
                  animation={{ id: plays(a), set: builtInAnimation(plays(a))?.set ?? null, forAlert: typeOf(a) }}
                  alert={typeOf(a)}
                  theme={look.theme}
                  look={isPicked(a) ? "built-in" : themeAlertLook(own, a, looks)}
                  icon="film"
                />
                <span className="grow">
                  <b translate="no">{a.label}</b>
                  <small>{playsLine(a, theme.name)}</small>
                </span>
                {!a.enabled && <Chip>Off</Chip>}
                {isPicked(a) && <Chip tone="info">Your pick</Chip>}
              </button>
            </li>
          ))}
        </ul>
      </div>
      <section className="th-see" ref={see} aria-label={`${alert.label} in ${theme.name}`}>
        <div className="stage game th-stream">
          <StreamAround look={look} />
          <div className="lks-lay">
            <AlertStage
              look={html}
              ask={{ kind: typeOf(alert), id: alert.alert, ...(alert.variation === null ? {} : { variation: alert.variation }), animation }}
              clock={clock}
              label={`${alert.label} in ${theme.name}`}
              theme={look.theme}
              className="wl-fill"
            />
          </div>
        </div>
        <div className="row wrap th-under">
          <Button size="sm" icon={playing ? "pause" : "play"} label={playing ? "Pause" : "Play"} onClick={() => clock.toggle()} />
          <h2 className="grow" translate="no">
            {alert.label}
          </h2>
          <Button size="sm" label="Change animation…" ref={change} disabled={offline} onClick={() => setChoosing(true)} />
        </div>
        <div className="th-box">
          <div className="th-line">
            <span className="grow">
              <b translate="no">{picked ? alert.name : `${theme.name}'s own`}</b>
              <small>
                {picked
                  ? `From ${folderWords(from?.folder ?? null, animations.own)}. Used only in this theme.`
                  : alert.pickGone
                    ? "The one you picked has been deleted, so this plays again."
                    : alert.ownHtml
                      ? spell(`HTML just for this ${alert.variation === null ? "alert" : "size"}. Changes with the theme's colours.`)
                      : spell("HTML. Changes with the theme's colours.")}
              </small>
            </span>
            {picked ? (
              <Button size="sm" label={`Use ${theme.name}'s own`} asWritten disabled={offline} onClick={() => void use(null)} />
            ) : (
              <Button size="sm" label="Edit the HTML" disabled={offline} onClick={() => onHtml(placeOf(alert))} />
            )}
          </div>
          <div className="th-line">
            <span className="grow">
              <b>Sound</b>
              <small>{soundLine(alert)}</small>
            </span>
            {canListen && (
              <Button
                size="sm"
                variant="ghost"
                icon={listening ? "stop" : "volume"}
                iconOnly
                label={listening ? "Stop" : "Listen"}
                title={listening ? "Stop" : "Listen"}
                pressed={listening}
                onClick={() => void listen()}
              />
            )}
          </div>
          <div className="th-line">
            <span className="grow">
              <b>When it plays and what it says</b>
              <small>The same in every theme</small>
            </span>
            <a className="btn sm" href={`#alerts/${encodeURIComponent(alert.alert)}`}>
              <span>
                Open <span translate="no">{alerts.find((a) => a.alert === alert.alert && a.variation === null)?.label ?? alert.label}</span>
              </span>
              <Icon name="right" size="sm" />
            </a>
          </div>
        </div>
      </section>
      {choosing && (
        <AnimationPicker
          title={`${alert.label} in ${theme.name}`}
          note={`Your pick is kept in ${theme.name} only.`}
          current={animation}
          onPick={(id) => void use(id)}
          onClose={() => setChoosing(false)}
        />
      )}
    </div>
  );
}
