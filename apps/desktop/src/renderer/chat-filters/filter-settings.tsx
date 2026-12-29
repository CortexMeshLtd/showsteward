/**
 * S-35, one filter's settings (Studio › Safety › Chat filters › Change), mock-up
 * docs/v2/mockups/studio.html "S-35": the four filters as tabs, each with its switch, what it lets
 * through and what ShowSteward says. Everything saves as it is changed, and works on a filter that
 * is off too. The swear words are covered until "Show the words", and again when the page is left.
 */
import { useEffect, useId, useState, type ReactElement, type ReactNode } from "react";
import {
  CAPITALS_PERCENT,
  CAPITALS_SHORTEST,
  CHAT_FILTER_LIMITS,
  PERMIT_SECONDS,
  SWEAR_LEVELS,
  type ChatFilterId,
  type SwearLevel,
} from "@showsteward/protocol";
import { Button, Chip, Icon, PageColumns, PageHeader, Segmented, SettingRow, Switch, useToaster } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { ClashQuestions, useBuiltinCommands } from "../commands/builtin-list.js";
import { useSavedText } from "../shell/saved-text.js";
import { studioCrumbs } from "../studio/studio-routes.js";
import { BLOCKED_WORDS_ROUTE, changeSays, FILTER_TABS, filterRoute, FILTERS, LEVELS, minutes, readMost, switchFilter } from "./chat-filters-format.js";
import { FiltersNotice, type FiltersPageProps } from "./chat-filters-view.js";
import { ChipList, Choice } from "./parts.js";

export function FilterSettingsPage({ filter, ...props }: FiltersPageProps & { filter: ChatFilterId }): ReactElement {
  const { data, state, offline } = props;
  const { name, about } = FILTERS[filter];
  let settings: ReactElement;
  switch (filter) {
    case "links":
      settings = <LinksSettings {...props} />;
      break;
    case "swearing":
      settings = <SwearingSettings {...props} />;
      break;
    case "capitals":
      settings = <CapitalsSettings {...props} />;
      break;
    case "emotes":
      settings = <EmotesSettings {...props} />;
      break;
  }
  return (
    <section className="cf-page" aria-labelledby="cf-filter-title">
      <PageHeader
        title={name}
        headingId="cf-filter-title"
        lead={about}
        crumbs={studioCrumbs("chat-filters", { label: name })}
        actions={
          <Switch
            words
            label={`${name} filter`}
            on={state.settings[filter].on}
            disabled={offline}
            onChange={(on) => void data.save(switchFilter(filter, on))}
          />
        }
      />
      <div className="row cf-tabs">
        <Segmented
          label="Filter"
          className="cf-seg"
          value={FILTER_TABS.indexOf(filter)}
          options={FILTER_TABS.map((id) => ({
            label: (
              <>
                <Icon name={FILTERS[id].icon} size="sm" /> {FILTERS[id].name}
              </>
            ),
          }))}
          onChange={(i) => {
            const next = FILTER_TABS[i];
            if (next) location.hash = filterRoute(next);
          }}
        />
      </div>
      <PageColumns key={filter}>
        <FiltersNotice data={data} state={state} />
        {settings}
      </PageColumns>
    </section>
  );
}

/** "What ShowSteward says": saved when its box is left. */
function SaysRow({ filter, data, state }: FiltersPageProps & { filter: ChatFilterId }): ReactElement {
  const id = useId();
  const says = useSavedText(state.settings[filter].says, (text) => data.saveBox(changeSays(filter, text)), "what ShowSteward says");
  return (
    <SettingRow
      id={id}
      className="cf-says"
      title="What ShowSteward says"
      control={
        <div className="field">
          <input
            className="input"
            aria-labelledby={id}
            maxLength={CHAT_FILTER_LIMITS.maxSays}
            {...says.bind}
            aria-invalid={says.error ? "true" : undefined}
            aria-describedby={says.error ? `${id}-problem` : undefined}
          />
          {says.error && (
            <span className="error" id={`${id}-problem`} role="alert">
              <Icon name="alert" size="sm" /> {says.error}
            </span>
          )}
        </div>
      }
    />
  );
}

