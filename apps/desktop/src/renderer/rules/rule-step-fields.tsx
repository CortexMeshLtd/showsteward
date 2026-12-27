/** What each kind of step asks for in the rule editor (D-10). */
import type { ReactElement } from "react";
import { type ActionNode, type AlertSound, ANIMATION_LANES, ANIMATION_PLAY_LIMITS, type AnimationLane, lookedAt, needsLook } from "@showsteward/protocol";
import { Button, type IconName, Segmented } from "@showsteward/ui";
import { soundChoice, soundOf } from "../alerts/alerts-format.js";
import { useEditInStudio } from "../alerts/edit-in-studio.js";
import { SoundPicker } from "../alerts/sound-picker.js";
import { WheelStepPick } from "../wheels/wheel-step.js";
import { GiveawayStepPick } from "../giveaways/giveaway-step.js";
import { shapeOf } from "./rule-form.js";
import { CHAT_MESSAGE_NEEDS_CHAT, LANE_WORDS, REWARD_DONE_NEEDS_REWARD } from "./rule-words.js";
import { hasMusicFields, MusicActionFields } from "./music-fields.js";
import { hasObsFields, ObsActionFields } from "./obs-fields.js";
import { WHOLE_OVERLAY } from "./overlay-parts.js";
import { hasPollFields, PollActionFields } from "./poll-fields.js";
import { LightsActionFields } from "./lights-fields.js";
import { isLightsAction } from "./lights-words.js";
import { ReadAloudStepCard, useReadAloud } from "../read-aloud/read-aloud-step.js";
import { readAloudStepOf } from "./read-aloud-words.js";
import { ProgramFields, WebRequestFields } from "./web-program-fields.js";
import { DiscordStepFields } from "./discord-step-fields.js";
import { NeedsLookNotice } from "./needs-look-notice.js";
import { Labelled, MessageBox, NumberBox, PermissionNote, SelectBox, TextBox, useEditor } from "./rule-inputs.js";

// ---------- actions ----------

export const ACTION_ICONS: Readonly<Record<string, IconName>> = {
  "overlay.animation": "film",
  "overlay.animation.hide": "eyeoff",
  "chat.send": "chat",
  "chat.command-reply": "reply",
  "chat.next-message": "list",
  "obs.switch-scene": "obs",
  "obs.set-source-visible": "eye",
  "obs.set-muted": "micoff",
  "alerts.mute-sounds": "volumeoff",
  "alerts.sound-volume": "sliders",
  "alerts.hold": "clock",
  "alerts.release": "history",
  "counter.add": "plus",
  "counter.subtract": "min",
  "counter.set": "hash",
  "counter.reset": "repeat",
  "counter.show": "eye",
  "wheel.spin": "repeat",
  // Decision 68.
  "giveaway.run": "gift",
  "giveaway.close": "lock",
  "giveaway.draw": "dice",
  "raffle.start": "coin",
  "overlay.countdown.start": "clock",
  "overlay.emote-wall": "smile",
  "overlay.widget.show": "eye",
  "rule.run": "zap",
  "sound.play": "volume",
  "twitch.shoutout": "megaphone",
  "twitch.reward-done": "award",
  "chat.pin": "pin",
  "twitch.shield-mode": "shield",
  "show.start": "flag",
  "show.next": "right",
  "show.back": "left",
  "show.end": "stop",
  "raid.welcome": "send",
  "chat.highlight.show": "tv",
  "chat.highlight.hide": "eyeoff",
  // Decision record 38's OBS actions (obs-fields.tsx).
  "obs.set-filter": "wand",
  "obs.set-text": "type",
  "obs.set-file": "image",
  "obs.media": "play",
  "obs.set-volume": "volume",
  "obs.recording": "disc",
  "obs.chapter": "list",
  "obs.replay": "history",
  // Decision record 38.
  "twitch.set-title": "edit",
  "twitch.set-category": "tv",
  "twitch.clip": "film",
  "twitch.marker": "flag",
  // Decision record 40's poll and prediction actions (poll-fields.tsx).
  "twitch.poll.start": "sort",
  "twitch.poll.end": "stop",
  "twitch.prediction.start": "award",
  "twitch.prediction.lock": "lock",
  "twitch.prediction.resolve": "check",
  // Decision record 40's Read aloud (read-aloud-words.ts).
  "read-aloud": "mic",
  "read-aloud.skip": "skip",
  // Music (music-fields.tsx).
  "music.control": "music",
  "music.play": "music",
  // Decision record 63: lights and other apps (lights-fields.tsx).
  "hue.lights": "bulb",
  "home-assistant.run": "home",
  // Decision record 63 (S-17-web, S-17-run).
  "web.request": "globe",
  "program.run": "terminal",
  // Decision record 34 (S-17-discord).
  "discord.post": "send",
};

