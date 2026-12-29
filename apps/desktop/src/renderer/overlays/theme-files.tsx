/**
 * A theme's Pictures and fonts (S-O07): the picture and the font it has for itself (decision 37). Each is added through the
 * media library (`assets.import`, for a file the streamer chose or dropped), so the overlay serves ShowSteward's own copy and
 * OBS needs no file paths. A built-in theme has neither: adding one makes a copy of it first.
 */
import { useEffect, useId, useRef, useState, type DragEvent, type ReactElement, type ReactNode } from "react";
import {
  ownFontAlias,
  OWN_THEME_FONT_FORMATS,
  OWN_THEME_PART_LABELS,
  OWN_THEME_PICTURE_FORMATS,
  type OwnTheme,
  type OwnThemeFontFile,
  type OwnThemePart,
  type OwnThemePicture,
} from "@showsteward/protocol";
import { autofocus, Banner, Button, Dialog, Icon, SettingRow, useToaster } from "@showsteward/ui";
import type { PickedFile } from "../../bridge/api.js";
import { assetFamily, loadFace } from "../assets/font-face.js";
import { bytesWords } from "../assets/assets-format.js";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import type { ThemeLook } from "./overlay-preview.js";
import { ThemeCardStage } from "./own-theme-dialogs.js";
import {
  fontMeta,
  fontsIn,
  PART_ICONS,
  partsUsing,
  pictureMeta,
  removeFontToast,
  removePictureBody,
  themeFileRefusal,
  withoutFont,
  withoutPicture,
  type ThemeDraft,
} from "./own-themes-format.js";
import type { ChangeTheme } from "./use-theme-draft.js";

/** The rows on the left, and the theme on a stream beside them. */
function FilesFrame({ look, name, children }: { look: ThemeLook; name: string; children: ReactNode }): ReactElement {
  return (
    <div className="th-two">
      <div className="th-set">{children}</div>
      <div className="th-see">
        <ThemeCardStage look={look} label={`${name} on a stream`} />
        <p className="small muted">Real size and place on a 1920 × 1080 stream.</p>
      </div>
    </div>
  );
}

const NO_PICTURE = "Shown behind the cards that ask for one. PNG, JPG or WebP.";

export function BuiltInFiles({
  draft,
  look,
  name,
  disabled,
  onAdd,
}: {
  draft: ThemeDraft;
  look: ThemeLook;
  name: string;
  disabled: boolean;
  /** Makes the copy that can have one. */
  onAdd: () => void;
}): ReactElement {
  return (
    <FilesFrame look={look} name={name}>
      <div className="card ovs-settings">
        <SettingRow
          icon="image"
          title="No picture"
          text={NO_PICTURE}
          control={<Button label="Add…" aria-label="Add a picture" size="sm" disabled={disabled} onClick={onAdd} />}
        />
        <SettingRow
          icon="type"
          title={fontsIn(draft)}
          text="Come with this theme"
          control={<Button label="Add a font…" size="sm" disabled={disabled} onClick={onAdd} />}
        />
      </div>
      <p className="small dim">{name} comes with ShowSteward, so a picture or a font of yours goes in a copy of it.</p>
    </FilesFrame>
  );
}