// ---------------------------------------------------------------- Links

function LinksSettings(props: FiltersPageProps): ReactElement {
  const { data, state, offline } = props;
  const { links } = state.settings;
  const addSite = async (site: string): Promise<string | null> => {
    const before = data.now()?.links.sites.length ?? 0;
    const problem = await data.saveBox((s) => ({ links: { sites: [...s.links.sites, site] } }));
    // The Core keeps one of each, as it reads them: a pasted link and its site are the same.
    return problem ?? (data.now()?.links.sites.length === before ? "That site is on the list already." : null);
  };
  return (
    <>
      <section className="sec" aria-labelledby="cf-sites">
        <h2 id="cf-sites">Sites anyone can link to</h2>
        <ChipList
          items={links.sites}
          listLabel="Sites anyone can link to"
          placeholder="example.com, or example.com/just-this-page"
          addLabel="Add a site"
          // A site can be pasted as a whole link.
          maxLength={2000}
          most={CHAT_FILTER_LIMITS.maxSites}
          disabled={offline}
          onAdd={addSite}
          onRemove={(site) => void data.save((s) => ({ links: { sites: s.links.sites.filter((x) => x !== site) } }))}
        />
        <p className="small dim">A site covers everything under it. The links you gave in setup are here already.</p>
      </section>
      <section className="sec" aria-labelledby="cf-permit">
        <h2 id="cf-permit">Letting someone post one</h2>
        <div className="card setting-list">
          <PermitRow on={state.permit.on} offline={offline} />
          <SettingRow
            title="How long they have"
            control={(names) => (
              <Choice
                {...names}
                className="cf-w160"
                value={links.permitSeconds}
                options={PERMIT_SECONDS.map((seconds) => ({ value: seconds, label: minutes(seconds) }))}
                disabled={offline}
                onChange={(permitSeconds) => void data.save({ links: { permitSeconds } })}
              />
            )}
          />
        </div>
      </section>
      <div className="card setting-list">
        <SettingRow
          title="Catch links written to get round this"
          text={'"example dot com", "example(.)com"'}
          control={(names) => <Switch {...names} on={links.disguised} disabled={offline} onChange={(disguised) => void data.save({ links: { disguised } })} />}
        />
        <SaysRow filter="links" {...props} />
      </div>
    </>
  );
}

/** !permit is a built-in command (S-12): its switch there and this one are the same, and so is the question when the streamer has a !permit already. */
function PermitRow({ on, offline }: { on: boolean; offline: boolean }): ReactElement {
  const toaster = useToaster();
  const builtins = useBuiltinCommands(useBridge());
  const command = builtins.state.kind === "ready" ? builtins.state.list.commands.find((c) => c.id === "permit") : undefined;
  /** The switch as just pressed, until the Core has answered. */
  const [pressed, setPressed] = useState<boolean | null>(null);
  const change = async (enabled: boolean): Promise<void> => {
    setPressed(enabled);
    const problem = await builtins.save({ id: "permit", enabled });
    setPressed(null);
    if (problem)
      toaster.show({
        kind: "problem",
        title: enabled ? "!permit was not switched on" : "!permit was not switched off",
        text: problem,
      });
  };
  return (
    <>
      {command && <ClashQuestions commands={[command]} />}
      <SettingRow
        title={<span className="mono">!permit name</span>}
        text="Typed by you or a mod. That viewer's next link is let through."
        control={(names) => (
          <Switch
            label="The !permit command"
            aria-describedby={names["aria-describedby"]}
            on={pressed ?? command?.enabled ?? on}
            disabled={offline}
            onChange={(enabled) => void change(enabled)}
          />
        )}
      />
    </>
  );
}