/** S-17's Read aloud step: the same card as in commands and alerts (S-13, S-10). */
function ReadAloudActionFields({
  p,
  put,
  focus,
}: {
  p: Record<string, unknown>;
  put: (changes: Record<string, unknown>) => void;
  focus: string;
}): ReactElement {
  const state = useReadAloud();
  // In a command (its own editor, UX-001), "their message" is what they typed after it, as S-13 always said.
  const command = useEditor().draft.triggers.some((t) => t.event === "chat.command");
  const token = command ? "{input}" : "{message}";
  return (
    <ReadAloudStepCard
      step={readAloudStepOf(p)}
      state={state}
      focusKey={focus}
      messageLabel={command ? "What they typed" : "Their message"}
      messageToken={token}
      wordsStart={`{user} says: ${token}`}
      variables={["{user}", token]}
      note="Waits for any alert in front of it, then reads."
      onChange={(next) => put({ ...next })}
    />
  );
}

/** "Show or hide a widget" (decision record 48): what, in which layouts, which way, and for how long. */
function WidgetShowFields({ p, put, focus }: { p: Record<string, unknown>; put: (changes: Record<string, unknown>) => void; focus: string }): ReactElement {
  const { overlay } = useEditor();
  const widget = typeof p.widget === "string" ? p.widget : "";
  const layout = typeof p.layout === "string" ? p.layout : "";
  const to = p.to === "on" || p.to === "off" ? p.to : "toggle";
  const timed = typeof p.forMs === "number";
  const whole = widget === WHOLE_OVERLAY;
  const part = overlay?.parts.find((x) => x.id === widget);
  const has = overlay?.layouts.filter((l) => part?.layouts.includes(l.id)) ?? [];
  const what = [{ value: WHOLE_OVERLAY, label: "The whole overlay" }, ...(overlay?.parts ?? []).map((x) => ({ value: x.id, label: x.label }))];
  if (widget && !whole && !part) what.push({ value: widget, label: overlay ? "Not in your layouts any more" : "Reading your layouts…" });
  const where = [{ value: "", label: "Every layout that has it" }, ...has.map((l) => ({ value: l.id, label: `Only ${l.name}` }))];
  if (layout && !has.some((l) => l.id === layout)) where.push({ value: layout, label: overlay ? "A layout that doesn't have it" : "Reading your layouts…" });
  return (
    <>
      <Labelled label="What">
        <SelectBox
          label="What to show or hide"
          focusKey={focus}
          wide="line"
          value={widget}
          choices={what}
          // Another widget may not be in the layout chosen before.
          onChange={(v) => put({ widget: v, layout: undefined })}
        />
      </Labelled>
      {widget && !whole && (
        <Labelled label="On">
          <SelectBox label="On which layouts" wide="line" value={layout} choices={where} onChange={(v) => put({ layout: v || undefined })} />
        </Labelled>
      )}
      <Labelled label="Do">
        <SelectBox
          label="Show or hide"
          value={to}
          choices={[
            { value: "on", label: "Show it" },
            { value: "off", label: "Hide it" },
            { value: "toggle", label: "Switch it: show if hidden, hide if shown" },
          ]}
          onChange={(v) => put({ to: v })}
        />
      </Labelled>
      <label className="check">
        <input className="box" type="checkbox" checked={timed} onChange={(e) => put({ forMs: e.currentTarget.checked ? 20_000 : undefined })} />
        <span>Only for a while, then put it back</span>
      </label>
      {timed && (
        <>
          <Labelled label="For">
            <NumberBox
              label="For how many seconds"
              unit="seconds"
              min={1}
              max={3600}
              value={Math.round((p.forMs as number) / 1000)}
              onCommit={(n) => n !== null && put({ forMs: n * 1000 })}
            />
          </Labelled>
          <p className="small dim">The actions below carry on straight away.</p>
        </>
      )}
      {whole && (
        <p className="small dim">
          While it is hidden, nothing on the overlay is seen or heard, and alerts that come are skipped. You can replay them from Activity. It shows again when
          ShowSteward restarts.
        </p>
      )}
      {part?.alerts && <p className="small dim">Alerts that come while this is hidden are skipped. You can replay them from Activity.</p>}
    </>
  );
}

/** An animation step's length, lines and words to fill in (S-10's "How long it stays" and lines, in the rule editor's fields). */
/**
 * An animation step's sound (UX-001: what the command form had): the sound that comes with it, one of
 * ShowSteward's, one of the streamer's files or none, its volume and Listen; and Edit in Animation Studio,
 * which opens the streamer's own animation, or makes a copy of a built-in and plays the copy.
 */
