/**
 * Animation Studio's asset importer (mock-up S-A04, docs/v2/mockups/animation.html #S-A04): drop
 * files on the window or choose them, and each one says plainly what happened to it. Each file is
 * one of the Core's import jobs (assets-data.ts): waiting ("Next in line"), being checked, being
 * converted ("Converting · 62%", with its bar and about how long is left), added (with what
 * converting did: "Converted MOV to WebM so the transparent background works. 48 MB became 6.2
 * MB."), not added and why, or cancelled. A file still working can be cancelled (X); a finished one
 * dismissed. The list lives in the Core, so it is still there after going to another screen.
 *
 * "Wait to convert videos while I am live" is remembered (settings area "media-import"). When
 * ShowSteward's converter is missing, a banner says so: files that need converting are then not added.
 *
 * The paths come only from the file dialog the main process opens (`files.pick`) or from files
 * dropped on the window (`files.dropped`, where the preload reads each path); the main process
 * refuses any other path.
 *
 * Every format in the drop area's list can be added: fonts (TTF, OTF, WOFF2) too.
 */
import { useRef, useState, type CSSProperties, type DragEvent, type ReactElement } from "react";
import type { Asset } from "@showsteward/protocol";
import { Banner, Button, Chip, Icon, useToaster } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import type { AssetsData } from "./assets-data.js";
import { bytesWords, cancellable, DROP_FORMATS, fileIcon, finished, importChip, importLine, workingWords, type ImportRow } from "./assets-format.js";
import { AssetPreviewDialog } from "./media.js";

const LATER_FORMAT = "comes in a later version";
const WAIT_LABEL = "Wait to convert videos while I am live, so the stream keeps all of the computer's power";