export function ThemeFiles({
  theme,
  look,
  draft,
  change,
  onPart,
  offline,
}: {
  theme: OwnTheme;
  look: ThemeLook;
  draft: ThemeDraft;
  change: ChangeTheme;
  onPart: (p: OwnThemePart) => void;
  offline: boolean;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [bad, setBad] = useState<{ name: string; reason: string } | null>(null);
  const [adding, setAdding] = useState<"picture" | "font" | null>(null);
  const [removing, setRemoving] = useState(false);
  const name = draft.name.trim() || theme.name;

  const add = async (kind: "picture" | "font", given?: PickedFile): Promise<void> => {
    if (adding) return;
    let file = given;
    if (!file) {
      const picked = await bridge.files.pick(kind === "picture" ? "image" : "font").catch(() => [] as PickedFile[]);
      file = picked[0];
    }
    if (!file) return;
    const refusal = themeFileRefusal(file.name, kind);
    if (refusal) {
      setBad({ name: file.name, reason: refusal });
      return;
    }
    setAdding(kind);
    try {
      const result = await bridge.request("assets.import", { path: file.path, forTheme: true });
      if (!result.added) {
        setBad({ name: file.name, reason: `${result.reason} Nothing in the theme was changed.` });
        return;
      }
      const a = result.asset;
      if (kind === "picture") {
        if (a.kind !== "image" || !(OWN_THEME_PICTURE_FORMATS as readonly string[]).includes(a.format)) {
          setBad({ name: file.name, reason: themeFileRefusal(`x.${a.format}`, "picture") ?? "Themes can only use PNG, JPG or WebP pictures." });
          return;
        }
        const picture: OwnThemePicture = {
          asset: a.id,
          name: a.name,
          format: a.format as OwnThemePicture["format"],
          bytes: a.bytes,
          width: a.width,
          height: a.height,
          added: a.addedAt ?? Date.now(),
        };
        change(draft.picture ? "the picture replaced" : "a picture added", (d) => ({ ...d, picture }));
      } else {
        if (a.kind !== "font" || !(OWN_THEME_FONT_FORMATS as readonly string[]).includes(a.format)) {
          setBad({ name: file.name, reason: "It isn't a font ShowSteward can use: themes can use TTF, OTF or WOFF2 fonts. Nothing in the theme was changed." });
          return;
        }
        const font: OwnThemeFontFile = {
          asset: a.id,
          name: a.name,
          family: assetFamily(a.name),
          format: a.format as OwnThemeFontFile["format"],
          bytes: a.bytes,
          added: a.addedAt ?? Date.now(),
        };
        change(draft.font ? "the font replaced" : "a font added", (d) => ({ ...d, font }));
      }
      setBad(null);
    } catch (err) {
      setBad({ name: file.name, reason: failureText(err, "change").replace("Nothing was changed", "Nothing in the theme was changed") });
    } finally {
      setAdding(null);
    }
  };

  const dropOn = (kind: "picture" | "font") => async (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    const files = Array.from(event.dataTransfer.files);
    if (files.length === 0) return;
    const [file] = await bridge.files.dropped(files.slice(0, 1)).catch(() => [] as PickedFile[]);
    if (file) await add(kind, file);
  };
  const dragOver = (event: DragEvent<HTMLDivElement>): void => {
    if (event.dataTransfer.types.includes("Files")) event.preventDefault();
  };

  const usedBy = (what: "picture" | "font"): ReactElement => {
    const parts = partsUsing(draft.parts, what);
    return (
      <div className="row wrap te-used">
        <span className="small muted">{parts.length > 0 ? "Used by" : "No part uses it yet. Pick it in a part's settings."}</span>
        {parts.map((p) => (
          <button key={p} type="button" className="chip te-chip-link" onClick={() => onPart(p)}>
            <Icon name={PART_ICONS[p]} size="sm" /> {OWN_THEME_PART_LABELS[p]}
          </button>
        ))}
      </div>
    );
  };

  const fontFamily = draft.font ? `"${ownFontAlias(draft.font.asset)}", "ss-builtin-nunito", sans-serif` : undefined;
  useEffect(() => {
    if (draft.font) loadFace({ kind: "asset", asset: draft.font.asset, family: draft.font.family });
  }, [draft.font]);

  const removeFont = (): void => {
    const words = removeFontToast(draft);
    change("the font removed", (d) => ({ ...d, font: null, parts: withoutFont(d.parts) }));
    toaster.show({ kind: "info", title: words, text: "Undo brings it back." });
  };
  const busy = offline || adding !== null;
  const row = (kind: "picture" | "font", main: ReactElement): ReactElement => (
    <div className="th-file" onDragOver={dragOver} onDrop={(e) => void dropOn(kind)(e)}>
      {main}
    </div>
  );

  return (
    <FilesFrame look={look} name={name}>
      {bad && (
        <div role="alert">
          <Banner
            tone="bad"
            title={`"${bad.name}" couldn't be used`}
            text={bad.reason}
            asWritten
            actions={
              <button type="button" className="btn sm" onClick={() => setBad(null)}>
                Dismiss
              </button>
            }
          />
        </div>
      )}
      <div className="card ovs-settings">
        {row(
          "picture",
          draft.picture ? (
            <SettingRow
              title={<span translate="no">{draft.picture.name}</span>}
              text={pictureMeta(draft.picture, bytesWords)}
              className="ovs-wrap"
              control={
                <span className="row th-file-do">
                  <Button
                    label="Replace…"
                    aria-label="Replace the picture"
                    size="sm"
                    busy={adding === "picture"}
                    disabled={busy}
                    onClick={() => void add("picture")}
                  />
                  <Button label="Remove" aria-label="Remove the picture" size="sm" variant="ghost" disabled={busy} onClick={() => setRemoving(true)} />
                </span>
              }
              more={
                <>
                  <img className="te-thumb" src={`/assets/${encodeURIComponent(draft.picture.asset)}`} alt={`${draft.picture.name}, the theme's picture`} />
                  {usedBy("picture")}
                </>
              }
            />
          ) : (
            <SettingRow
              icon="image"
              title="No picture"
              text={`${NO_PICTURE} Drop one here, or add it.`}
              control={
                <Button label="Add…" aria-label="Add a picture" size="sm" busy={adding === "picture"} disabled={busy} onClick={() => void add("picture")} />
              }
            />
          ),
        )}
        {row(
          "font",
          draft.font ? (
            <SettingRow
              title={<span translate="no">{draft.font.name}</span>}
              text={fontMeta(draft.font, bytesWords)}
              className="ovs-wrap"
              control={
                <span className="row th-file-do">
                  <Button label="Replace…" aria-label="Replace the font" size="sm" busy={adding === "font"} disabled={busy} onClick={() => void add("font")} />
                  <Button label="Remove" aria-label="Remove the font" size="sm" variant="ghost" disabled={busy} onClick={removeFont} />
                </span>
              }
              more={
                <>
                  <div className="te-font-sample" style={{ fontFamily }} aria-hidden="true">
                    <span className="te-font-big">MOSSY_OWL JUST FOLLOWED</span>
                    <span className="te-font-small">Aa Bb Cc Dd 0123456789 £!?</span>
                  </div>
                  {usedBy("font")}
                </>
              }
            />
          ) : (
            <SettingRow
              icon="type"
              title={fontsIn(draft)}
              text="Come with ShowSteward. Drop a TTF, OTF or WOFF2 file here, or add one of yours."
              control={<Button label="Add a font…" size="sm" busy={adding === "font"} disabled={busy} onClick={() => void add("font")} />}
            />
          ),
        )}
      </div>
      <p className="small dim">
        ShowSteward keeps its own copy of each, stored locally on this computer where we have no access to it, so moving or deleting your original changes
        nothing. Both go with the theme when you export it. A picture bigger than 1920 × 1080 is scaled down so OBS stays smooth.
      </p>
      {removing && draft.picture && (
        <RemovePictureDialog
          name={draft.picture.name}
          body={removePictureBody(draft)}
          onClose={(remove) => {
            setRemoving(false);
            if (!remove) return;
            change("the picture removed", (d) => ({ ...d, picture: null, parts: withoutPicture(d.parts) }));
            toaster.show({ kind: "info", title: "Picture removed", text: "Undo brings it back." });
          }}
        />
      )}
    </FilesFrame>
  );
}

function RemovePictureDialog({ name, body, onClose }: { name: string; body: string; onClose: (remove: boolean) => void }): ReactElement {
  const ids = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <Dialog ref={dialog} question labelledBy={`${ids}-title`} describedBy={`${ids}-body`} onClose={(value) => onClose(value === "remove")}>
      <h2 id={`${ids}-title`}>Remove {name}?</h2>
      <p id={`${ids}-body`}>{body}</p>
      <div className="row end">
        <button type="button" className="btn ghost" ref={autofocus} onClick={() => dialog.current?.close("keep")}>
          Keep it
        </button>
        <button type="button" className="btn danger" onClick={() => dialog.current?.close("remove")}>
          Remove
        </button>
      </div>
    </Dialog>
  );
}