function AnimationSound({ p, put }: { p: Record<string, unknown>; put: (changes: Record<string, unknown>) => void }): ReactElement {
  const api = useEditor();
  const editInStudio = useEditInStudio();
  const id = typeof p.animation === "string" ? p.animation : "";
  const option = api.catalogue?.groups.flatMap((g) => g.animations).find((a) => a.id === id);
  const raw = typeof p.sound === "object" && p.sound !== null ? (p.sound as { source?: unknown; id?: unknown; asset?: unknown; volume?: unknown }) : {};
  const sound: AlertSound =
    raw.source === "library" && typeof raw.id === "string"
      ? { source: "library", id: raw.id }
      : raw.source === "file" && typeof raw.asset === "string"
        ? { source: "file", asset: raw.asset }
        : raw.source === "none"
          ? { source: "none" }
          : { source: "animation" };
  const volume = typeof raw.volume === "number" ? Math.round(raw.volume * 100) : 100;
  const lane = typeof p.lane === "string" && (ANIMATION_LANES as readonly string[]).includes(p.lane) ? (p.lane as AnimationLane) : "alerts";
  if (!api.catalogue) return <p className="small dim">The sounds could not be listed just now.</p>;
  return (
    <>
      <Labelled label="Sound">
        <SoundPicker
          catalogue={api.catalogue}
          option={option}
          value={soundChoice(sound)}
          volume={volume}
          listenKey="rule-animation-sound"
          onChoose={(next) => {
            const chosen = soundOf(next);
            if (chosen) put({ sound: { ...chosen, volume: volume / 100 } });
          }}
          onVolume={(v) => put({ sound: { ...sound, volume: Math.max(0, Math.min(1, v / 100)) } })}
        />
      </Labelled>
      {id && (
        <div className="row re-anim-edit">
          <Button
            label="Edit in Animation Studio"
            variant="ghost"
            size="sm"
            disabled={!option}
            title={option ? (option.builtIn ? "Makes your own copy to edit" : "Opens it in Animation Studio") : "There is no animation here to edit."}
            onClick={() =>
              option &&
              void editInStudio({
                id,
                option,
                what: "command",
                lane,
                ownSoundVolume: sound.source === "animation" ? volume / 100 : null,
                use: (copy) => put({ animation: copy }),
                refresh: api.refreshAnimations ?? (() => Promise.resolve()),
              })
            }
          />
          <span className="small dim">{option?.builtIn ? "Makes your own copy to change." : ""}</span>
        </div>
      )}
    </>
  );
}

function AnimationExtras({ p, put }: { p: Record<string, unknown>; put: (changes: Record<string, unknown>) => void }): ReactElement {
  const api = useEditor();
  const id = typeof p.animation === "string" ? p.animation : "";
  const option = api.catalogue?.groups.flatMap((g) => g.animations).find((a) => a.id === id);
  const timed = typeof p.durationMs === "number";
  const lines = typeof p.lines === "object" && p.lines !== null ? (p.lines as { main?: unknown; second?: unknown }) : {};
  const variables = typeof p.variables === "object" && p.variables !== null ? (p.variables as Record<string, unknown>) : {};
  const own = option?.durationMs ?? 6000;
  const setLine = (which: "main" | "second", text: string): void => {
    const start = option?.lines[which] ?? null;
    const next = { main: lines.main ?? null, second: lines.second ?? null, [which]: text === start ? null : text };
    put({ lines: next.main === null && next.second === null ? undefined : next });
  };
  const lineBox = (which: "main" | "second", label: string): ReactElement | null => {
    const start = option?.lines[which] ?? null;
    const value = typeof lines[which] === "string" ? lines[which] : start;
    if (value === null) return null;
    return <MessageBox label={label} value={value} onChange={(text) => setLine(which, text)} />;
  };
  const names = option?.variables ?? [];
  const setVars = (next: Record<string, unknown>): void => put({ variables: Object.keys(next).length ? next : undefined });
  const unset = names.filter((n) => !(n in variables));
  return (
    <>
      <Labelled label="How long">
        <SelectBox
          label="How long it stays"
          value={timed ? "fixed" : "own"}
          choices={[
            { value: "own", label: "As long as the animation" },
            { value: "fixed", label: "Set a time" },
          ]}
          onChange={(v) => put({ durationMs: v === "fixed" ? Math.max(ANIMATION_PLAY_LIMITS.minDurationMs, Math.round(own / 1000) * 1000) : undefined })}
        />
        {timed && (
          <NumberBox
            label="Seconds it stays"
            unit="seconds"
            decimals
            min={ANIMATION_PLAY_LIMITS.minDurationMs / 1000}
            max={ANIMATION_PLAY_LIMITS.maxDurationMs / 1000}
            value={(p.durationMs as number) / 1000}
            onCommit={(n) => n !== null && put({ durationMs: Math.round(n * 1000) })}
          />
        )}
      </Labelled>
      {timed && option && !option.lengthAdjustable && <p className="small dim">{`"${option.name}" always plays for its own length.`}</p>}
      {lineBox("main", "Main line")}
      {lineBox("second", "Second line")}
      {(names.length > 0 || Object.keys(variables).length > 0) && (
        <fieldset className="col re-vars-set">
          <legend className="small muted">Words it fills in</legend>
          {Object.entries(variables).map(([name, value]) => (
            <div key={name} className="row re-list-row">
              <span className="var" aria-hidden="true">{`{${name}}`}</span>
              <TextBox
                label={`What {${name}} shows`}
                value={typeof value === "string" ? value : ""}
                placeholder="(left blank)"
                onChange={(v) => setVars({ ...variables, [name]: v })}
              />
              <Button
                label={`Stop changing {${name}}`}
                asWritten
                icon="x"
                iconOnly
                variant="ghost"
                size="sm"
                onClick={() => {
                  const next = { ...variables };
                  delete next[name];
                  setVars(next);
                }}
              />
            </div>
          ))}
          {unset.length > 0 && (
            <Labelled label="Change">
              <SelectBox
                label="Change what a word shows"
                value=""
                choices={[{ value: "", label: "Choose a word…" }, ...unset.map((n) => ({ value: n, label: `{${n}}` }))]}
                onChange={(n) => n && setVars({ ...variables, [n]: "" })}
              />
            </Labelled>
          )}
          <p className="small dim">Left blank, a line of only that word is hidden.</p>
        </fieldset>
      )}
    </>
  );
}

