/**
 * D-23 Stream info (decision record 38): the title, category, language and tags, branded content
 * and Twitch's content classification labels, saved to Twitch together. It opens with what Twitch
 * has now, so labels set on Twitch's own site show ticked here. "Mature-rated game" is Twitch's
 * own, set from the category: shown locked, ticked when Twitch has set it.
 *
 * A category typed without picking it counts when Twitch has one of exactly that name; otherwise Save
 * asks for one from the list. An empty box clears the category.
 *
 * If Twitch refuses, the dialog stays open with Twitch's reason above Save. Without the "stream
 * info" permission, Save asks for it first (X-03). Enter saves (except in Add tag and Category,
 * where Enter adds the tag or picks the first match); Esc cancels.
 *
 * It opens from "Stream info" in the dashboard's top bar (D-01), and from the Stream info panel's Edit (D-24-panels).
 */
import { useEffect, useId, useRef, useState, type FormEvent, type ReactElement } from "react";
import { CONTENT_LABELS, type StreamInfo, type TwitchAuthState } from "@showsteward/protocol";
import { Banner, Button, Dialog, Icon, useToaster } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { errorWords, usePermissionAsk } from "../connections/twitch-shared.js";
import { tellWindows } from "../shell/between-windows.js";
import { CategoryField, useCategoryBox } from "./category-box.js";
import { addTag, draftOf, draftProblem, languageChoices, oneLine, saveParams, titleCount, type StreamInfoDraft } from "./stream-info-format.js";

const REFUSED = "Twitch did not take the change";

const savedListeners = new Set<(info: StreamInfo) => void>();

/**
 * Told what Twitch has after every save from any Stream info dialog in this window, so the Stream info panel
 * (D-24-panels) shows what was just saved, whichever button opened the dialog. A panel in another window hears it
 * through shell/between-windows.ts ("stream-info"). Returns an unsubscribe function.
 */
export function onStreamInfoSaved(listener: (info: StreamInfo) => void): () => void {
  savedListeners.add(listener);
  return () => void savedListeners.delete(listener);
}

