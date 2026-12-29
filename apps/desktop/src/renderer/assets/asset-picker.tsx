/**
 * Choosing one file from the media library: S-10's "Choose a file…" (a sound), a
 * picture or a video for a new animation (S-O90), and S-57's sound or short video (Sounds). Lists the files of that kind (`assets.list`), plays a
 * sound, and "Add a file…" adds new ones from the system's file dialog (`files.pick`, then an
 * import job, which converts the file when it needs to and says how far it is), saying why one was
 * not added; a file just added is chosen. Closing the picker does not stop a file being added: it
 * goes on in Add files (S-A04).
 */
import { useEffect, useId, useRef, useState, type ReactElement } from "react";
import type { Asset, AssetKind } from "@showsteward/protocol";
import { Button, Dialog, EmptyState, Icon } from "@showsteward/ui";
import type { MediaPickKind } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { importAndWait } from "./assets-data.js";
import { importChip, importLine, metaLine } from "./assets-format.js";
import { AssetThumb, PlayButton } from "./media.js";

/** What the picker offers: one kind of file, or Sounds' sounds and short videos together (S-57). */
export type AssetPickKind = Exclude<MediaPickKind, "media"> | "sound-or-video" | "video-or-gif";

const WORDS: Readonly<Record<AssetPickKind, { title: string; one: string; many: string }>> = {
  image: { title: "Choose a picture", one: "picture", many: "pictures" },
  video: { title: "Choose a video", one: "video", many: "videos" },
  sound: { title: "Choose a sound", one: "sound", many: "sounds" },
  font: { title: "Choose a font", one: "font", many: "fonts" },
  "sound-or-video": { title: "Choose a sound or a short video", one: "sound or video", many: "sounds and videos" },
  "video-or-gif": { title: "Choose a video", one: "video or GIF", many: "videos and GIFs" },
};

const KINDS: Readonly<Record<AssetPickKind, readonly AssetKind[]>> = {
  image: ["image", "animated-image"],
  video: ["video"],
  sound: ["sound"],
  font: ["font"],
  "sound-or-video": ["sound", "video"],
  "video-or-gif": ["video", "animated-image"],
};

/** The system's file dialog for each: two kinds together come through the media one. */
const PICK: Readonly<Record<AssetPickKind, MediaPickKind>> = {
  image: "image",
  video: "video",
  sound: "sound",
  font: "font",
  "sound-or-video": "media",
  "video-or-gif": "media",
};

export interface AssetPickerProps {
  kind: AssetPickKind;
  /** The file chosen now, if any. */
  current: string | null;
  onPick: (asset: Asset) => void;
  onClose: () => void;
  /** Where focus goes on closing if what opened the picker has gone (a menu item). */
  fallbackFocus?: () => HTMLElement | null;
}