export function stepIcon(node: ActionNode): IconName {
  switch (node.type) {
    case "action":
      return ACTION_ICONS[node.action] ?? "play";
    case "parallel":
      return "layers";
    case "random":
      return "shuffle";
    case "first":
      return "filter";
    case "set":
      return "type";
    default:
      return "list";
  }
}

/**
 * A step's fields. One that came from a file or an AI assistant and has not been looked at says so
 * first, with Use this step (protocol needs-look.ts; the fifth review, WEB5-1 and HA5-2).
 */
export function ActionFields(props: { node: Extract<ActionNode, { type: "action" }>; set: (next: ActionNode) => void; focus: string }): ReactElement {
  const { node, set } = props;
  if (!needsLook(node.params)) return <StepFields {...props} />;
  const use = (): void => set({ ...node, params: lookedAt(node.params) });
  return (
    <>
      <NeedsLookNotice onUse={use} />
      <StepFields {...props} />
    </>
  );
}

function StepFields({ node, set, focus }: { node: Extract<ActionNode, { type: "action" }>; set: (next: ActionNode) => void; focus: string }): ReactElement {
  const api = useEditor();
  const p = node.params;
  const put = (changes: Record<string, unknown>): void => {
    const params = { ...p, ...changes };
    for (const [k, v] of Object.entries(changes)) if (v === undefined) delete params[k];
    set({ ...node, params });
  };
  const str = (v: unknown): string => (typeof v === "string" ? v : "");
  const animationRow = (): ReactElement => {
    const id = str(p.animation);
    const name = id ? (api.labels.animationName(id) ?? id) : "None chosen";
    return (
      <Labelled label="Animation">
        <span className="grow re-anim-name">{name}</span>
        <Button
          label={id ? "Change" : "Choose"}
          size="sm"
          data-re-focus={focus}
          aria-label={id ? `Change the animation, now ${name}` : "Choose an animation"}
          disabled={!api.catalogue}
          onClick={() => api.pickAnimation(id, (next) => put({ animation: next }))}
        />
      </Labelled>
    );
  };
  const sceneList = `re-scenes-${focus}`;
  const sceneBox = (key: string, label: string, first = false): ReactElement => (
    <>
      <TextBox label={label} list={sceneList} focusKey={first ? focus : undefined} value={str(p[key])} placeholder="BRB" onChange={(v) => put({ [key]: v })} />
      <datalist id={sceneList}>
        {api.scenes.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
    </>
  );
  if (hasObsFields(node.action)) return <ObsActionFields node={node} put={put} focus={focus} />;
  if (hasMusicFields(node.action)) return <MusicActionFields node={node} put={put} focus={focus} />;
  if (hasPollFields(node.action)) return <PollActionFields node={node} put={put} focus={focus} />;
  if (isLightsAction(node.action)) return <LightsActionFields node={node} put={put} focus={focus} />;
  if (node.action === "read-aloud") return <ReadAloudActionFields p={p} put={put} focus={focus} />;
  // Decision record 63 (web-program-fields.tsx).
  if (node.action === "web.request") return <WebRequestFields p={p} put={put} focus={focus} />;
  if (node.action === "program.run") return <ProgramFields p={p} put={put} focus={focus} />;
  // Decision record 34 (discord-step-fields.tsx).
  if (node.action === "discord.post") return <DiscordStepFields p={p} put={put} focus={focus} />;
  if (node.action === "read-aloud.skip")
    return (
      <p className="small dim" tabIndex={-1} data-re-focus={focus}>
        Stops the reading now, on stream. Readings waiting for their turn still play.
      </p>
    );
  switch (node.action) {
    case "overlay.animation": {
      return (
        <>
          {animationRow()}
          <Labelled label="Where">
            <SelectBox
              label="Which lane it plays in"
              value={str(p.lane) || "alerts"}
              choices={ANIMATION_LANES.map((l) => ({ value: l, label: LANE_WORDS[l] ?? l }))}
              onChange={(lane) => put({ lane })}
            />
          </Labelled>
          <AnimationSound p={p} put={put} />
          {str(p.animation) && <AnimationExtras p={p} put={put} />}
          <label className="check">
            <input className="box" type="checkbox" checked={p.wait === false} onChange={(e) => put({ wait: e.currentTarget.checked ? false : undefined })} />
            <span>Carry on without waiting for it to finish</span>
          </label>
        </>
      );
    }
    case "sound.play": {
      const raw = typeof p.sound === "object" && p.sound !== null ? (p.sound as { source?: unknown; id?: unknown; asset?: unknown }) : {};
      const value =
        raw.source === "library" && typeof raw.id === "string" && raw.id
          ? `library:${raw.id}`
          : raw.source === "file" && typeof raw.asset === "string" && raw.asset
            ? `file:${raw.asset}`
            : "";
      const volume = typeof p.volume === "number" ? Math.round(p.volume * 100) : 100;
      return (
        <>
          {api.catalogue ? (
            <Labelled label="Sound">
              <SoundPicker
                catalogue={api.catalogue}
                option={undefined}
                value={value}
                volume={volume}
                soundsOnly
                listenKey="rule-sound"
                onChoose={(next) => {
                  const chosen = soundOf(next);
                  if (chosen?.source === "library") put({ sound: { source: "library", id: chosen.id } });
                  else if (chosen?.source === "file") put({ sound: { source: "file", asset: chosen.asset } });
                }}
                onVolume={(v) => put({ volume: Math.max(0, Math.min(1, v / 100)) })}
              />
            </Labelled>
          ) : (
            <p className="small dim">The sounds could not be listed just now.</p>
          )}
          <Labelled label="Counts as">
            <SelectBox
              label="Which volume it counts as"
              value={p.bus === "alerts" ? "alerts" : "effects"}
              choices={[
                { value: "effects", label: "Effect sounds" },
                { value: "alerts", label: "Alert sounds" },
              ]}
              onChange={(bus) => put({ bus: bus === "effects" ? undefined : bus })}
            />
          </Labelled>
          <label className="check">
            <input className="box" type="checkbox" checked={p.wait === false} onChange={(e) => put({ wait: e.currentTarget.checked ? false : undefined })} />
            <span>Carry on without waiting for it to finish</span>
          </label>
          <p className="small dim">Plays on your overlay with nothing on screen, in the Sounds lane. Silent while alert sounds are muted.</p>
        </>
      );
    }
    case "twitch.shoutout": {
      const viewer = shapeOf(api.draft.triggers).viewer;
      const who = p.who === "channel" || !viewer ? "channel" : "viewer";
      return (
        <>
          <Labelled label="Who">
            <SelectBox
              label="Who to shout out"
              focusKey={focus}
              wide
              value={who}
              choices={[...(viewer ? [{ value: "viewer" as const, label: "The viewer" }] : []), { value: "channel" as const, label: "A channel you name" }]}
              onChange={(next) => put(next === "viewer" ? { who: "viewer", channel: undefined } : { who: "channel", channel: str(p.channel) })}
            />
          </Labelled>
          {who === "channel" && (
            <Labelled label="Channel">
              <TextBox label="Channel to shout out" mono value={str(p.channel)} placeholder="{1}" onChange={(v) => put({ who: "channel", channel: v })} />
            </Labelled>
          )}
          {who === "channel" && <p className="small dim">A channel name, or a word from the event such as {"{1}"}, the first word after a command.</p>}
          <PermissionNote feature="shoutouts" what="send shout-outs" />
          <p className="small dim">Twitch allows one shout-out every 2 minutes, and one to the same channel every 60 minutes, only while you are live.</p>
        </>
      );
    }
    case "chat.pin": {
      const chat = api.draft.triggers.some((t) => t.event === "chat.command" || t.event === "chat.message");
      const which = p.message === "new" || !chat ? "new" : "trigger";
      return (
        <>
          <Labelled label="Which message">
            <SelectBox
              label="Which message to pin"
              focusKey={focus}
              wide
              value={which}
              choices={[
                ...(chat ? [{ value: "trigger" as const, label: "The message that started it" }] : []),
                { value: "new" as const, label: "A new message" },
              ]}
              onChange={(message) => put({ message, text: str(p.text) })}
            />
          </Labelled>
          {which === "new" && (
            <Labelled label="Message">
              <TextBox
                label="Message to send and pin"
                value={str(p.text)}
                placeholder="Build vote is open until {time}: type !vote"
                onChange={(text) => put({ message: "new", text })}
              />
            </Labelled>
          )}
          <p className="small dim">
            {which === "new"
              ? "A new message is sent from your account, then pinned."
              : "Pinned at the top of your Twitch chat for everyone until you unpin it or the stream ends. Pinning another replaces it."}
          </p>
          <PermissionNote feature="moderation" what="pin chat messages" />
        </>
      );
    }
    case "chat.highlight.show": {
      const chat = api.draft.triggers.some((t) => t.event === "chat.command" || t.event === "chat.message");
      return (
        <>
          <p className="small muted">The message that started the rule, in the chat highlight spot.</p>
          {!chat && (
            <p className="error" role="note">
              {CHAT_MESSAGE_NEEDS_CHAT}
            </p>
          )}
          <p className="small dim">A test run shows the sample message on your overlay, marked as a test.</p>
        </>
      );
    }
    case "chat.highlight.hide":
      return <p className="small dim">Takes the chat highlight card off your overlay, if one is showing.</p>;
    case "twitch.reward-done": {
      const rewardIds = api.draft.triggers.filter((t) => t.event === "twitch.reward.redeemed").map((t) => t.reward?.id ?? null);
      const onTwitch = rewardIds.flatMap((rid) => {
        const reward = rid ? api.rewards.find((r) => r.id === rid) : undefined;
        return reward && !reward.madeHere ? [reward.title] : [];
      });
      return (
        <>
          <Labelled label="Do">
            <SelectBox
              label="Mark it as done or refund it"
              focusKey={focus}
              wide
              value={p.status === "canceled" ? "canceled" : "fulfilled"}
              choices={[
                { value: "fulfilled", label: "Mark it as done" },
                { value: "canceled", label: "Refund the viewer's points" },
              ]}
              onChange={(status) => put({ status })}
            />
          </Labelled>
          {rewardIds.length === 0 && (
            <p className="error" role="note">
              {REWARD_DONE_NEEDS_REWARD}
            </p>
          )}
          {onTwitch.length > 0 && (
            <p className="error" role="note">
              {`"${onTwitch[0]}" was made on Twitch, so ShowSteward cannot mark it. Twitch lets only the app that made a reward mark it as done or refund it. Mark it in your reward queue on Twitch, or `}
              <a href="#rewards">recreate it in ShowSteward</a>.
            </p>
          )}
          {onTwitch.length === 0 && rewardIds.length > 0 && (
            <p className="small dim">Works only for rewards made in ShowSteward: Twitch lets only the app that made a reward mark it as done.</p>
          )}
          <PermissionNote feature="rewards" what="manage your channel point rewards" />
        </>
      );
    }
    // Decision record 38 (S-17-actions).
    case "twitch.set-title":
      return (
        <>
          <MessageBox label="The new title" focusKey={focus} value={str(p.title)} onChange={(title) => put({ title })} />
          <p className="small dim">On Twitch, at once. Up to 140 characters once the words are filled in.</p>
          <PermissionNote feature="stream-info" what="change your stream info" />
        </>
      );
    case "twitch.set-category":
      return (
        <>
          <Labelled label="Category">
            <TextBox
              label="The category to change to"
              focusKey={focus}
              value={str(p.category)}
              placeholder="Just Chatting"
              onChange={(category) => put({ category })}
            />
          </Labelled>
          <p className="small dim">Picked from Twitch's list: the closest match to what is typed. A word from the event works too, such as {"{args}"}.</p>
          <PermissionNote feature="stream-info" what="change your stream info" />
        </>
      );
    case "twitch.clip":
      return (
        <>
          <p className="small dim" data-re-focus={focus} tabIndex={-1}>
            {
              "Twitch makes a clip of the last moments, only while you are live. Later actions can use {clip_url}, its link, once Twitch has finished it (up to a minute)."
            }
          </p>
          <PermissionNote feature="clips" what="make clips" />
        </>
      );
    case "twitch.marker":
      return (
        <>
          <Labelled label="Note">
            <TextBox label="The marker's note" focusKey={focus} value={str(p.note)} placeholder="Boss: {args}" onChange={(note) => put({ note })} />
          </Labelled>
          <p className="small dim">
            Up to 140 characters; leave it empty for a marker with no note. Only while you are live, with past broadcasts switched on.
          </p>
          <PermissionNote feature="stream-info" what="add stream markers" />
        </>
      );
    case "overlay.animation.hide":
      return (
        <>
          {animationRow()}
          <p className="small dim">Takes off an animation that stays on screen until it is hidden, such as a lower third.</p>
        </>
      );
    case "chat.send":
    case "chat.command-reply": {
      const chatTrigger = api.draft.triggers.some((t) => t.event === "chat.message" || t.event === "chat.command");
      return (
        <>
          <MessageBox
            label={node.action === "chat.command-reply" ? "Reply in chat" : "Chat message"}
            focusKey={focus}
            value={str(p.text)}
            onChange={(text) => put({ text })}
          />
          {chatTrigger && (
            <label className="check">
              <input
                className="box"
                type="checkbox"
                checked={p.replyToTrigger === true}
                onChange={(e) => put({ replyToTrigger: e.currentTarget.checked ? true : undefined })}
              />
              <span>Reply to the message that started it</span>
            </label>
          )}
        </>
      );
    }
    case "chat.next-message": {
      const messages = Array.isArray(p.messages) ? p.messages.map((m) => str(m)) : [""];
      return (
        <>
          {messages.map((m, i) => (
            <div key={i} className="row top re-list-row">
              <MessageBox
                label={messages.length === 1 ? "Message" : `Message ${i + 1}`}
                focusKey={i === 0 ? focus : undefined}
                value={m}
                onChange={(text) => put({ messages: messages.map((x, j) => (j === i ? text : x)) })}
              />
              {messages.length > 1 && (
                <Button
                  label={`Remove message ${i + 1}`}
                  icon="x"
                  iconOnly
                  variant="ghost"
                  size="sm"
                  onClick={() => put({ messages: messages.filter((_, j) => j !== i) })}
                />
              )}
            </div>
          ))}
          <Button
            label="Add another message"
            icon="plus"
            variant="ghost"
            size="sm"
            disabled={messages.length >= 20}
            onClick={() => put({ messages: [...messages, ""] })}
          />
          <p className="small dim">Each run posts the next one, in turn.</p>
        </>
      );
    }
    case "obs.switch-scene":
      return (
        <>
          <Labelled label="Scene">{sceneBox("scene", "OBS scene", true)}</Labelled>
          {api.scenes.length === 0 && <p className="small dim">Type the scene's name as OBS shows it. With OBS connected, its scenes are offered here.</p>}
        </>
      );
    case "obs.set-source-visible": {
      const timed = typeof p.forMs === "number";
      return (
        <>
          <Labelled label="Scene">{sceneBox("scene", "In the OBS scene", true)}</Labelled>
          <Labelled label="Source">
            <TextBox label="OBS source" value={str(p.source)} placeholder="Webcam" onChange={(v) => put({ source: v })} />
          </Labelled>
          <Labelled label="Do">
            <SelectBox
              label="Show or hide"
              value={p.visible === false ? "hide" : "show"}
              choices={[
                { value: "show", label: "Show it" },
                { value: "hide", label: "Hide it" },
              ]}
              onChange={(v) => put({ visible: v === "show" })}
            />
          </Labelled>
          <label className="check">
            <input className="box" type="checkbox" checked={timed} onChange={(e) => put({ forMs: e.currentTarget.checked ? 120_000 : undefined })} />
            <span>Only for a while, then put it back</span>
          </label>
          {timed && (
            <Labelled label="For">
              <NumberBox
                label="For how many seconds"
                unit="seconds"
                min={1}
                max={3600}
                value={Math.round((p.forMs as number) / 1000)}
                onCommit={(n) => n !== null && put({ forMs: n * 1000 })}
              />
            </Labelled>
          )}
        </>
      );
    }
    case "obs.set-muted":
      return (
        <>
          <Labelled label="Source">
            <TextBox label="OBS audio source" focusKey={focus} value={str(p.input)} placeholder="Mic/Aux" onChange={(v) => put({ input: v })} />
          </Labelled>
          <Labelled label="Do">
            <SelectBox
              label="Mute or unmute"
              value={p.muted === false ? "unmute" : "mute"}
              choices={[
                { value: "mute", label: "Mute it" },
                { value: "unmute", label: "Unmute it" },
              ]}
              onChange={(v) => put({ muted: v === "mute" })}
            />
          </Labelled>
        </>
      );
    case "alerts.mute-sounds":
      return (
        <Labelled label="Do">
          <SelectBox
            label="Mute alert sounds"
            focusKey={focus}
            value={str(p.to) || "toggle"}
            choices={[
              { value: "toggle", label: "Switch between muted and not" },
              { value: "mute", label: "Mute them" },
              { value: "unmute", label: "Turn them back on" },
            ]}
            onChange={(to) => put({ to })}
          />
        </Labelled>
      );
    case "twitch.shield-mode": {
      // S-17: On, Off or The other way, as the deck button does (D-34).
      const order = ["on", "off", "toggle"] as const;
      const at = Math.max(0, order.indexOf(str(p.to) as (typeof order)[number]));
      return (
        <>
          {/* The step's line under its title already says "With the settings you chose for it on Twitch". */}
          <Segmented
            label="Turn shield mode"
            className="re-seg"
            value={at}
            options={[{ label: "On" }, { label: "Off" }, { label: "The other way" }]}
            onChange={(i) => put({ to: order[i] ?? "on" })}
          />
          <PermissionNote feature="shield-mode" what="turn shield mode on and off" />
        </>
      );
    }
    case "overlay.emote-wall":
      return (
        <Labelled label="Do">
          <SelectBox
            label="Emote wall on or off"
            focusKey={focus}
            value={str(p.to) || "toggle"}
            choices={[
              { value: "toggle", label: "Switch between on and off" },
              { value: "on", label: "Turn it on" },
              { value: "off", label: "Turn it off" },
            ]}
            onChange={(to) => put({ to })}
          />
        </Labelled>
      );
    case "overlay.widget.show":
      return <WidgetShowFields p={p} put={put} focus={focus} />;
    case "show.start":
    case "show.next":
    case "show.back":
    case "show.end":
      return <p className="small dim">Does what its button on the dashboard does. A part can't use it to move the show it is in.</p>;
    case "raid.welcome":
      return (
        <p className="small dim">
          Does what Welcome them does on the newest raid still offered, with the ticks set on the <a href="#raid-welcome">Raid welcome</a> page.
        </p>
      );
    case "alerts.hold":
      return <p className="small dim">New alerts wait until they are let play. Raids still play straight away.</p>;
    case "alerts.release":
      return (
        <Labelled label="How">
          <SelectBox
            label="How held alerts play"
            focusKey={focus}
            value={str(p.how) || "catch-up"}
            choices={[
              { value: "catch-up", label: "Catch up in one" },
              { value: "one-by-one", label: "Play them one by one" },
              { value: "queues-setting", label: "As set in Queues" },
            ]}
            onChange={(how) => put({ how })}
          />
        </Labelled>
      );
    case "alerts.sound-volume":
      return (
        <>
          <Labelled label="Which">
            <SelectBox
              label="Which volume"
              focusKey={focus}
              value={str(p.category) || "alerts"}
              choices={[
                { value: "alerts", label: "Alert sounds" },
                { value: "effects", label: "Effect sounds" },
              ]}
              onChange={(category) => put({ category })}
            />
          </Labelled>
          <Labelled label="To">
            <NumberBox
              label="Volume, 0 to 100"
              unit="%"
              min={0}
              max={100}
              value={typeof p.volume === "number" ? p.volume : 50}
              onCommit={(n) => n !== null && put({ volume: n })}
            />
          </Labelled>
        </>
      );
    case "counter.add":
    case "counter.subtract":
    case "counter.set":
    case "counter.reset":
    case "counter.show":
      return (
        <>
          <Labelled label="Counter">
            <TextBox label="Counter's name" focusKey={focus} value={str(p.counter)} placeholder="Deaths" onChange={(v) => put({ counter: v })} />
          </Labelled>
          {(node.action === "counter.add" || node.action === "counter.subtract") && (
            <Labelled label="By">
              <TextBox
                label="By how much (empty for the counter's own step)"
                value={typeof p.amount === "number" || typeof p.amount === "string" ? String(p.amount) : ""}
                placeholder="1"
                onChange={(v) => put({ amount: v.trim() === "" ? undefined : /^\d+$/.test(v.trim()) ? Number(v.trim()) : v })}
              />
            </Labelled>
          )}
          {node.action === "counter.show" && (
            <Labelled label="Do">
              <SelectBox
                label="Show or hide"
                value={str(p.to) || "toggle"}
                choices={[
                  { value: "on", label: "Show it on stream" },
                  { value: "off", label: "Hide it" },
                  { value: "toggle", label: "Switch it: show if hidden, hide if shown" },
                ]}
                onChange={(to) => put({ to })}
              />
            </Labelled>
          )}
          {node.action === "counter.set" && (
            <Labelled label="To">
              <TextBox
                label="The number, or a placeholder such as {1}"
                value={typeof p.value === "number" || typeof p.value === "string" ? String(p.value) : ""}
                onChange={(v) => put({ value: /^-?\d+$/.test(v.trim()) ? Number(v.trim()) : v })}
              />
            </Labelled>
          )}
        </>
      );
    case "wheel.spin":
      return (
        <>
          <Labelled label="Wheel">
            <WheelStepPick focusKey={focus} value={str(p.wheel)} onChange={(wheel) => put({ wheel })} />
          </Labelled>
          <p className="small dim">The next step waits until the wheel has landed. To act on the result, make a rule for "The wheel lands".</p>
        </>
      );
    // Decision 68 (S-17): giveaways and the Coins raffle.
    case "giveaway.run":
      return (
        <>
          <Labelled label="Giveaway">
            <GiveawayStepPick focusKey={focus} value={str(p.giveaway)} onChange={(giveaway) => put({ giveaway })} />
          </Labelled>
          <p className="small dim">It opens entries and sends the opening line. Nothing happens if another giveaway or a Coins raffle is running.</p>
        </>
      );
    case "giveaway.close":
      return (
        <p className="small dim">Closes entries to the giveaway that is open. The winner is drawn on the dashboard, or by a "Draw a giveaway winner" step.</p>
      );
    case "giveaway.draw":
      return (
        <p className="small dim">
          Draws a winner from everyone in, closing entries first if they are open. You accept the winner on the dashboard, where you can draw again.
        </p>
      );
    case "raffle.start":
      return (
        <>
          <Labelled label="Pot">
            <NumberBox
              label="The pot, or empty for the raffle's own"
              focusKey={focus}
              value={typeof p.pot === "number" ? p.pot : null}
              min={1}
              max={1_000_000_000}
              allowEmpty
              onCommit={(pot) => put({ pot: pot ?? undefined })}
            />
          </Labelled>
          <Labelled label="Open for">
            <NumberBox
              label="Seconds open, or empty for the raffle's own"
              value={typeof p.seconds === "number" ? p.seconds : null}
              min={5}
              max={600}
              unit="seconds"
              allowEmpty
              onCommit={(seconds) => put({ seconds: seconds ?? undefined })}
            />
          </Labelled>
          <p className="small dim">
            Left empty, the pot and time are the ones set on Games, and the pot is never more than the largest pot. <a href="#games/raffle">Raffle settings</a>
          </p>
        </>
      );
    case "overlay.countdown.start":
      return (
        <>
          <Labelled label="Countdown">
            <TextBox
              label="The countdown's label on stream"
              focusKey={focus}
              value={str(p.countdown)}
              placeholder="Nether trip in"
              onChange={(v) => put({ countdown: v })}
            />
          </Labelled>
          <Labelled label="For">
            <TextBox
              label="How many seconds, or a placeholder such as {1}"
              value={typeof p.seconds === "number" || typeof p.seconds === "string" ? String(p.seconds) : ""}
              placeholder="300"
              onChange={(v) => put({ seconds: /^\d+$/.test(v.trim()) ? Number(v.trim()) : v })}
            />
          </Labelled>
          <p className="small dim">Seconds. It starts again from now, and the overlay shows it at once. A test run does not start it.</p>
        </>
      );
    case "rule.run": {
      const current = str(p.rule);
      const choices = api.otherRules.map((r) => ({ value: r.id, label: r.name }));
      return (
        <>
          <Labelled label="Run">
            <SelectBox label="Which command or rule to run" focusKey={focus} wide="line" value={current} choices={choices} onChange={(rule) => put({ rule })} />
          </Labelled>
          <label className="check">
            <input className="box" type="checkbox" checked={p.wait === false} onChange={(e) => put({ wait: e.currentTarget.checked ? false : undefined })} />
            <span>Carry on without waiting for it to finish</span>
          </label>
          <p className="small dim">Its checks still apply. A rule never runs itself again in the same chain.</p>
        </>
      );
    }
    case "log":
      return <MessageBox label="Line to write" focusKey={focus} value={str(p.message)} onChange={(message) => put({ message })} />;
    default:
      return <p className="small dim">This action's settings are kept as they are.</p>;
  }
}