// ---------------------------------------------------------------- Swearing

function SwearingSettings(props: FiltersPageProps): ReactElement {
  const { data, state, offline } = props;
  const { swearing } = state.settings;
  const id = useId();
  const addWord = async (word: string): Promise<string | null> => {
    const plain = word.replace(/\s+/g, " ");
    const listed = data.now()?.swearing.never.some((x) => x.toLowerCase() === plain.toLowerCase());
    if (listed) return "That word is on the list already.";
    return data.saveBox((s) => ({ swearing: { never: [...s.swearing.never, plain] } }));
  };
  return (
    <>
      <section className="sec" aria-labelledby={`${id}-strict`}>
        <h2 id={`${id}-strict`}>How strict</h2>
        <div className="col cf-levels" role="radiogroup" aria-labelledby={`${id}-strict`}>
          {SWEAR_LEVELS.map((level) => (
            <label className="row" key={level}>
              <input
                className="radio"
                type="radio"
                name={`${id}-level`}
                value={level}
                checked={swearing.level === level}
                disabled={offline}
                aria-labelledby={`${id}-${level}`}
                aria-describedby={`${id}-${level}-text`}
                onChange={() => void data.save({ swearing: { level } })}
              />
              <span>
                <b id={`${id}-${level}`}>{LEVELS[level].label}</b>{" "}
                {level === "everyday" && (
                  <Chip tone="info" className="cf-rec">
                    Recommended
                  </Chip>
                )}
                <span className="small muted" id={`${id}-${level}-text`}>
                  {LEVELS[level].text}
                </span>
              </span>
            </label>
          ))}
        </div>
        <SwearWords level={swearing.level} offline={offline} />
      </section>
      <section className="sec" aria-labelledby={`${id}-never`}>
        <h2 id={`${id}-never`}>Never catch</h2>
        <ChipList
          items={swearing.never}
          listLabel="Words that are never caught"
          placeholder="A word that is fine on your stream"
          addLabel="Add a word that is never caught"
          maxLength={CHAT_FILTER_LIMITS.maxNeverLength}
          most={CHAT_FILTER_LIMITS.maxNever}
          disabled={offline}
          onAdd={addWord}
          onRemove={(word) => void data.save((s) => ({ swearing: { never: s.swearing.never.filter((x) => x !== word) } }))}
        />
        <p className="small dim">
          Words that only contain one, such as Scunthorpe, are left alone already. To block a word of your own, use{" "}
          <a href={BLOCKED_WORDS_ROUTE}>Blocked words</a>.
        </p>
      </section>
      <div className="card setting-list">
        <SaysRow filter="swearing" {...props} />
      </div>
    </>
  );
}

/** "Show the words": the level's whole list, only while it is asked for. */
function SwearWords({ level, offline }: { level: SwearLevel; offline: boolean }): ReactElement {
  const bridge = useBridge();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [words, setWords] = useState<{ level: SwearLevel; list: readonly string[] } | "away" | null>(null);
  useEffect(() => {
    if (!open || offline) return;
    let wanted = true;
    bridge.request("chatFilters.swearWords", { level }).then(
      (r) => wanted && setWords({ level, list: r.words }),
      () => wanted && setWords("away"),
    );
    return () => {
      wanted = false;
    };
  }, [bridge, level, open, offline]);
  let body: ReactNode = null;
  if (open) {
    if (words === "away" || (offline && words === null))
      body = (
        <p className="small muted" role="status">
          The words can't be shown now: ShowSteward's background service is not answering. Try again in a moment.
        </p>
      );
    else if (words === null || words.level !== level) body = <p className="small muted">Loading…</p>;
    else
      body = (
        <>
          <ul className="card cf-words" tabIndex={0} aria-label={`${LEVELS[level].label}: the words`}>
            {words.list.map((word) => (
              <li key={word}>{word}</li>
            ))}
          </ul>
          {words.list.some((word) => word.includes("*")) && <p className="small dim">A * stands for the rest of the word.</p>}
        </>
      );
  }
  return (
    <>
      <div className="row cf-show">
        <Button
          label={open ? "Hide the words" : "Show the words"}
          icon={open ? "eyeoff" : "eye"}
          variant="ghost"
          size="sm"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => {
            setWords(null);
            setOpen(!open);
          }}
        />
        <span className="small dim">Covered until you ask, in case you're live.</span>
      </div>
      <div id={id} className="col" hidden={!open}>
        {body}
      </div>
    </>
  );
}