export function AssetImporter({ assets }: { assets: AssetsData }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [over, setOver] = useState(false);
  const [picking, setPicking] = useState(false);
  const [preview, setPreview] = useState<Asset | null>(null);
  const depth = useRef(0);
  const working = workingWords(assets.rows);

  const choose = async (): Promise<void> => {
    if (picking) return;
    setPicking(true);
    try {
      assets.add(await bridge.files.pick("media"));
    } catch (err) {
      toaster.show({ kind: "problem", title: "Files could not be chosen", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setPicking(false);
    }
  };

  const onDrop = async (event: DragEvent<HTMLDivElement>): Promise<void> => {
    event.preventDefault();
    depth.current = 0;
    setOver(false);
    const files = Array.from(event.dataTransfer.files);
    if (files.length === 0) return;
    try {
      const picked = await bridge.files.dropped(files);
      if (picked.length === 0)
        toaster.show({ kind: "problem", title: "Nothing to add", text: "Only files on this computer can be added. Save it first, then drop the file." });
      assets.add(picked);
    } catch (err) {
      toaster.show({ kind: "problem", title: "Those files could not be added", text: err instanceof Error ? err.message : String(err) });
    }
  };

  const setWait = (wait: boolean): void => {
    assets.setWaitWhileLive(wait).catch((err: unknown) => {
      toaster.show({ kind: "problem", title: "That was not saved", text: err instanceof Error ? err.message : String(err) });
    });
  };

  return (
    <div className="as">
      <header className="as-bar">
        <h1 className="sr-only" tabIndex={-1}>
          Add files
        </h1>
        <div className="crumbs">
          Studio / Look / <a href="#animations">Animations</a> / <a href="#animations/assets">Assets</a> / <b>Add files</b>
        </div>
        <span className="spacer" />
        <span role="status" className="as-working">
          {working && (
            <Chip tone="info" icon="refresh">
              {working}
            </Chip>
          )}
        </span>
        <a
          className="btn"
          href="#animations/assets"
          onClick={() => {
            assets.clearFinished();
          }}
        >
          Done
        </a>
      </header>
      <div className="content as-import">
        <div className="col as-import-col">
          <div
            className={over ? "drop as-drop over" : "drop as-drop"}
            onDragEnter={(e) => {
              e.preventDefault();
              depth.current += 1;
              setOver(true);
            }}
            onDragOver={(e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = "copy";
            }}
            onDragLeave={() => {
              depth.current = Math.max(0, depth.current - 1);
              if (depth.current === 0) setOver(false);
            }}
            onDrop={(e) => void onDrop(e)}
          >
            <Icon name="upload" size="xl" />
            <b className="as-drop-title">Drop pictures, videos, sounds or fonts here</b>
            <span>
              {DROP_FORMATS.map((group, g) => (
                <span key={g}>
                  {g > 0 && " · "}
                  {group.map((f, i) => (
                    <span key={f.text}>
                      {i > 0 && ", "}
                      {f.later ? (
                        <span className="as-fmt-later" title={`${f.text} ${LATER_FORMAT}`}>
                          {f.text}
                          <span className="sr-only"> ({LATER_FORMAT})</span>
                        </span>
                      ) : (
                        f.text
                      )}
                    </span>
                  ))}
                </span>
              ))}
            </span>
            <Button label="Choose files" busy={picking} onClick={() => void choose()} />
          </div>
          <label className="row as-wait">
            <input
              type="checkbox"
              className="box"
              checked={assets.waitWhileLive ?? true}
              disabled={assets.waitWhileLive === null}
              onChange={(e) => setWait(e.target.checked)}
            />
            <span className="small muted">{WAIT_LABEL}</span>
          </label>

          {assets.converter?.available === false && (
            <Banner
              tone="warn"
              icon="alert"
              title="Files cannot be converted on this computer"
              text={`${assets.converter.reason ?? "ShowSteward's converter is not working, so files that need converting cannot be added."} Pictures, videos and sounds that OBS can already play are still added.`}
              asWritten
            />
          )}

          {assets.rows.length > 0 && (
            <div className="panel">
              <div className="list as-import-list" role="list" aria-label="Files">
                {assets.rows.map((row) => (
                  <Row key={row.id} row={row} onCancel={() => assets.cancel(row.id)} onDismiss={() => assets.dismiss(row.id)} onPreview={setPreview} />
                ))}
              </div>
            </div>
          )}

          <p className="small dim">
            Your original files are not changed. ShowSteward keeps its own copy, and keeps the original of anything it converts so it can be converted again
            later. They are stored locally on this computer, and we have no access to them.
          </p>
        </div>
      </div>
      {preview && <AssetPreviewDialog asset={preview} onClose={() => setPreview(null)} />}
    </div>
  );
}

/** The row's icon: what the file was, from its name ("party-parrot.gif" is a picture, as S-A04 shows it), or else what it became. */
function rowIcon(name: string, kind: Asset["kind"] | null): ReturnType<typeof fileIcon> {
  const byName = fileIcon(name);
  return byName === "alert" && kind ? fileIcon(name, kind) : byName;
}

interface RowProps {
  row: ImportRow;
  onCancel: () => void;
  onDismiss: () => void;
  onPreview: (asset: Asset) => void;
}

/** One file in S-A04's list. */
function Row({ row, onCancel, onDismiss, onPreview }: RowProps): ReactElement {
  const result = row.result;
  const asset = result?.added ? result.asset : null;
  const refused = row.state === "not-added";
  const chip = importChip(row);
  const tone = refused ? "bad" : asset ? "good" : row.state === "checking" || row.state === "converting" ? "warn" : null;
  const bytes = asset?.bytes ?? row.bytes;
  const size = bytes === null ? null : bytesWords(bytes);
  const percent = row.progress === null ? null : Math.round(row.progress * 100);

  return (
    <div className="item as-import-row" role="listitem">
      <Icon name={refused ? "alert" : rowIcon(row.fileName, asset?.kind ?? row.kind)} className={tone ? `as-tone-${tone}` : "as-tone-none"} />
      <div className="grow as-import-main">
        <div className="t">
          <span className="as-import-name">{row.fileName}</span>{" "}
          <Chip tone={chip.tone ?? undefined} icon={chip.icon ?? undefined}>
            {chip.text}
          </Chip>
        </div>
        <div className="s">{importLine(row)}</div>
        {row.state === "converting" && percent !== null && (
          <div className="progress" role="progressbar" aria-label={`${row.fileName}: converting`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
            <i style={{ "--v": `${percent}%` } as CSSProperties} />
          </div>
        )}
        {(row.state === "checking" || (row.state === "converting" && percent === null)) && (
          <div
            className="progress as-progress-busy"
            role="progressbar"
            aria-label={`${row.fileName}: ${row.state === "checking" ? "being checked" : "converting"}`}
          >
            <i />
          </div>
        )}
        {row.state === "waiting" && (
          <div
            className="progress as-progress-wait"
            role="progressbar"
            aria-label={`${row.fileName}: waiting`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={0}
          >
            <i />
          </div>
        )}
      </div>
      {size && <span className="s num">{size}</span>}
      {cancellable(row) && (
        <Button label={`Cancel ${row.fileName}`} title="Cancel this file" asWritten icon="x" iconOnly variant="ghost" size="sm" onClick={onCancel} />
      )}
      {asset && (
        <Button
          label={`Preview ${asset.name}`}
          asWritten
          title="Preview"
          icon={asset.kind === "image" || asset.kind === "animated-image" || asset.kind === "font" ? "eye" : "play"}
          iconOnly
          variant="ghost"
          size="sm"
          onClick={() => onPreview(asset)}
        />
      )}
      {finished(row) && !asset && <Button label="Dismiss" variant="ghost" size="sm" onClick={onDismiss} />}
    </div>
  );
}
