/**
 * The HTML editor of an animation (S-O87): its HTML and CSS, its settings and what the checks found on the left; how it looks,
 * its time line and what can be put in on the right. What is typed is stored locally as it is typed. The stream keeps the last
 * version until Save. The panes of code are the ones a theme's HTML has (overlays/look-editor.tsx).
 */
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactElement, type ReactNode } from "react";
import {
  BUILT_IN_SOUNDS,
  checkAnimationHtml,
  writeSound,
  type AnimationDraft,
  type AnimationEntry,
  type Asset,
  type HtmlAnimation,
  type PlayerTheme,
} from "@showsteward/protocol";
import { Button, Chip, MenuButton, PageHeader, Switch, Tabs, useConfirm, useToaster, type Crumb } from "@showsteward/ui";
import { TimeLine, useAlertClock } from "../alert-looks/time-line.js";
import { AssetPicker } from "../assets/asset-picker.js";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { ChecksTab, CodePane, fileCode, Problems, useCode, VarButton } from "../overlays/look-editor.js";
import type { CheckRow } from "../overlays/looks-format.js";
import { useLeaveGuard } from "../shell/leave-guard.js";
import { ChangedElsewhere } from "../shell/newer-version.js";
import { AskAssistantDialog } from "./ask-assistant.js";
import { animationRoute } from "./animation-routes.js";
import { DocumentStage } from "./document-stage.js";
import { HideHeldButton } from "./held-test.js";
import { createDraftKeeper } from "./html-draft.js";
import {
  animationChecks,
  canSave,
  effectCode,
  effectLine,
  EFFECTS,
  effectsWords,
  fitsRow,
  flashRow,
  longSamples,
  sameWork,
  secondsText,
  smoothRow,
  soundIn,
  soundName,
  timeNow,
  typedTime,
  valuesFor,
  withSound,
  type TimeName,
  type Times,
} from "./html-editor-format.js";
import { loadLibraryPlayer } from "./library-stage.js";
import { useSendTest } from "./send-test.js";

/** After the last letter, before it is drawn and checked again. */
const DRAW_MS = 250;
const TABS = ["html", "css", "settings", "checks"] as const;
type TabId = (typeof TABS)[number];

/** Its newest saved version, and what was typed since. */
export interface OpenedHtml {
  readonly document: HtmlAnimation;
  readonly updatedAt: number;
  readonly draft: AnimationDraft | null;
}
const typedIn = ({ document, draft }: OpenedHtml): HtmlAnimation =>
  draft?.document.kind === "html" ? { ...draft.document, html: draft.html, css: draft.css, name: document.name } : document;

/** What is kept of what was typed; null when it is the same as what was saved. The HTML may have mistakes in it, so it is beside the document. */
const draftOf = (now: HtmlAnimation, saved: HtmlAnimation, madeFrom: number): AnimationDraft | null =>
  sameWork(now, saved) ? null : { html: now.html, css: now.css, document: { ...now, html: saved.html, css: saved.css }, madeFrom };