// ---------------------------------------------------------------- Capitals

function CapitalsSettings(props: FiltersPageProps): ReactElement {
  const { data, state, offline } = props;
  const { capitals } = state.settings;
  return (
    <div className="card setting-list">
      <SettingRow
        title="How much of the message"
        text="Counted over the letters, from three different words up. Emotes and names don't count."
        control={(names) => (
          <Choice
            {...names}
            className="cf-w180"
            value={capitals.percent}
            options={CAPITALS_PERCENT.map((value) => ({
              value,
              label: value === 100 ? "All of it" : `More than ${value}%`,
            }))}
            disabled={offline}
            onChange={(percent) => void data.save({ capitals: { percent } })}
          />
        )}
      />
      <SettingRow
        title="Leave short messages alone"
        text={'"LOL" and "GG WP" are fine'}
        control={(names) => (
          <Choice
            {...names}
            className="cf-w210"
            value={capitals.shortest}
            options={CAPITALS_SHORTEST.map((value) => ({ value, label: `Shorter than ${value} letters` }))}
            disabled={offline}
            onChange={(shortest) => void data.save({ capitals: { shortest } })}
          />
        )}
      />
      <SaysRow filter="capitals" {...props} />
    </div>
  );
}

// ---------------------------------------------------------------- Emote spam

function EmotesSettings(props: FiltersPageProps): ReactElement {
  const { data, state, offline } = props;
  const { most } = state.settings.emotes;
  const id = useId();
  const { minEmotes, maxEmotes } = CHAT_FILTER_LIMITS;
  const box = useSavedText(
    String(most),
    async (text) => {
      const read = readMost(text);
      return typeof read === "string" ? read : data.saveBox({ emotes: { most: read } });
    },
    "the most emotes",
  );
  const [said, setSaid] = useState("");
  const step = (by: 1 | -1): void => {
    // From what the last press left, not from what is drawn: presses can come quicker than that.
    const next = (data.now()?.emotes.most ?? most) + by;
    if (next < minEmotes || next > maxEmotes) return;
    void data.save({ emotes: { most: next } });
    setSaid(String(next));
  };
  return (
    <div className="card setting-list">
      <SettingRow
        id={`${id}-title`}
        title="Most emotes in one message"
        text={
          <>
            <span id={`${id}-text`}>Twitch emotes and emoji together</span>
            {box.error && (
              <span className="error" id={`${id}-problem`} role="alert">
                {box.error}
              </span>
            )}
          </>
        }
        control={
          <span className="row cf-most">
            <Button label="Fewer" icon="min" iconOnly size="sm" disabled={offline} aria-disabled={most <= minEmotes} onClick={() => step(-1)} />
            <input
              className="input num"
              inputMode="numeric"
              aria-labelledby={`${id}-title`}
              aria-describedby={box.error ? `${id}-problem` : `${id}-text`}
              aria-invalid={box.error ? "true" : undefined}
              maxLength={4}
              {...box.bind}
            />
            <Button label="More" icon="plus" iconOnly size="sm" disabled={offline} aria-disabled={most >= maxEmotes} onClick={() => step(1)} />
            <span className="sr-only" role="status">
              {said}
            </span>
          </span>
        }
      />
      <SaysRow filter="emotes" {...props} />
    </div>
  );
}
