/**
 * S-O07: the picture and the font a theme has for itself (decision 37). Each is added through the media library
 * (`assets.import`, for a file the streamer chose or dropped), so the overlay serves ShowSteward's own copy and OBS needs no
 * file paths.
 */
import { useEffect, useId, useRef, useState, type DragEvent, type ReactElement } from "react";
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
import { autofocus, Banner, Dialog, Icon, spell, useToaster } from "@showsteward/ui";
import type { PickedFile } from "../../bridge/api.js";
import { loadFace } from "../animations/editor/text/text-fonts.js";
import { assetFamily } from "../animations/editor/text/text-format.js";
import { bytesWords } from "../assets/assets-format.js";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import {
  fontMeta,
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

export function ThemeFiles({
  theme,
  draft,
  change,
  onPart,
  offline,
}: {
  theme: OwnTheme;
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

  return (
    <div className="content te-files">
      <p className="muted te-files-lead">
        A picture and a font that belong to {name}. ShowSteward keeps its own copy, stored locally on this computer where we have no access to it, and the
        overlay serves it, so OBS needs no file paths, and moving or deleting your original changes nothing. Both go with the theme when you export it.
      </p>
      {bad && (
        <div role="alert">
          <Banner
            tone="bad"
            className="te-bad"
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
      <div className="grid g2 te-file-grid">
        <div className="card te-filecard" onDragOver={dragOver} onDrop={(e) => void dropOn("picture")(e)}>
          <div className="row">
            <Icon name="image" />
            <h2 className="grow te-file-title">Picture</h2>
            <span className="small muted">One per theme</span>
          </div>
          {draft.picture ? (
            <>
              <img className="te-thumb" src={`/assets/${encodeURIComponent(draft.picture.asset)}`} alt={`${draft.picture.name}, the theme's picture`} />
              <div>
                <b>{draft.picture.name}</b>
                <div className="small muted">{pictureMeta(draft.picture, bytesWords)}</div>
              </div>
              {usedBy("picture")}
              <div className="row">
                <button type="button" className="btn sm" disabled={offline || adding !== null} onClick={() => void add("picture")}>
                  <Icon name="refresh" size="sm" /> {adding === "picture" ? "Adding…" : "Replace…"}
                </button>
                <span className="spacer" />
                <button type="button" className="btn ghost sm danger" onClick={() => setRemoving(true)}>
                  <Icon name="trash" size="sm" /> Remove
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="te-fdrop">
                <Icon name="upload" size="xl" />
                <b>No picture of its own</b>
                <span>{spell("Every part uses a colour or gradient. Drop a picture here, or choose one, to use it as a background in any part.")}</span>
                <span className="small dim">PNG, JPG or WebP</span>
              </div>
              <div className="row">
                <button type="button" className="btn sm primary" disabled={offline || adding !== null} onClick={() => void add("picture")}>
                  <Icon name="plus" size="sm" /> {adding === "picture" ? "Adding…" : "Add a picture…"}
                </button>
              </div>
            </>
          )}
        </div>
        <div className="card te-filecard" onDragOver={dragOver} onDrop={(e) => void dropOn("font")(e)}>
          <div className="row">
            <Icon name="type" />
            <h2 className="grow te-file-title">Font</h2>
            <span className="small muted">One per theme</span>
          </div>
          {draft.font ? (
            <>
              <div className="te-thumb te-font-sample" style={{ fontFamily }}>
                <span className="te-font-big">MOSSY_OWL JUST FOLLOWED</span>
                <span className="te-font-small">Aa Bb Cc Dd 0123456789 £!?</span>
              </div>
              <div>
                <b>{draft.font.name}</b>
                <div className="small muted">{fontMeta(draft.font, bytesWords)}</div>
              </div>
              {usedBy("font")}
              <div className="row">
                <button type="button" className="btn sm" disabled={offline || adding !== null} onClick={() => void add("font")}>
                  <Icon name="refresh" size="sm" /> {adding === "font" ? "Adding…" : "Replace…"}
                </button>
                <span className="spacer" />
                <button
                  type="button"
                  className="btn ghost sm danger"
                  onClick={() => {
                    const words = removeFontToast(draft);
                    change("the font removed", (d) => ({ ...d, font: null, parts: withoutFont(d.parts) }));
                    toaster.show({ kind: "info", title: words });
                  }}
                >
                  <Icon name="trash" size="sm" /> Remove
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="te-fdrop">
                <Icon name="upload" size="xl" />
                <b>No font of its own</b>
                <span>Every part uses a built-in font. Drop a font file here, or choose one, to use it in any part.</span>
                <span className="small dim">TTF, OTF or WOFF2</span>
              </div>
              <div className="row">
                <button type="button" className="btn sm primary" disabled={offline || adding !== null} onClick={() => void add("font")}>
                  <Icon name="plus" size="sm" /> {adding === "font" ? "Adding…" : "Add a font file…"}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
      <p className="small dim te-files-foot">
        {spell(
          "Pictures bigger than 1920 × 1080 are scaled down so OBS stays smooth. Replacing a file keeps every part that uses it; removing one puts those parts back to their background colour or Nunito. Like everything in the editor, these changes reach your stream when you press Save.",
        )}
      </p>
      {removing && draft.picture && (
        <RemovePictureDialog
          name={draft.picture.name}
          body={removePictureBody(draft)}
          onClose={(remove) => {
            setRemoving(false);
            if (!remove) return;
            change("the picture removed", (d) => ({ ...d, picture: null, parts: withoutPicture(d.parts) }));
            toaster.show({ kind: "info", title: "Picture removed. Save to keep the change." });
          }}
        />
      )}
    </div>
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
