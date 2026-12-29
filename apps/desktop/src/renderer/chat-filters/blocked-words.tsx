/**
 * S-36 Blocked words (Studio › Safety › Chat filters › Open), mock-up docs/v2/mockups/studio.html
 * "S-36": Twitch's own list for the channel, read and changed from here. Swear words on it are covered
 * until "Show the words", and again when the page is left; no message or label of the page says one.
 * The words family friendly added are one line until "Show", or until one of them is looked for.
 * The words are a grid of compact chips, and the find box, the count and Show the words stay at the top while the
 * list scrolls (UX-068).
 */
import { useCallback, useEffect, useRef, useState, type ReactElement } from "react";
import { CHAT_FILTER_LIMITS, type BlockedWord, type BlockedWordsList } from "@showsteward/protocol";
import { Button, Icon, PageHeader, useToaster } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { studioCrumbs } from "../studio/studio-routes.js";
import { coveredWord, wordSource } from "./chat-filters-format.js";
import type { FiltersPageProps } from "./chat-filters-view.js";
import { refocus, useProblem, usePress } from "./parts.js";

/** "Removing one offers Undo": long enough to press it. */
const UNDO_MS = 10_000;

/** "64 words: 49 added by you or a mod, 8 from AutoMod, 7 from family friendly". Counts only: never a word. */
export function blockedCount(words: readonly Pick<BlockedWord, "from">[]): string {
  const of = (from: readonly BlockedWord["from"][]): number => words.filter((w) => from.includes(w.from)).length;
  const parts = [
    [of(["you", "mod"]), "added by you or a mod"],
    [of(["automod"]), "from AutoMod"],
    [of(["family"]), "from family friendly"],
  ] as const;
  const all = `${words.length.toLocaleString("en-GB")} ${words.length === 1 ? "word" : "words"}`;
  const by = parts.filter(([n]) => n > 0).map(([n, text]) => `${n.toLocaleString("en-GB")} ${text}`);
  return by.length > 1 ? `${all}: ${by.join(", ")}` : all;
}

