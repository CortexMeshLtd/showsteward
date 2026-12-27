/**
 * New animation, "Start from" (mock-up S-A02, docs/v2/mockups/animation.html #S-A02): six
 * starting points, each already with layers, timing and sample text, and on the right the chosen
 * one's name, stage size and what it gives. "Create and open" builds the template's document
 * (packages/player animation-packs/templates.ts), saves it in Mine (`animations.save`) and opens it
 * in the editor (#animations/<id>).
 *
 * Image drop-in and Video with sound are built round a picture or video of the streamer's own, so
 * their pane asks for one, from the media library (the asset picker). Text pop's "Soft chime" is
 * the built-in sound of that name, found in the media library (`assets.list`). The Lower third stays
 * on screen until it is hidden (the document's `untilHidden`). Blank opens straight in the editor's
 * Timeline view; the others in its Simple view.
 */
import { useId, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from "react";
import { ANIMATION_TEMPLATES, TEMPLATE_STAGES, type AnimationTemplate, type Asset } from "@showsteward/protocol";
import { Banner, Icon, Segmented, type IconName } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { AssetPicker } from "../assets/asset-picker.js";
import type { AnimationsData } from "./animations-view.js";
import { nameAfterSwitch, newAnimationId } from "./templates-format.js";
import { templateOpensAt } from "./editor/media/media-format.js";

/** S-A02 Text pop's "Soft chime": the built-in sound file of that id in the media library. */
const SOFT_CHIME = "soft-chime.ogg";

const LATER = "comes in a later version";

/** S-A02's placeholder boxes in each card's stage, as the mock-up draws them (left, top, width, height in %). */
const PLACEHOLDERS: Readonly<Record<AnimationTemplate["key"], readonly { box: [number, number, number, number]; content: ReactNode }[]>> = {
  "text-pop": [{ box: [28, 36, 44, 26], content: "mossy_owl" }],
  "image-drop-in": [
    { box: [36, 18, 28, 46], content: <Icon name="image" /> },
    { box: [30, 70, 40, 14], content: "Text" },
  ],
  "video-with-sound": [
    { box: [22, 14, 56, 60], content: <Icon name="video" /> },
    { box: [22, 80, 56, 10], content: <Icon name="volume" size="sm" /> },
  ],
  "full-screen-celebration": [{ box: [4, 6, 92, 88], content: "Particles, edge to edge" }],
  "lower-third": [{ box: [5, 72, 44, 18], content: "Name · line two" }],
  blank: [],
};

const pct = (box: [number, number, number, number]): CSSProperties => ({ left: `${box[0]}%`, top: `${box[1]}%`, width: `${box[2]}%`, height: `${box[3]}%` });

/** "A text layer showing {user}" with {user} drawn as S-A02's variable chip. */
function withVariables(text: string): ReactNode[] {
  return text.split(/(\{[a-z]+\})/).map((part, i) =>
    /^\{[a-z]+\}$/.test(part) ? (
      <span key={i} className="vchip">
        {part}
      </span>
    ) : (
      part
    ),
  );
}

function TemplateStage({ template }: { template: AnimationTemplate }): ReactElement {
  return (
    <div className="stage checker" aria-hidden="true">
      {template.key === "full-screen-celebration" && <div className="thumb tp-confetti" />}
      {template.key === "blank" && (
        <div className="empty tp-blank">
          <Icon name="plus" size="lg" />
        </div>
      )}
      {PLACEHOLDERS[template.key].map((p, i) => (
        <div key={i} className="ph" style={pct(p.box)}>
          {p.content}
        </div>
      ))}
    </div>
  );
}

export function TemplatesView({ library }: { library: AnimationsData }): ReactElement {
  const bridge = useBridge();
  const ids = useId();
  const [key, setKey] = useState<AnimationTemplate["key"]>("text-pop");
  const template = ANIMATION_TEMPLATES.find((t) => t.key === key) ?? ANIMATION_TEMPLATES[0]!;
  const [name, setName] = useState(template.defaultName);
  const [stage, setStage] = useState(0);
  const [file, setFile] = useState<Asset | null>(null);
  const [picking, setPicking] = useState(false);
  const [creating, setCreating] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const problemEl = useRef<HTMLParagraphElement>(null);

  const choose = (next: AnimationTemplate): void => {
    if (next.key === key) return;
    setName((n) => nameAfterSwitch(n, template.defaultName, next.defaultName));
    if (next.needs !== template.needs) setFile(null);
    setProblem(null);
    setKey(next.key);
  };

  const needsFile = template.needs !== null && !file;
  const softChime = async (): Promise<string | undefined> => {
    const sounds = await bridge.request("assets.list", { kind: "sound", origin: "built-in" }).catch(() => null);
    return sounds?.assets.find((a) => a.id === SOFT_CHIME)?.id;
  };
  const create = async (): Promise<void> => {
    if (creating) return;
    setProblem(null);
    if (!name.trim()) {
      setProblem("Give the animation a name.");
      return;
    }
    if (needsFile) {
      setProblem(`Choose a ${template.needs === "image" ? "picture" : "video"} first.`);
      return;
    }
    setCreating(true);
    try {
      const list = library.state.kind === "ready" ? library.state.list : await bridge.request("animations.list", {});
      const id = newAnimationId(name, new Set(list.animations.map((a) => a.id)));
      const { templateDocument } = await import("./templates-build.js");
      // Text pop's sound, if this copy of ShowSteward has it (a missing one leaves the animation silent, not broken).
      const sound = template.gets.some((g) => g.icon === "volume" && g.text.includes("Soft chime")) ? await softChime() : undefined;
      const document = templateDocument(template.key, {
        id,
        name: name.trim().slice(0, 80),
        stage: TEMPLATE_STAGES[stage]!,
        asset: file?.id,
        assetDurationMs: file?.durationMs ?? null,
        sound,
      });
      const saved = await bridge.request("animations.save", { document });
      await library.load();
      location.hash = templateOpensAt(template.key, saved.id);
    } catch (err) {
      setProblem(err instanceof Error ? err.message : String(err));
      requestAnimationFrame(() => problemEl.current?.focus());
    } finally {
      setCreating(false);
    }
  };

  const fileWords =
    template.needs === "image"
      ? { label: "Your picture", one: "picture", icon: "image" as IconName }
      : { label: "Your video", one: "video", icon: "video" as IconName };
  return (
    <div className="as">
      <header className="as-bar">
        <div className="crumbs">
          Studio / Look / <a href="#animations">Animations</a> / <b>New animation</b>
        </div>
      </header>
      <div className="as-body">
        <div className="content tp-content">
          <div className="content-head">
            <div>
              <h1>Start from</h1>
              <p>Pick the closest thing to what you have in mind. You can change everything afterwards.</p>
            </div>
          </div>
          <div className="grid g3 tp-grid" role="group" aria-label="Starting points">
            {ANIMATION_TEMPLATES.map((t) => (
              <button
                key={t.key}
                type="button"
                className={t.key === key ? "card pick acard on" : "card pick acard"}
                aria-pressed={t.key === key}
                onClick={() => choose(t)}
              >
                <TemplateStage template={t} />
                <b>{t.name}</b>
                <span className="small muted">{t.description}</span>
              </button>
            ))}
          </div>
          <Banner
            tone="info"
            icon="sparkle"
            className="tp-banner"
            title="Only want different colours or words?"
            text={`It is quicker to copy a ready-made animation. Open the library, then choose "Duplicate and edit".`}
            actions={
              <a className="btn sm" href="#animations">
                Open the library
              </a>
            }
          />
        </div>
        <aside className="pane r tp-pane" aria-labelledby={`${ids}-title`}>
          <div className="pane-h">
            <h3 aria-level={2} id={`${ids}-title`}>
              {template.name}
            </h3>
          </div>
          <form
            className="pane-b grow"
            onSubmit={(event) => {
              event.preventDefault();
              void create();
            }}
          >
            <div className="field">
              <label htmlFor={`${ids}-name`}>Name</label>
              <input id={`${ids}-name`} className="input" value={name} maxLength={80} autoComplete="off" onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="field">
              <label id={`${ids}-stage`}>Stage size</label>
              <Segmented label="Stage size" value={stage} onChange={setStage} options={TEMPLATE_STAGES.map((s) => ({ label: `${s.width} × ${s.height}` }))} />
              <span className="help">Use the tall size only if you stream in vertical.</span>
            </div>
            {template.needs && (
              <div className="field">
                <label id={`${ids}-file`}>{fileWords.label}</label>
                <div className="row tp-file">
                  <Icon name={fileWords.icon} size="sm" />
                  <span className={file ? "grow truncate" : "grow dim"}>{file ? file.name : `No ${fileWords.one} chosen yet`}</span>
                  <button type="button" className="btn sm" aria-describedby={`${ids}-file`} onClick={() => setPicking(true)}>
                    {file ? "Change" : "Choose…"}
                  </button>
                </div>
              </div>
            )}
            <div className="sec">
              <h4 aria-level={3}>You get</h4>
              <div className="list small">
                {template.gets.map((line) => (
                  <div key={line.text} className={line.later ? "row tp-get is-later" : "row tp-get"} title={line.later ? `${line.later} ${LATER}.` : undefined}>
                    <Icon name={line.icon} size="sm" /> <span>{withVariables(line.text)}</span>
                    {line.later && <span className="sr-only"> ({`${line.later} ${LATER}`})</span>}
                  </div>
                ))}
              </div>
            </div>
            <span className="spacer" />
            <p ref={problemEl} className="error tp-problem" role="alert" tabIndex={-1}>
              {problem}
            </p>
            <div className="pane-foot" data-toasts-above="">
              <button type="submit" className="btn primary lg" aria-busy={creating ? "true" : undefined} aria-disabled={creating ? "true" : undefined}>
                {creating ? "Creating…" : "Create and open"}
              </button>
              <a className="btn ghost" href="#animations">
                Cancel
              </a>
            </div>
          </form>
        </aside>
      </div>
      {picking && template.needs && (
        <AssetPicker
          kind={template.needs}
          current={file?.id ?? null}
          onPick={(asset) => {
            setFile(asset);
            setProblem(null);
          }}
          onClose={() => setPicking(false)}
        />
      )}
    </div>
  );
}
