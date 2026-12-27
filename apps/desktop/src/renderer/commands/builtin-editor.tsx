/**
 * S-29, the built-in command settings (Studio › Commands › Built in), built to the approved mock-up
 * (docs/v2/mockups/studio.html, S-29). One page for each of !title, !game, !clip, !marker and
 * !song, with !permit and !schedule beside them, as tabs at the top (one Tab stop; the arrow keys move between them and open each).
 * Decision record 63 adds !watchtime, !firstseen and !messages (S-29-lookups) as a second group, "About themselves", after them,
 * and "Or anyone with" under each one's own Who can (the streamer's roles, as S-13-roles draws them).
 *
 * Every field saves by itself: switches and choices at once; replies and waits when they lose focus,
 * on Enter or a moment after typing stops. The Core checks each change and its words show under the
 * field. The "In chat" panel shows what chat would see with the settings as they are.
 */
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from "react";
import {
  BUILTIN_LIMITS,
  BUILTIN_LOOKUP_IDS,
  type BuiltinCommand,
  type BuiltinCommandId,
  type BuiltinCommandSaveParams,
  type BuiltinLookupId,
} from "@showsteward/protocol";
import { Badge, Button, EditorFooter, Icon, InsertChips, PageHeader, Segmented, SettingRow, Switch, spell } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { studioCrumbs } from "../studio/studio-routes.js";
import { useSavedText } from "../shell/saved-text.js";
import {
  askChoices,
  BUILTIN_INFO,
  BUILTIN_TAB_IDS,
  builtinRoute,
  chatForms,
  isLookup,
  notAllowedLine,
  readWait,
  roleLetInLine,
  ROLES_HELP,
  sampleReply,
  usedLine,
  VARIABLE_HELP,
  whoCanCell,
  whoChoices,
} from "./builtin-format.js";
import { useBuiltinCommands, type BuiltinData } from "./builtin-list.js";
import { ErrorLine, invalidProps } from "./commands-ui.js";
import { OwnRolesPicker, pickedRoleNames, useOwnRoles } from "./own-roles.js";

type SaveState = "idle" | "saving" | "saved" | "failed";

/** Each lookup's "Click to insert" chips, in the mock-up's order (S-29-lookups). */
const LOOKUP_VARIABLES: Readonly<Record<BuiltinLookupId, readonly string[]>> = {
  watchtime: ["user", "watchtime", "firstseen", "streams", "messages"],
  firstseen: ["user", "firstseen", "streams", "watchtime", "messages"],
  messages: ["user", "messages", "streams", "firstseen", "watchtime"],
};

/** "[mods] and you", "[subs], VIPs, mods and you", "Everyone"; with roles picked, "[mods] and you, Friend, Artist" (as S-12 says it). */
function WhoCan({ level, roles = [] }: { level: string; roles?: readonly string[] }): ReactElement {
  const cell = whoCanCell(level);
  return (
    <>
      {cell.badges.map((b) => (
        <Badge key={b} kind={b}>
          {b === "sub" ? "subs" : b === "vip" ? "VIPs" : "mods"}
        </Badge>
      ))}
      {cell.words}
      {level !== "everyone" && roles.length > 0 ? `, ${roles.join(", ")}` : null}
    </>
  );
}

interface Speaker {
  name: string;
  bot: boolean;
}

/** Saves some of a built-in's fields, saying so in the footer; null when saved, else the Core's words. */
async function saveBuiltin(
  data: BuiltinData,
  id: BuiltinCommandId,
  params: Omit<BuiltinCommandSaveParams, "id">,
  setSaveState: (state: SaveState) => void,
): Promise<string | null> {
  setSaveState("saving");
  const problem = await data.save({ id, ...params });
  setSaveState(problem ? "failed" : "saved");
  return problem;
}