export function BlockedWordsPage({ data, state, offline }: FiltersPageProps): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const press = usePress(data.allow);
  const problem = useProblem();
  const [list, setList] = useState<BlockedWordsList | "away" | null>(null);
  const [typed, setTyped] = useState("");
  const [refused, setRefused] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [search, setSearch] = useState("");
  const [shown, setShown] = useState(false);
  const [family, setFamily] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const box = useRef<HTMLInputElement>(null);
  const rows = useRef<HTMLDivElement>(null);
  const find = useRef<HTMLInputElement>(null);

  // One answer wins: the newest asked for (a slow one that comes later is dropped).
  const asked = useRef(0);
  const load = useCallback(async (): Promise<void> => {
    const mine = ++asked.current;
    let next: BlockedWordsList | "away";
    try {
      next = await bridge.request("blockedWords.list", {});
    } catch {
      next = "away";
    }
    // Not answering is not an empty list: what is here stays.
    if (mine === asked.current) setList((now) => (next === "away" && now !== null ? now : next));
  }, [bridge]);
  // Again whenever the list changes on Twitch, Twitch comes or goes, or a permission is given.
  const { revision } = state.blockedWords;
  const { connected } = state;
  const { granted } = data;
  useEffect(() => {
    if (!offline) void load();
  }, [load, offline, revision, connected, granted]);
  useEffect(
    () => () => {
      asked.current++;
    },
    [],
  );

  const add = async (): Promise<void> => {
    const text = typed.trim();
    if (adding) return;
    if (text === "") {
      box.current?.focus();
      return;
    }
    setAdding(true);
    const result = await press("blockedWords.add", { text });
    setAdding(false);
    if (result?.ok) {
      // Typed on meanwhile: that stays.
      setTyped((now) => (now.trim() === text ? "" : now));
      setRefused(null);
      toaster.show({ kind: "done", title: "Blocked on Twitch" });
      await load();
    } else if (result) setRefused(result.reason);
    box.current?.focus();
  };

  const putBack = async (word: BlockedWord): Promise<void> => {
    const result = await press("blockedWords.add", { text: word.text });
    if (result?.ok) {
      toaster.show({
        kind: "done",
        title: "Blocked again",
        // Twitch has no way to block a word for a while.
        ...(word.from === "automod" ? { text: "AutoMod had it for a while. Now it stays until you remove it." } : {}),
      });
      await load();
    } else problem("The word is not blocked again", result);
  };

  const remove = async (word: BlockedWord, at: number): Promise<void> => {
    if (removing !== null) return;
    setRemoving(word.id);
    const result = await press("blockedWords.remove", { id: word.id });
    setRemoving(null);
    if (!result?.ok) return problem("The word is still blocked", result);
    setList((now) => (now === null || now === "away" || !now.words ? now : { ...now, words: now.words.filter((w) => w.id !== word.id) }));
    toaster.show({
      kind: "done",
      title: word.swear ? "That word is no longer blocked" : `"${word.text.slice(0, 60)}" is no longer blocked`,
      action: { label: "Undo", run: () => void putBack(word) },
      lifetimeMs: UNDO_MS,
    });
    refocus(() => {
      const left = rows.current?.querySelectorAll<HTMLElement>("button[data-remove]");
      return left?.[Math.min(at, left.length - 1)] ?? find.current ?? box.current;
    });
    await load();
  };

  const now = Date.now();
  const known = list !== null && list !== "away" ? list : null;
  const words = known?.words ?? null;
  const wanted = search.trim().toLowerCase();
  const all = words ?? [];
  const fromFamily = all.filter((w) => w.from === "family");
  const others = all.filter((w) => w.from !== "family");
  // Looked for: family friendly's words too, each on its own line.
  const first = wanted === "" ? others : all.filter((w) => w.text.toLowerCase().includes(wanted));
  const folded = wanted === "" && family ? fromFamily : [];

  const row = (word: BlockedWord, at: number): ReactElement => {
    const covered = word.swear && !shown;
    return (
      <div className="bw-chip" role="listitem" key={word.id} data-from={word.from}>
        <div className="grow">
          <div className="t cf-word">
            {covered ? (
              <>
                <span aria-hidden="true">{coveredWord(word.text)}</span>
                <span className="sr-only">A covered word</span>
              </>
            ) : (
              word.text
            )}
          </div>
          <div className="s">{wordSource(word, now)}</div>
        </div>
        <Button
          label={covered ? "Remove a covered word" : `Remove ${word.text}`}
          asWritten
          title="Remove"
          icon="x"
          iconOnly
          variant="ghost"
          size="sm"
          data-remove=""
          busy={removing === word.id}
          disabled={offline}
          onClick={() => void remove(word, at)}
        />
      </div>
    );
  };

  const permission = (title: string, feature: "blocked-terms" | "blocked-terms-manage"): ReactElement => (
    <div className="card row cf-permission">
      <Icon name="lock" />
      <div className="grow">
        <b>{title}</b>
        <div className="small muted">Twitch asks you once.</div>
      </div>
      <Button label="Allow on Twitch" size="sm" disabled={offline} onClick={() => void data.allow(feature)} />
    </div>
  );

  let body: ReactElement;
  if (list === null)
    body = (
      <p className="muted">
        {offline ? "Your blocked words show here once ShowSteward's background service is running." : "Asking Twitch for your blocked words…"}
      </p>
    );
  else if (words === null && known?.feature === "blocked-terms") body = permission("ShowSteward can't see your blocked words yet", "blocked-terms");
  else if (words === null)
    body = (
      <div className="card row cf-permission" role="status">
        <Icon name="alert" />
        <div className="grow">
          <b>Your blocked words can't be shown</b>
          <div className="small muted">
            {known ? (known.reason ?? "Twitch didn't send them.") : "ShowSteward's background service did not answer. Try again in a moment."}
          </div>
        </div>
        {connected ? (
          <Button label="Try again" size="sm" disabled={offline} onClick={() => void load()} />
        ) : (
          <a className="btn sm" href="#twitch">
            Connect Twitch
          </a>
        )}
      </div>
    );
  else
    body = (
      <>
        {known?.changeNeeds === "blocked-terms-manage" ? (
          permission("ShowSteward can read this list but not change it yet", "blocked-terms-manage")
        ) : (
          <>
            <form
              className="field"
              onSubmit={(event) => {
                event.preventDefault();
                void add();
              }}
            >
              <div className="row cf-block">
                <input
                  ref={box}
                  className="input grow"
                  placeholder="A word or phrase"
                  aria-label="A word or phrase to block"
                  autoComplete="off"
                  spellCheck="false"
                  maxLength={CHAT_FILTER_LIMITS.maxBlockedWord}
                  value={typed}
                  aria-invalid={refused ? "true" : undefined}
                  aria-describedby={refused ? "cf-refused cf-star" : "cf-star"}
                  onChange={(event) => {
                    setTyped(event.currentTarget.value);
                    setRefused(null);
                  }}
                />
                <Button type="submit" label="Block it" icon="plus" variant="primary" busy={adding} disabled={offline} />
              </div>
              {refused && (
                <span className="error" id="cf-refused" role="alert">
                  <Icon name="alert" size="sm" /> {refused}
                </span>
              )}
            </form>
            <p className="small dim" id="cf-star">
              Put * at the end to catch longer words too: <span className="mono">spoil*</span> also blocks "spoiler" and "spoiled".
            </p>
          </>
        )}
        <div className="row cf-find long-bar">
          <div className="search bw-find">
            <Icon name="search" size="sm" />
            <input
              ref={find}
              className="input"
              type="text"
              placeholder="Find a word"
              aria-label="Find a word"
              value={search}
              onChange={(event) => setSearch(event.currentTarget.value)}
            />
          </div>
          {all.length > 0 && <span className="small muted bw-count">{blockedCount(all)}</span>}
          <span className="spacer" />
          <Button
            label={shown ? "Hide the words" : "Show the words"}
            icon={shown ? "eyeoff" : "eye"}
            variant="ghost"
            size="sm"
            onClick={() => setShown(!shown)}
          />
        </div>
        {all.length === 0 ? (
          <p className="muted">No words are blocked yet.</p>
        ) : (
          <div className="bw-grid" role="list" aria-label="Blocked words" ref={rows}>
            {first.map(row)}
            {wanted === "" && fromFamily.length > 0 && (
              <div className="bw-chip bw-family" role="listitem" data-family="">
                <Icon name="smile" />
                <div className="grow">
                  <div className="t">{`${fromFamily.length} from family friendly`}</div>
                  <div className="s">The strongest words. They come off again when family friendly is switched off.</div>
                </div>
                <Button
                  label={family ? "Hide" : "Show"}
                  variant="ghost"
                  size="sm"
                  aria-expanded={family}
                  aria-label={`${family ? "Hide" : "Show"} the words from family friendly`}
                  onClick={() => setFamily(!family)}
                />
              </div>
            )}
            {folded.map((word, i) => row(word, first.length + i))}
            {wanted !== "" && first.length === 0 && (
              <div className="bw-none" role="listitem">
                <span className="muted">No blocked word has that in it.</span>
              </div>
            )}
          </div>
        )}
      </>
    );

  return (
    <section className="cf-page" aria-labelledby="cf-blocked-title">
      <PageHeader
        title="Blocked words"
        headingId="cf-blocked-title"
        lead="A message with one of these never shows in your chat. Twitch holds it until you or a mod allow it."
        crumbs={studioCrumbs("chat-filters", { label: "Blocked words" })}
      />
      <div className="col cf-wide">{body}</div>
    </section>
  );
}