export function AssetPicker({ kind, current, onPick, onClose, fallbackFocus }: AssetPickerProps): ReactElement {
  const bridge = useBridge();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = `asset-picker-${useId()}`;
  const words = WORDS[kind];
  const [assets, setAssets] = useState<Asset[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(current);
  const [adding, setAdding] = useState(false);
  const [notes, setNotes] = useState<string[]>([]);
  /** The file being added now, in S-A04's words: "creeper-pop.mov: Converting · 62%. This video is 4K…". */
  const [working, setWorking] = useState<string | null>(null);

  const load = async (): Promise<Asset[]> => {
    const lists = await Promise.all(KINDS[kind].map((k) => bridge.request("assets.list", { kind: k })));
    const all = lists.flatMap((l) => l.assets);
    setAssets(all);
    return all;
  };

  useEffect(() => {
    load().catch((err: unknown) => setFailed(err instanceof Error ? err.message : String(err)));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when it opens
  }, []);

  const add = async (): Promise<void> => {
    if (adding) return;
    setAdding(true);
    const said: string[] = [];
    let last: string | null = null;
    try {
      for (const file of await bridge.files.pick(PICK[kind])) {
        try {
          const result = await importAndWait(bridge, file, (job) => setWorking(`${file.name}: ${importChip(job).text}. ${importLine(job)}`));
          if (!result.added) said.push(`${file.name} was not added. ${result.reason}`);
          else if (!KINDS[kind].includes(result.asset.kind)) said.push(`${file.name} was added to your media library, but it is not a ${words.one}.`);
          else {
            last = result.asset.id;
            if (result.duplicate) said.push(`${file.name} was already in your media library, as "${result.asset.name}".`);
            else said.push(...result.warnings.map((w) => `${file.name}: ${w}`));
          }
        } catch (err) {
          said.push(`${file.name} was not added. ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      await load();
      if (last) setChosen(last);
    } catch (err) {
      said.push(err instanceof Error ? err.message : String(err));
    } finally {
      setNotes(said);
      setWorking(null);
      setAdding(false);
    }
  };

  const pick = assets?.find((a) => a.id === chosen) ?? null;
  return (
    <Dialog
      ref={dialog}
      className="dialog wide as-picker"
      labelledBy={titleId}
      {...(fallbackFocus ? { fallbackFocus } : {})}
      onClose={(value) => {
        const asset = assets?.find((a) => a.id === value);
        if (asset) onPick(asset);
        onClose();
      }}
    >
      <div className="row">
        <h2 className="grow" id={titleId}>
          {words.title}
        </h2>
        <Button label="Close" icon="x" iconOnly variant="ghost" size="sm" onClick={() => dialog.current?.close("")} />
      </div>
      <p className="small">From your media library.</p>
      {failed ? (
        <p className="error">{failed}</p>
      ) : !assets ? (
        <p className="muted">Loading your {words.many}…</p>
      ) : assets.length === 0 ? (
        <EmptyState
          icon={kind === "sound" || kind === "sound-or-video" ? "volume" : kind === "font" ? "type" : kind === "video-or-gif" ? "video" : kind}
          title={`No ${words.many} yet`}
          text={`Add a ${words.one} from this computer to use it here.`}
        />
      ) : kind === "sound" || kind === "sound-or-video" ? (
        <div className="panel">
          <div className="list as-picker-list" role="list" aria-label={words.title}>
            {assets.map((asset) => (
              <div key={asset.id} role="listitem" className={asset.id === chosen ? "item hover on" : "item hover"}>
                <PlayButton asset={asset} />
                {asset.kind === "video" && <Icon name="video" size="sm" className="dim" />}
                <button
                  type="button"
                  className="as-row-pick"
                  aria-pressed={asset.id === chosen}
                  onClick={() => setChosen(asset.id)}
                  onDoubleClick={() => dialog.current?.close(asset.id)}
                >
                  <span className="t truncate">{asset.name}</span>
                  <span className="s">{metaLine(asset)}</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="grid g3 as-picker-grid">
          {assets.map((asset) => (
            <button
              key={asset.id}
              type="button"
              className={asset.id === chosen ? "card acard pick on" : "card acard pick"}
              aria-pressed={asset.id === chosen}
              onClick={() => setChosen(asset.id)}
              onDoubleClick={() => dialog.current?.close(asset.id)}
            >
              <AssetThumb asset={asset} />
              <b className="small truncate">{asset.name}</b>
              <span className="small dim">{metaLine(asset)}</span>
            </button>
          ))}
        </div>
      )}
      {(notes.length > 0 || working) && (
        <div role="status" className="col small as-picker-notes">
          {working && <span>{working}</span>}
          {notes.map((n, i) => (
            <span key={i}>{n}</span>
          ))}
        </div>
      )}
      <div className="row">
        <Button label={`Add a ${words.one}…`} icon="upload" busy={adding} onClick={() => void add()} />
        <span className="spacer" />
        <Button label="Cancel" variant="ghost" onClick={() => dialog.current?.close("")} />
        <Button label="Use this one" variant="primary" disabled={!pick} onClick={() => pick && dialog.current?.close(pick.id)} />
      </div>
    </Dialog>
  );
}