export function HtmlEditorPage({
  entry,
  opened,
  theme,
  crumbs,
  menu,
  onNewer,
}: {
  entry: AnimationEntry;
  opened: OpenedHtml;
  theme: PlayerTheme | null;
  crumbs: readonly Crumb[];
  /** What else can be done with it. */
  menu: ReactNode;
  /** Opens it again as it is in the library now. */
  onNewer: () => void;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [confirm, confirmDialog] = useConfirm();
  const [saved, setSaved] = useState({ document: opened.document, updatedAt: opened.updatedAt });
  const [doc, setDoc] = useState(() => typedIn(opened));
  const [saving, setSaving] = useState(false);
  const [unkept, setUnkept] = useState<string | null>(null);
  /** What a draft is made from: the version that was open, until it is said to go over a newer one. */
  const madeFrom = useRef(opened.draft?.madeFrom ?? opened.updatedAt);
  const [clash, setClash] = useState(madeFrom.current < opened.updatedAt);
  const dirty = !sameWork(doc, saved.document);
  const latest = useRef(doc);
  latest.current = doc;

  // ---------- drafts

  const [keeper] = useState(() =>
    createDraftKeeper(
      (draft) => bridge.request("animationHistory.keepDraft", { id: entry.id, draft }).then(() => setUnkept(null)),
      (err) => {
        const why = failureText(err, "save");
        setUnkept(why);
        return why;
      },
    ),
  );
  useEffect(() => () => keeper.stop(), [keeper]);
  useLeaveGuard({ name: () => entry.name, dirty: keeper.waiting, save: keeper.flush, quiet: true });
  const change = (next: Partial<HtmlAnimation>): void => {
    const now = { ...doc, ...next };
    setDoc(now);
    keeper.put(draftOf(now, saved.document, madeFrom.current));
  };

  // ---------- a version from somewhere else: an assistant, another window

  const newer = entry.updatedAt !== null && entry.updatedAt > saved.updatedAt && !saving ? entry.updatedAt : null;
  useEffect(() => {
    if (newer === null) return;
    let here = true;
    void bridge.request("animations.open", { id: entry.id }).then(
      (now) => {
        if (!here || !now) return;
        const { document, updatedAt } = now;
        if (document.kind === "html" && sameWork(document, saved.document)) {
          // Only its name or its folder.
          setSaved({ document, updatedAt });
          if (madeFrom.current === saved.updatedAt) madeFrom.current = updatedAt;
        } else if (sameWork(latest.current, saved.document)) onNewer();
        else setClash(true);
      },
      () => undefined,
    );
    return () => {
      here = false;
    };
  }, [bridge, entry.id, newer, saved, onNewer]);

  const save = async (): Promise<void> => {
    if (saving || clash || !dirty || !canSave(checkAnimationHtml(doc).problems)) return;
    setSaving(true);
    try {
      await keeper.flush();
      const next = await bridge.request("animations.save", { document: { ...doc, name: entry.name }, madeFrom: saved.updatedAt });
      const at = next.updatedAt ?? saved.updatedAt;
      setSaved({ document: doc, updatedAt: at });
      madeFrom.current = at;
      // What was typed while it was on its way is a change to the new version.
      keeper.put(draftOf(latest.current, doc, at));
      toaster.show({
        kind: "done",
        title: "Saved",
        text: entry.usedBy.length > 0 ? "It's on your stream from the next time it plays." : "Nothing plays it yet.",
      });
    } catch (err) {
      toaster.show({ kind: "problem", title: "Not saved", text: failureText(err, "save") });
    } finally {
      setSaving(false);
    }
  };
  const undo = async (): Promise<void> => {
    const ok = await confirm({
      title: "Undo your changes?",
      body: "It goes back to how it was when you last saved it.",
      confirmLabel: "Undo changes",
    });
    if (!ok) return;
    setDoc(saved.document);
    madeFrom.current = saved.updatedAt;
    setClash(false);
    keeper.put(null);
  };
  /** The newer version goes among the earlier ones when this is saved. */
  const keepMine = async (): Promise<void> => {
    const now = await bridge.request("animations.open", { id: entry.id }).catch(() => null);
    if (now?.document.kind !== "html") return onNewer();
    setSaved({ document: now.document, updatedAt: now.updatedAt });
    madeFrom.current = now.updatedAt;
    setClash(false);
    keeper.put(draftOf(latest.current, now.document, now.updatedAt));
  };
  const takeNewer = (): void => {
    keeper.put(null);
    void keeper.flush().then(onNewer);
  };

  // ---------- what is drawn and checked: a moment behind the typing, and never something that would be refused

  const [settled, setSettled] = useState(doc);
  useEffect(() => {
    if (settled === doc) return;
    const timer = setTimeout(() => setSettled(doc), DRAW_MS);
    return () => clearTimeout(timer);
  }, [doc, settled]);
  const check = useMemo(() => checkAnimationHtml(settled), [settled]);
  const good = canSave(check.problems);
  const [drawn, setDrawn] = useState<HtmlAnimation>(() => (canSave(checkAnimationHtml(doc).problems) ? doc : opened.document));
  useEffect(() => {
    if (good) setDrawn(settled);
  }, [good, settled]);

  const clock = useAlertClock();
  const [frames, setFrames] = useState<readonly number[] | null>(null);
  const [cut, setCut] = useState<boolean | null>(null);
  const [flash, setFlash] = useState<number | null>(null);
  useEffect(() => {
    setFrames(null);
    let here = true;
    void loadLibraryPlayer().then((player) => here && setFlash(player.strongFlashing(drawn)?.start ?? null));
    return () => {
      here = false;
    };
  }, [drawn]);
  const long = useMemo(() => longSamples(drawn), [drawn]);
  const rows: readonly CheckRow[] = animationChecks(check, [smoothRow(frames), fitsRow(cut), flashRow(flash)]);
  const warned = rows.filter((r) => r.tone === "bad" || r.tone === "warn").length;

  // ---------- the code

  const [tab, setTab] = useState<TabId>("html");
  const code = useCode(check.problems, (where) => tab === where, setTab);
  /** "its-sound": in place of the one it has. */
  const [picking, setPicking] = useState<"image" | "font" | "sound" | "its-sound" | null>(null);
  const picker = useRef<HTMLButtonElement>(null);
  const { sending, send } = useSendTest();
  const [asking, setAsking] = useState(false);
  const addFile = (asset: Asset): void => {
    // The picker gives the focus back as it closes; the code gets it after that.
    setTimeout(() => {
      if (asset.kind === "sound") {
        const built = BUILT_IN_SOUNDS.find((s) => s.asset === asset.id);
        const sound = built ? { name: built.id } : { asset: asset.id };
        if (picking === "its-sound") change({ html: withSound(doc.html, sound) });
        else code.put("html", `\n${writeSound(sound)}\n`);
      } else code.put(asset.kind === "font" ? "css" : "html", fileCode(asset.kind, asset.id, asset.name.replace(/\.\w+$/, "").replace(/["\\]/g, "")));
    }, 0);
  };
  const onKeys = (event: KeyboardEvent): void => {
    if (event.key === "F8") code.goToNext();
    else if (event.key === " " && event.ctrlKey && !event.altKey && !event.shiftKey) clock.toggle();
    else if (event.key.toLowerCase() === "s" && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey) void save();
    else return;
    event.preventDefault();
  };

  const pane = (where: "html" | "css"): ReactElement => (
    <CodePane
      where={where}
      box={code.areas[where]}
      source={doc[where]}
      problems={check.problems}
      locked={false}
      onChange={(text) => change({ [where]: text })}
    />
  );
  return (
    <div className="af-page" onKeyDown={onKeys}>
      <PageHeader
        crumbs={crumbs}
        title={<span translate="no">{entry.name}</span>}
        actions={
          <>
            <Chip icon="command">HTML</Chip>
            <span className="small muted af-keeps" role="status">
              {unkept ? `What you typed isn't stored yet. ${unkept}` : dirty ? "The stream keeps the last version until you save" : "Everything is saved"}
            </span>
            {menu}
            <Button size="sm" label="Undo changes" disabled={!dirty || saving} onClick={() => void undo()} />
            <Button
              size="sm"
              variant="primary"
              label="Save"
              busy={saving}
              disabled={!dirty || !good || clash}
              title={good ? undefined : "Put the problems right first"}
              onClick={() => void save()}
            />
          </>
        }
      />
      {clash && <ChangedElsewhere what="animation" onShow={takeNewer} onKeep={() => void keepMine()} />}
      <div className="af-ide">
        <section className="af-ide-code" aria-label="The animation">
          <Tabs
            label="Parts of the animation"
            value={TABS.indexOf(tab)}
            onChange={(i) => setTab(TABS[i] ?? "html")}
            panelClassName="af-ide-panel"
            tabs={[
              { label: "HTML", panel: pane("html") },
              { label: "CSS", panel: pane("css") },
              {
                label: "Settings",
                panel: (
                  <Settings
                    doc={doc}
                    onChange={change}
                    onSoundFile={() => setPicking("its-sound")}
                    onEffects={() => {
                      const line = effectLine(doc.html);
                      if (line === null) setTab("html");
                      else code.goToLine("html", line);
                    }}
                  />
                ),
              },
              {
                label: warned > 0 ? `Checks (${warned})` : "Checks",
                panel: (
                  <div className="af-checks">
                    <ChecksTab rows={rows} />
                    <figure>
                      <DocumentStage
                        doc={drawn}
                        theme={theme}
                        clock={clock}
                        variables={long}
                        leads={false}
                        label={`${entry.name}, with a long name and a large amount`}
                        onCut={setCut}
                      />
                      <figcaption className="small muted">With a long name and a large amount</figcaption>
                    </figure>
                  </div>
                ),
              },
            ]}
          />
          <Problems problems={check.problems} onPick={code.goTo} />
        </section>
        <section className="af-ide-see" aria-label="Preview">
          <DocumentStage doc={drawn} theme={theme} clock={clock} label={entry.name} onFrames={setFrames} />
          <TimeLine clock={clock} withPlay={false} label="Time in the animation" />
          <div className="row wrap">
            <Button size="sm" variant="primary" icon="play" label="Play" title="Play from the start" onClick={() => clock.again()} />
            <Button size="sm" icon="obs" label="Test in OBS" busy={sending} disabled={!good} onClick={() => void send(doc)} />
            <HideHeldButton animation={entry.id} className="sm" />
            <span className="spacer" />
            <Button size="sm" icon="sparkle" label="Ask AI" onClick={() => setAsking(true)} />
          </div>
          <h2 className="af-ide-cap">Put in where the cursor is</h2>
          <div className="af-insert">
            {valuesFor(doc).map((value) => (
              <VarButton key={value} written={value} onInsert={code.insert} />
            ))}
            {EFFECTS.map(({ kind, label }) => (
              <button key={kind} type="button" className="af-pill" onClick={() => code.put("html", effectCode(kind))}>
                {label}
              </button>
            ))}
            <button type="button" className="af-pill" onClick={() => setPicking("sound")}>
              Sound
            </button>
            <MenuButton
              label="Picture or font"
              align="left"
              trigger={<Button ref={picker} size="sm" icon="image" label="Picture or font…" />}
              items={() => [
                { label: "A picture…", icon: "image", onSelect: () => setPicking("image") },
                { label: "A font…", icon: "type", onSelect: () => setPicking("font") },
              ]}
            />
          </div>
          <a className="btn ghost sm" href={animationRoute(entry, "versions")}>
            Earlier versions
          </a>
        </section>
      </div>
      {picking && (
        <AssetPicker
          key={picking}
          kind={picking === "its-sound" ? "sound" : picking}
          current={null}
          onPick={addFile}
          onClose={() => setPicking(null)}
          fallbackFocus={() => picker.current}
        />
      )}
      {asking && <AskAssistantDialog change={entry} onClose={() => setAsking(false)} />}
      {confirmDialog}
    </div>
  );
}

// ---------------------------------------------------------------- Settings

const FILE = "a-file";

function Settings({
  doc,
  onChange,
  onSoundFile,
  onEffects,
}: {
  doc: HtmlAnimation;
  onChange: (change: Partial<HtmlAnimation>) => void;
  onSoundFile: () => void;
  /** To where they are in the HTML. */
  onEffects: () => void;
}): ReactElement {
  const id = useId();
  const files = useSoundFiles();
  const sound = soundIn(doc.html);
  return (
    <div className="af-settings">
      <TimeRow title="Length" name="length" doc={doc} onChange={onChange} />
      <TimeRow title="Comes in" about="By its own CSS, which has the class coming-in until then" name="comesIn" doc={doc} onChange={onChange} />
      <TimeRow title="Leaves" about="How long its way out takes, with the class going-out" name="leaves" doc={doc} onChange={onChange} />
      <div className="setting">
        <div className="grow">
          <b id={`${id}-held`}>Stays until you hide it</b>
          <span id={`${id}-held-about`}>{doc.leavesAt === null ? "It needs a way out for this" : "For a caption or a sign: a command or a rule hides it"}</span>
        </div>
        <Switch
          on={doc.untilHidden}
          disabled={doc.leavesAt === null}
          aria-labelledby={`${id}-held`}
          aria-describedby={`${id}-held-about`}
          onChange={(untilHidden) => onChange({ untilHidden })}
        />
      </div>
      <div className="setting">
        <div className="grow">
          <b id={`${id}-sound`}>Sound</b>
          {typeof sound === "number" && <span>It has {sound} sounds, which are in the HTML</span>}
        </div>
        {typeof sound !== "number" && (
          <select
            className="select"
            aria-labelledby={`${id}-sound`}
            value={sound === "none" ? "" : (sound.name ?? sound.asset)}
            onChange={(e) => {
              const { value } = e.currentTarget;
              if (value === FILE) onSoundFile();
              else onChange({ html: withSound(doc.html, value === "" ? null : { name: value }) });
            }}
          >
            <option value="">None</option>
            {sound !== "none" && sound.name === null && <option value={sound.asset}>{soundName(sound, files)}</option>}
            {BUILT_IN_SOUNDS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
            <option value={FILE}>A file of yours…</option>
          </select>
        )}
      </div>
      <div className="setting">
        <div className="grow">
          <b>Effects</b>
          <span>{effectsWords(doc.html)}</span>
        </div>
        <Button size="sm" label="Change…" onClick={onEffects} />
      </div>
      <div className="setting">
        <div className="grow">
          <b id={`${id}-flash`}>Soften quick flashes</b>
          <span>Kinder to people who are sensitive to them</span>
        </div>
        <Switch on={doc.reduceFlashing} aria-labelledby={`${id}-flash`} onChange={(reduceFlashing) => onChange({ reduceFlashing })} />
      </div>
    </div>
  );
}

/** Saved as it is typed, once it is a time that can be. What can't be stays in the box, with why, and the time is as it was. */
function TimeRow({
  title,
  about,
  name,
  doc,
  onChange,
}: {
  title: string;
  about?: string;
  name: TimeName;
  doc: HtmlAnimation;
  onChange: (change: Partial<HtmlAnimation>) => void;
}): ReactElement {
  const id = useId();
  /** Its times as the keyboard came to this box. */
  const before = useRef<Times>(doc);
  const [typed, setTyped] = useState<string | null>(null);
  const [wrong, setWrong] = useState<string | null>(null);
  return (
    <div className="setting">
      <div className="grow">
        <label htmlFor={id}>
          <b>{title}</b>
        </label>
        {wrong ? (
          <span className="error" id={`${id}-about`} role="alert">
            {wrong}
          </span>
        ) : (
          about && <span id={`${id}-about`}>{about}</span>
        )}
      </div>
      <input
        id={id}
        className="input af-time"
        value={typed ?? secondsText(timeNow(doc, name))}
        aria-invalid={wrong !== null}
        aria-describedby={wrong || about ? `${id}-about` : undefined}
        onFocus={() => {
          before.current = doc;
        }}
        onChange={(e) => {
          const text = e.currentTarget.value;
          const now = typedTime(before.current, name, text);
          setTyped(text);
          setWrong(now.wrong);
          onChange(now.times);
        }}
        onBlur={() => wrong === null && setTyped(null)}
      />
    </div>
  );
}

/** The streamer's own sounds, for the name of the one it has. */
function useSoundFiles(): readonly Asset[] {
  const bridge = useBridge();
  const [files, setFiles] = useState<readonly Asset[]>([]);
  useEffect(() => {
    let here = true;
    bridge.request("assets.list", { kind: "sound" }).then(
      ({ assets }) => here && setFiles(assets),
      () => undefined,
    );
    return () => {
      here = false;
    };
  }, [bridge]);
  return files;
}