/** The page's own On switch, in its header: shown at once, put back if the Core says no. */
function BuiltinOn({ command, data, onSaveState }: { command: BuiltinCommand; data: BuiltinData; onSaveState: (state: SaveState) => void }): ReactElement {
  const [on, setOn] = useState(command.enabled);
  useEffect(() => setOn(command.enabled), [command.enabled]);
  return (
    <Switch
      label={`!${command.name} on`}
      words
      on={on}
      onChange={(enabled) => {
        setOn(enabled);
        void saveBuiltin(data, command.id, { enabled }, onSaveState).then((problem) => {
          if (problem) setOn(!enabled);
        });
      }}
    />
  );
}

/** One command's page. */
function BuiltinPage({
  command,
  data,
  speaker,
  onSaveState,
}: {
  command: BuiltinCommand;
  data: BuiltinData;
  speaker: Speaker;
  onSaveState: (state: SaveState) => void;
}): ReactElement {
  const uid = useId();
  const ids = (key: string): string => `${uid}-${key}`;
  const id = command.id;
  const name = `!${command.name}`;
  const save = (params: Omit<BuiltinCommandSaveParams, "id">): Promise<string | null> => saveBuiltin(data, id, params, onSaveState);

  const reply = useSavedText(command.reply, (text) => save({ reply: text }), name);
  const askReply = useSavedText(command.askReply, (text) => save({ askReply: text }), name);
  // !clip's wait, and each lookup's (for each person), are typed in minutes.
  const unit = id === "clip" || isLookup(id) ? 60 : 1;
  const wait = useSavedText(
    String(Math.round(command.waitSeconds / unit)),
    async (text) => {
      const read = readWait(text, unit);
      if ("error" in read) return read.error;
      return save({ waitSeconds: read.seconds });
    },
    name,
  );
  // Shown at once, as the On switch is; the Core's answer then confirms it (or puts it back).
  const [marker, setMarker] = useState(command.alsoMarker);
  useEffect(() => setMarker(command.alsoMarker), [command.alsoMarker]);
  // S-29 "Or anyone with" (decision record 63, as in S-13): shown at once, then the Core's answer confirms it or puts it
  // back. The picker builds a second quick tick on the first (lesson 48), so this follows the Core only when it changes.
  const ownRoles = useOwnRoles();
  const savedRoles = command.roles.join(",");
  const [roles, setRoles] = useState<string[]>(() => [...command.roles]);
  useEffect(() => setRoles(savedRoles ? savedRoles.split(",") : []), [savedRoles]);
  const roleNames = pickedRoleNames(roles, ownRoles);
  const changeRoles = (next: string[]): void => {
    setRoles(next);
    void save({ roles: next }).then((problem) => {
      if (problem) setRoles(savedRoles ? savedRoles.split(",") : []);
    });
  };
  const [aliasError, setAliasError] = useState<string | null>(null);
  const [aliasOpen, setAliasOpen] = useState(false);
  const aliasDone = useRef(false);
  const addAlias = useRef<HTMLButtonElement>(null);

  // ---------- parts ----------
  const lastFocused = useRef<{ field: "reply" | "askReply"; el: HTMLInputElement } | null>(null);
  const insert = (token: string): void => {
    const target = lastFocused.current ?? null;
    const field = target?.field === "askReply" ? askReply : reply;
    const el = target?.el;
    const text = field.value;
    const at = el ? (el.selectionStart ?? text.length) : text.length;
    const end = el ? (el.selectionEnd ?? at) : at;
    const next = `${text.slice(0, at)}${token}${text.slice(end)}`;
    field.set(next);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(at + token.length, at + token.length);
    });
  };
  const vars = (list: readonly string[]): ReactElement => (
    // As the shared box that takes variables (decision 62, UX-122): "Insert", five chips, then more. One row serves both boxes, so the boxes stay single lines.
    <InsertChips lead="Insert" first={5} values={list.map((v) => ({ token: `{${v}}`, help: VARIABLE_HELP[v] ?? v }))} onInsert={insert} />
  );
  const replyBox = (field: typeof reply, key: "reply" | "askReply", label: string, help?: string): ReactElement => (
    <div className="field">
      <label htmlFor={ids(key)}>{label}</label>
      <input
        id={ids(key)}
        className="input"
        maxLength={BUILTIN_LIMITS.maxReplyLength}
        {...field.bind}
        onFocus={(event) => {
          lastFocused.current = { field: key, el: event.currentTarget };
          field.bind.onFocus();
        }}
        {...invalidProps(ids(`${key}-err`), field.error, help ? ids(`${key}-help`) : undefined)}
      />
      <ErrorLine id={ids(`${key}-err`)} text={field.error} />
      {help && (
        <span className="help" id={ids(`${key}-help`)}>
          {help}
        </span>
      )}
    </div>
  );
  const waitBox = (label: string, after: string, help: string): ReactElement => (
    <div className="field">
      <label htmlFor={ids("wait")}>{label}</label>
      <div className="row ctr-num-row">
        <input
          id={ids("wait")}
          className="input num ctr-num"
          inputMode="numeric"
          {...wait.bind}
          {...invalidProps(ids("wait-err"), wait.error, ids("wait-help"))}
        />
        <span className="muted small">{after}</span>
      </div>
      <ErrorLine id={ids("wait-err")} text={wait.error} />
      <span className="help" id={ids("wait-help")}>
        {help}
      </span>
    </div>
  );
  // The command's own level ("who") takes roles beside it, as S-13's Who can use it does; "Who can ask for it" doesn't.
  const levelSeg = (label: string, choices: { value: string; label: string }[], value: string, field: "who" | "askBy", help?: string): ReactElement => {
    const withRoles = field === "who";
    // Where Everyone is a choice, the mock-up's line says roles go with the others (S-29-lookups).
    const helpText = withRoles && choices.some((c) => c.value === "everyone") ? [help, ROLES_HELP].filter(Boolean).join(" ") : help;
    return (
      <div className="field">
        <span className="label">{label}</span>
        <Segmented
          label={label}
          className="ctr-who"
          value={choices.findIndex((c) => c.value === value)}
          options={choices.map((c) => ({ label: c.label }))}
          onChange={(i) => {
            const level = choices[i]?.value;
            if (level && level !== value) void save({ [field]: level });
          }}
        />
        {/* Kept, unused, while Everyone is chosen, as in S-13. */}
        {withRoles && value !== "everyone" && <OwnRolesPicker picked={roles} what={label} onChange={changeRoles} />}
        {helpText && <span className="help">{helpText}</span>}
      </div>
    );
  };

  function finishAlias(input: HTMLInputElement, keep: boolean): void {
    const word = input.value.trim().replace(/^!+/, "").toLowerCase();
    setAliasOpen(false);
    requestAnimationFrame(() => addAlias.current?.focus());
    if (!keep || !word || command.aliases.includes(word)) return;
    void save({ aliases: [...command.aliases, word] }).then(setAliasError);
  }
  const aliasField = (
    <div className="field">
      <label id={ids("alias-label")}>Also works as</label>
      <div
        className="row wrap cmd-aliases"
        role="group"
        aria-labelledby={ids("alias-label")}
        {...invalidProps(ids("alias-err"), aliasError, id === "title" ? ids("alias-help") : undefined)}
      >
        {command.aliases.map((alias) => (
          <span key={alias} className="chip mono">
            {`!${alias}`}
            <button
              className="cmd-chip-x hit"
              type="button"
              aria-label={`Remove !${alias}`}
              onClick={() => {
                void save({ aliases: command.aliases.filter((a) => a !== alias) }).then(setAliasError);
                requestAnimationFrame(() => addAlias.current?.focus());
              }}
            >
              <Icon name="x" size="sm" />
            </button>
          </span>
        ))}
        {aliasOpen ? (
          <input
            className="input mono cmd-alias-input"
            type="text"
            autoComplete="off"
            spellCheck="false"
            maxLength={60}
            aria-label={`Another name for ${name}`}
            placeholder="!name"
            ref={(el) => {
              if (el && !aliasDone.current) el.focus();
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                aliasDone.current = true;
                finishAlias(event.currentTarget, event.key === "Enter");
              }
            }}
            onBlur={(event) => {
              if (aliasDone.current) return;
              aliasDone.current = true;
              finishAlias(event.currentTarget, true);
            }}
          />
        ) : (
          <button
            ref={addAlias}
            className="btn ghost sm"
            type="button"
            onClick={() => {
              aliasDone.current = false;
              setAliasOpen(true);
            }}
          >
            <Icon name="plus" size="sm" />
            <span>Add</span>
          </button>
        )}
      </div>
      <ErrorLine id={ids("alias-err")} text={aliasError} />
      {id === "title" && (
        <span className="help" id={ids("alias-help")}>
          The name !title itself can't be changed. Switch the command off to free it.
        </span>
      )}
    </div>
  );

  const forms = (
    <div className="panel ctr-forms-panel">
      <table className="table forms ctr-forms">
        <caption className="sr-only">What viewers can type</caption>
        <thead>
          <tr>
            <th scope="col">Typed in chat</th>
            <th scope="col">What happens</th>
            <th scope="col">Who can</th>
          </tr>
        </thead>
        <tbody>
          {chatForms(id).map((form, i, all) => {
            // Rows that share who can are joined in one cell, as the mock-up does for !marker.
            const firstOfWho = all.findIndex((f) => f.by === form.by) === i;
            const span = all.filter((f) => f.by === form.by).length;
            const shareCell = id === "marker";
            return (
              <tr key={form.typed}>
                <td className="mono">{form.typed}</td>
                <td className="small">{form.what}</td>
                {(!shareCell || firstOfWho) && (
                  <td className="small" rowSpan={shareCell && span > 1 ? span : undefined}>
                    {form.by === "ask" ? <WhoCan level={command.askBy} /> : <WhoCan level={command.who} roles={roleNames} />}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  let main: ReactNode;
  if (id === "title")
    main = (
      <>
        <div className="sect">
          {aliasField}
          {forms}
          {levelSeg("Who can change it", whoChoices(id), command.who, "who", "You can always change it. Anyone else who tries gets no reply.")}
          {levelSeg("Who can ask for it", askChoices(), command.askBy, "askBy")}
        </div>
        <div className="sect">
          <h2 className="sec-title">Replies</h2>
          {replyBox(reply, "reply", "When it is changed")}
          {replyBox(askReply, "askReply", "When someone asks")}
          {vars(["title", "user", "game"])}
          {waitBox("Wait between changes", "seconds", "Stops two mods changing it at once. Asking never waits.")}
        </div>
      </>
    );
  else if (id === "game")
    main = (
      <div className="sect">
        {aliasField}
        {forms}
        {levelSeg("Who can change it", whoChoices(id), command.who, "who")}
        {replyBox(reply, "reply", "When it is changed")}
      </div>
    );
  else if (id === "clip")
    main = (
      <div className="sect">
        {forms}
        {levelSeg("Who can use it", whoChoices(id), command.who, "who", "Each choice includes the ones to its right.")}
        {waitBox(
          "Wait between clips",
          Math.round(command.waitSeconds / 60) === 1 ? "minute, for everyone" : "minutes, for everyone",
          "One moment makes one clip, however many people type !clip.",
        )}
        <div className="field">
          {replyBox(reply, "reply", "Reply")}
          {vars(["user", "clip_url"])}
        </div>
        <SettingRow
          toggles
          className="bi-marker-setting"
          title="Also add a stream marker"
          text="So the moment is easy to find in the video afterwards."
          control={(names) => (
            <Switch
              {...names}
              on={marker}
              onChange={(next) => {
                setMarker(next);
                void save({ alsoMarker: next }).then((problem) => {
                  if (problem) setMarker(!next);
                });
              }}
            />
          )}
        />
      </div>
    );
  else if (id === "song")
    main = (
      <div className="sect">
        {aliasField}
        {forms}
        {levelSeg("Who can use it", whoChoices(id), command.who, "who", "Each choice includes the ones to its right.")}
        {waitBox("Wait between answers", "seconds, for everyone", "One answer does for everyone who asks at once.")}
        <div className="field">
          {replyBox(reply, "reply", "Reply")}
          {vars(["title", "artist", "album", "user"])}
        </div>
      </div>
    );
  else if (id === "schedule")
    main = (
      <div className="sect">
        {aliasField}
        {forms}
        {levelSeg("Who can use it", whoChoices(id), command.who, "who", "Each choice includes the ones to its right.")}
        {waitBox("Wait between answers", "seconds, for everyone", "One answer does for everyone who asks at once.")}
        <div className="field">
          {replyBox(reply, "reply", "Reply")}
          {vars(["next_stream", "title", "game", "user"])}
        </div>
      </div>
    );
  else if (isLookup(id)) {
    const minutes = Math.round(command.waitSeconds / 60);
    main = (
      <div className="sect">
        {aliasField}
        {forms}
        {levelSeg("Who can use it", whoChoices(id), command.who, "who", "Each choice includes the ones to its right.")}
        {replyBox(reply, "reply", "Reply")}
        {id === "watchtime" && replyBox(askReply, "askReply", "When there's nothing yet")}
        {vars(LOOKUP_VARIABLES[id])}
        {waitBox("Wait for each person", minutes === 1 ? "minute" : "minutes", "Asking again sooner gets no reply, so one viewer can't fill chat.")}
      </div>
    );
  } else if (id === "permit")
    main = (
      <div className="sect">
        {aliasField}
        {forms}
        {levelSeg("Who can use it", whoChoices(id), command.who, "who")}
        <div className="field">
          {replyBox(reply, "reply", "Reply", "Leave it empty to let links through without a reply.")}
          {vars(["viewer", "user"])}
        </div>
      </div>
    );
  else
    main = (
      <div className="sect">
        {forms}
        {levelSeg("Who can use it", whoChoices(id), command.who, "who")}
        {replyBox(reply, "reply", "Reply", "Leave it empty to add markers without a reply.")}
      </div>
    );

  // ---------- "In chat" ----------
  const lines: ReactElement[] = [];
  let lastTime = "20:41";
  const line = (time: string, who: ReactNode, text: string, sys = false): void => {
    lastTime = time;
    lines.push(
      <div className={sys ? "chat-line sys" : "chat-line"} key={lines.length}>
        <time className="chat-time">{time}</time>
        <div className="chat-body">
          {who}
          {text}
        </div>
      </div>,
    );
  };
  const you = (
    <>
      <Badge kind={speaker.bot ? "plain" : "host"}>{speaker.bot ? "bot" : "you"}</Badge>
      <span className="chat-who cmd-speaker">{speaker.name}</span>
      {": "}
    </>
  );
  const viewer = (badge: "mod" | "sub" | null, who: string, colour: string): ReactNode => (
    <>
      {badge && <Badge kind={badge}>{badge}</Badge>}
      <span className="chat-who chat-named" style={{ "--who": colour } as CSSProperties}>
        {who}
      </span>
      {": "}
    </>
  );
  const mod = viewer("mod", "PixelWarden", "#8ef6ff");
  let refusal: string | null = null;
  if (id === "title") {
    const title = "Nether tonight! Building the portal room | !commands";
    line("20:12", mod, `${name} ${title}`);
    const changed = sampleReply(command.reply, { title, user: "PixelWarden", game: "Minecraft" });
    if (changed) line("20:12", you, changed);
    line("20:14", viewer(null, "mossy_owl", "#b8ffcf"), name);
    const asked = sampleReply(command.askReply, { title, user: "mossy_owl", game: "Minecraft" });
    if (notAllowedLine(command.askBy, "mossy_owl")) line("20:14", null, notAllowedLine(command.askBy, "mossy_owl") ?? "", true);
    else if (asked) line("20:14", you, asked);
    line("20:15", viewer(null, "tin_can_tom", "#ffd27a"), `${name} lol`);
    line("20:15", null, notAllowedLine(command.who, "tin_can_tom") ?? "", true);
    refusal = "That title is longer than Twitch allows (140 characters).";
  } else if (id === "game") {
    line("21:30", mod, `${name} just chatting`);
    const changed = sampleReply(command.reply, { game: "Just Chatting", user: "PixelWarden" });
    if (changed) line("21:30", you, changed);
    line("21:41", mod, `${name} zzzxq`);
    line("21:41", you, 'Twitch has no category like "zzzxq". The category is still Just Chatting.');
  } else if (id === "clip") {
    line("21:02", viewer("sub", "alexplays", "#ff8fc4"), name);
    const clipped = sampleReply(command.reply, { user: "alexplays", clip_url: "clips.twitch.tv/CosyCreeperFalls" });
    if (clipped) line("21:02", you, clipped);
    line("21:02", viewer("sub", "DeeDeeBricks", "#ffb38a"), name);
    line(
      "21:02",
      null,
      `Nothing happens: a clip was made less than ${command.waitSeconds >= 120 ? `${Math.round(command.waitSeconds / 60)} minutes` : "a minute"} ago`,
      true,
    );
    line("23:10", viewer("sub", "alexplays", "#ff8fc4"), name);
    line("23:10", you, "Clips work only while the stream is live.");
  } else if (id === "song") {
    line("20:41", viewer(null, "mossy_owl", "#b8ffcf"), name);
    const asked = sampleReply(command.reply, { title: "Hollow Log", artist: "Low Tide Club", album: "Driftwood", user: "mossy_owl" });
    if (notAllowedLine(command.who, "mossy_owl")) line("20:41", null, notAllowedLine(command.who, "mossy_owl") ?? "", true);
    else if (asked) line("20:41", you, asked);
    line("23:10", viewer("sub", "alexplays", "#ff8fc4"), name);
    line("23:10", you, "No music is playing on stream right now.");
  } else if (id === "schedule") {
    line("20:41", viewer(null, "mossy_owl", "#b8ffcf"), name);
    const asked = sampleReply(command.reply, {
      next_stream: "Wednesday 6 January at 19:00 UK time",
      title: "Building the nether hub",
      game: "Minecraft",
      user: "mossy_owl",
    });
    if (notAllowedLine(command.who, "mossy_owl")) line("20:41", null, notAllowedLine(command.who, "mossy_owl") ?? "", true);
    else if (asked) line("20:41", you, asked);
    line("23:10", viewer("sub", "alexplays", "#ff8fc4"), name);
    line("23:10", you, "No stream is on the schedule right now.");
  } else if (id === "permit") {
    line("20:47", mod, `${name} alexplays`);
    const allowed = sampleReply(command.reply, { viewer: "alexplays", user: "PixelWarden" });
    if (allowed) line("20:47", you, allowed);
    line("20:47", viewer(null, "alexplays", "#ff8fc4"), "my build from last night imgur.com/a/8x2k");
    line("20:49", viewer(null, "alexplays", "#ff8fc4"), "and this one imgur.com/a/9zq1");
    line("20:49", null, "Deleted: only one link was allowed", true);
  } else if (isLookup(id)) {
    // The mock-up's examples (S-29-lookups); the reply as typed, filled in for one asker.
    const ask = (time: string, who: ReactNode, viewerName: string, values: Readonly<Record<string, string>>): void => {
      line(time, who, name);
      const refused = notAllowedLine(command.who, viewerName);
      const said = sampleReply(command.reply, { user: viewerName, ...values });
      if (refused) line(time, null, refused, true);
      else if (said) line(time, you, said);
    };
    if (id === "watchtime") {
      const owl = viewer(null, "mossy_owl", "#b8ffcf");
      ask("20:52", owl, "mossy_owl", { watchtime: "38 hours 20 minutes", firstseen: "3 Mar 2026", streams: "41", messages: "1,204" });
      ask("20:53", viewer(null, "new_neighbour", "#6fd8ee"), "new_neighbour", {
        watchtime: "25 minutes",
        firstseen: "22 Dec 2026",
        streams: "1",
        messages: "3",
      });
      if (!notAllowedLine(command.who, "mossy_owl") && command.waitSeconds > 0) {
        const soon = command.waitSeconds >= 120;
        line(soon ? "20:54" : "20:52", owl, name);
        line(soon ? "20:54" : "20:52", null, `Nothing happens: mossy_owl asked ${soon ? "2 minutes" : "a moment"} ago`, true);
      }
    } else if (id === "firstseen") {
      ask("21:05", viewer("sub", "alexplays", "#ff8fc4"), "alexplays", {
        firstseen: "11 Jan 2026",
        streams: "96",
        watchtime: "212 hours 5 minutes",
        messages: "4,870",
      });
    } else {
      ask("21:12", viewer("sub", "DeeDeeBricks", "#ffb38a"), "DeeDeeBricks", {
        messages: "2,318",
        streams: "57",
        firstseen: "9 Feb 2026",
        watchtime: "120 hours",
      });
    }
  } else {
    line("22:15", mod, `${name} boss down`);
    const added = sampleReply(command.reply, { uptime: "3:12:07", user: "PixelWarden" });
    if (added) line("22:15", you, added);
  }
  // S-13-roles' last line, with this command's level and the first role picked: somebody a role lets in. Somebody
  // new, as mossy_owl may already have been turned away above.
  const letIn = roleNames[0] ? roleLetInLine(command.who, "friendly_fern", roleNames[0]) : null;
  const typedByWho = chatForms(id).find((f) => f.by === "who")?.typed;
  if (letIn && typedByWho) {
    const at = lastTime;
    line(at, viewer(null, "friendly_fern", "#6fbf73"), typedByWho);
    line(at, null, letIn, true);
  }

  return (
    <>
      <div className="ed">
        <div>{main}</div>
        <aside className="ed-side" aria-label="In chat">
          <h2 className="panel-title">In chat</h2>
          <div className="card cmd-chat">{lines}</div>
          {refusal && (
            <div className="card col bi-refusal">
              <h3>If Twitch says no</h3>
              <div className="chat-line bi-refusal-line">
                <div className="chat-body">
                  {you}
                  {refusal}
                </div>
              </div>
            </div>
          )}
          {isLookup(id) && (
            <div className="card col bi-never">
              <h3>Never said in chat</h3>
              <span className="small muted">Your notes and your roles. A lookup reads only the dates and counts in Viewers, and only the asker's own.</span>
            </div>
          )}
          <p className="small dim">
            {id === "title"
              ? "Replies come from your own account, or your bot account if you set one up."
              : id === "clip"
                ? "Clips are made on your channel by Twitch and listed in your Twitch clips. Activity lists each one with who asked."
                : id === "firstseen"
                  ? 'For someone here before ShowSteward kept dates, {firstseen} reads "before 11 Jan 2026".'
                  : null}
          </p>
        </aside>
      </div>
    </>
  );
}

/** #commands/built-in/<id>: S-29. */
export function BuiltinEditor({ id }: { id: BuiltinCommandId }): ReactElement {
  const bridge = useBridge();
  const data = useBuiltinCommands(bridge);
  const [speaker, setSpeaker] = useState<Speaker>({ name: "you", bot: false });
  const [saveState, setSaveState] = useState<SaveState>("idle");

  useEffect(() => {
    void (async () => {
      try {
        const [auth, chat] = await Promise.all([bridge.request("twitch.getAuth", {}), bridge.request("chat.getState", {})]);
        const bot = chat.automaticFrom === "bot" && auth.bot.account;
        const who = bot ? auth.bot.account : auth.broadcaster.account;
        if (who) setSpeaker({ name: who.displayName || who.login, bot: Boolean(bot) });
      } catch {
        // Not connected: the preview says "you".
      }
    })();
  }, [bridge]);

  const command = data.state.kind === "ready" ? data.state.list.commands.find((c) => c.id === id) : undefined;
  const index = BUILTIN_TAB_IDS.indexOf(id);
  const lookupIndex = (BUILTIN_LOOKUP_IDS as readonly BuiltinCommandId[]).indexOf(id);
  const name = `!${command?.name ?? id}`;
  const [now] = useState(() => Date.now());

  // The header and the tabs stay in place as the tabs change the page, so the keys stay on the tabs.
  return (
    <section className="cmd-editor bi-editor" aria-labelledby="builtin-page-title">
      <div className="cmd-ed-body">
        <PageHeader
          crumbs={studioCrumbs("commands", { label: name, asWritten: true })}
          title={<span className="mono">{name}</span>}
          headingId="builtin-page-title"
          lead={
            command ? (
              <>
                {spell(BUILTIN_INFO[id].about)} {command.uses > 0 ? usedLine(command, now) : null}
              </>
            ) : undefined
          }
          actions={command ? <BuiltinOn key={id} command={command} data={data} onSaveState={setSaveState} /> : undefined}
        />
        <div className="row bi-tabs">
          <Segmented
            label="Built-in command"
            value={index}
            options={BUILTIN_TAB_IDS.map((c) => ({ label: `!${c}` }))}
            onChange={(i) => {
              const next = BUILTIN_TAB_IDS[i];
              if (next) location.hash = builtinRoute(next);
            }}
          />
          {/* S-29-lookups: viewers asking about themselves, as a group of their own after the others. */}
          <span className="row bi-tabs-about">
            <span className="small muted bi-tabs-label">About themselves</span>
            <Segmented
              label="Built-in commands about the viewer who asks"
              value={lookupIndex}
              options={BUILTIN_LOOKUP_IDS.map((c) => ({ label: `!${c}` }))}
              onChange={(i) => {
                const next = BUILTIN_LOOKUP_IDS[i];
                if (next) location.hash = builtinRoute(next);
              }}
            />
          </span>
        </div>
        {command ? (
          <BuiltinPage key={id} command={command} data={data} speaker={speaker} onSaveState={setSaveState} />
        ) : data.state.kind === "error" ? (
          <div className="empty">
            <Icon name="command" size="xl" />
            <b>The built-in commands could not be loaded</b>
            <p>ShowSteward's background service did not answer. They load again as soon as it does.</p>
            <Button label="Try again" size="sm" onClick={() => void data.reload()} />
          </div>
        ) : (
          <div className="empty">
            <span className="spinner" aria-hidden="true" />
            <p>Loading…</p>
          </div>
        )}
      </div>
      <EditorFooter
        start={<span className="small muted">Built-in commands can't be deleted. Switch one off to stop it.</span>}
        status={saveState === "saving" ? "Saving…" : saveState === "failed" ? "Not saved" : saveState === "saved" ? "Saved a moment ago" : "Saved"}
        tone={saveState === "failed" ? "bad" : saveState === "saved" ? "saved" : "quiet"}
        primary={
          <a className="btn primary" href="#commands">
            Done
          </a>
        }
      />
    </section>
  );
}