export function StreamInfoDialog({ auth, onClose }: { auth: TwitchAuthState | null; onClose: () => void }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [needs, askDialog] = usePermissionAsk(auth);
  const [info, setInfo] = useState<StreamInfo | null>(null);
  const [draft, setDraft] = useState<StreamInfoDraft | null>(null);
  const [loadProblem, setLoadProblem] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ title: string; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const category = useCategoryBox();
  const { pick } = category;
  const [adding, setAdding] = useState<string | null>(null);
  const [tagProblem, setTagProblem] = useState<string | null>(null);
  const tagBox = useRef<HTMLInputElement>(null);
  // The dialog opens before Twitch answers: focus goes to Title once it can be typed in.
  const titleBox = useRef<HTMLTextAreaElement>(null);
  const loaded = draft !== null;
  useEffect(() => {
    if (loaded) titleBox.current?.focus();
  }, [loaded]);

  useEffect(() => {
    let live = true;
    bridge.request("streamInfo.get", {}).then(
      (got) => {
        if (!live) return;
        setInfo(got);
        setDraft(draftOf(got));
        pick(got.category);
      },
      (err: unknown) => live && setLoadProblem(errorWords(err)),
    );
    return () => {
      live = false;
    };
  }, [bridge, pick]);

  const addingTag = adding !== null;
  useEffect(() => {
    if (addingTag) tagBox.current?.focus();
  }, [addingTag]);

  const change = (patch: Partial<StreamInfoDraft>): void => setDraft((d) => (d ? { ...d, ...patch } : d));
  const close = (): void => dialog.current?.close();

  const commitTag = (): void => {
    if (!draft || adding === null) return;
    if (adding.trim() === "") {
      setAdding(null);
      setTagProblem(null);
      return;
    }
    const result = addTag(draft.tags, adding);
    if ("problem" in result) {
      setTagProblem(result.problem);
      return;
    }
    change({ tags: result.tags });
    setAdding("");
    setTagProblem(null);
  };

  async function save(event?: FormEvent): Promise<void> {
    event?.preventDefault();
    if (!draft || !info || saving) return;
    const before = draftProblem(draft);
    if (before) {
      setProblem({ title: REFUSED, text: before });
      return;
    }
    if (!info.canSave && !(await needs("stream-info"))) return;
    setSaving(true);
    setProblem(null);
    try {
      const chosen = await category.read();
      if (chosen === "unknown") {
        setProblem({ title: "Choose a category from the list", text: `Twitch has no category called "${category.query.trim()}".` });
        return;
      }
      const saved = await bridge.request("streamInfo.save", saveParams({ ...draft, category: chosen }));
      const account = auth?.broadcaster.account?.userId;
      if (account) tellWindows({ what: "stream-info", account, info: saved, saved: true });
      for (const listener of [...savedListeners])
        try {
          listener(saved);
        } catch {
          // It was saved: a screen that could not show it never says otherwise.
        }
      toaster.show({ kind: "done", title: "Stream info updated", text: "Viewers see the change within a minute." });
      close();
    } catch (err) {
      setProblem({ title: REFUSED, text: errorWords(err) });
    } finally {
      setSaving(false);
    }
  }

  const count = draft ? titleCount(draft.title) : null;

  return (
    <Dialog ref={dialog} className="dialog wide si-dialog" labelledBy={`${id}-title`} onClose={() => onClose()}>
      <form className="col si-form" onSubmit={(event) => void save(event)} noValidate>
        <div className="row">
          <h2 id={`${id}-title`}>Stream info</h2>
        </div>
        {loadProblem && <Banner tone="bad" title="ShowSteward could not read your stream info" text={loadProblem} asWritten />}
        {!draft && !loadProblem && <p className="muted">Asking Twitch what your stream shows now…</p>}
        {draft && (
          <>
            {/* UX-048: the whole title can be read before it goes out: three lines, growing to five. It is still one
                line on Twitch, so Enter saves and a line break pasted in becomes a space. */}
            <div className="field">
              <div className="row">
                <label className="grow" htmlFor={`${id}-t`}>
                  Title
                </label>
                <span id={`${id}-tc`} className={count?.over ? "help si-over" : "help"}>
                  {count?.text}
                </span>
              </div>
              <textarea
                id={`${id}-t`}
                ref={titleBox}
                className="input si-title-box"
                rows={3}
                value={draft.title}
                maxLength={280}
                aria-describedby={`${id}-tc ${id}-th`}
                aria-invalid={count?.over || undefined}
                onChange={(e) => change({ title: oneLine(e.currentTarget.value) })}
                onKeyDown={(e) => {
                  if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
                  e.preventDefault();
                  // Shift and Enter would be a new line elsewhere: here it does nothing.
                  if (!e.shiftKey) e.currentTarget.form?.requestSubmit();
                }}
              />
              <span id={`${id}-th`} className="help">
                One line on Twitch; shown here in full so it can be read before it goes out.
              </span>
            </div>
            <div className="grid g2">
              <CategoryField model={category} />
              <div className="field">
                <label htmlFor={`${id}-l`}>Language</label>
                <select id={`${id}-l`} className="select" value={draft.language} onChange={(e) => change({ language: e.currentTarget.value })}>
                  {languageChoices(draft.language).map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="field">
              <span className="label" id={`${id}-tags`}>
                Tags
              </span>
              <div className="row wrap" role="group" aria-labelledby={`${id}-tags`}>
                {draft.tags.map((tag) => (
                  <span key={tag} className="chip">
                    {tag}
                    <button
                      type="button"
                      className="cmd-chip-x"
                      aria-label={`Remove tag ${tag}`}
                      onClick={() => change({ tags: draft.tags.filter((t) => t !== tag) })}
                    >
                      <Icon name="x" size="sm" />
                    </button>
                  </span>
                ))}
                {adding === null ? (
                  <Button label="Add tag" icon="plus" variant="ghost" size="sm" onClick={() => setAdding("")} />
                ) : (
                  <input
                    ref={tagBox}
                    className="input si-tag-in"
                    aria-label="New tag"
                    placeholder="New tag"
                    value={adding}
                    maxLength={40}
                    onChange={(e) => setAdding(e.currentTarget.value)}
                    onBlur={commitTag}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        commitTag();
                      }
                      if (e.key === "Escape") {
                        e.preventDefault();
                        e.stopPropagation();
                        setAdding(null);
                        setTagProblem(null);
                      }
                    }}
                  />
                )}
              </div>
              {tagProblem && (
                <span className="help si-over" role="alert">
                  {tagProblem}
                </span>
              )}
            </div>
            <div className="setting si-branded">
              <div className="grow">
                <b id={`${id}-b`}>Branded content</b>
                <span id={`${id}-bh`}>
                  Switch on when this stream has paid product placement, a paid endorsement or another deal with a brand. Twitch shows viewers a "Branded
                  content" label.
                </span>
              </div>
              <input
                className="switch"
                type="checkbox"
                role="switch"
                aria-labelledby={`${id}-b`}
                aria-describedby={`${id}-bh`}
                checked={draft.brandedContent}
                onChange={(e) => change({ brandedContent: e.currentTarget.checked })}
              />
            </div>
            <div className="field" role="group" aria-labelledby={`${id}-cls`} aria-describedby={`${id}-clh`}>
              <span className="label" id={`${id}-cls`}>
                Content labels
              </span>
              <span className="help" id={`${id}-clh`}>
                Twitch shows the ones you tick to viewers before they start watching.
              </span>
              <div className="grid g2 si-labels">
                {CONTENT_LABELS.map((l) => (
                  <label key={l.id} className="check">
                    <input
                      type="checkbox"
                      className="box"
                      checked={draft.labels[l.id]}
                      onChange={(e) => change({ labels: { ...draft.labels, [l.id]: e.currentTarget.checked } })}
                    />{" "}
                    {l.label}
                  </label>
                ))}
                <span className="check si-locked" title="Twitch sets this from the category">
                  <Icon name="lock" size="sm" />
                  <span>
                    Mature-rated game {info?.matureGame ? <b className="small">· set by Twitch</b> : null}
                    <span className="dim small"> · Twitch sets this from the category</span>
                  </span>
                </span>
              </div>
            </div>
            {info && !info.canSave && <p className="small muted">Saving asks Twitch for one more permission first: changing your stream info.</p>}
          </>
        )}
        {problem && (
          <div role="alert">
            <Banner tone="bad" title={problem.title} text={problem.text} asWritten />
          </div>
        )}
        <div className="row end">
          <button type="button" className="btn ghost" onClick={close}>
            Cancel
          </button>
          <Button type="submit" label="Save" variant="primary" busy={saving} disabled={!draft} />
        </div>
      </form>
      {askDialog}
    </Dialog>
  );
}
