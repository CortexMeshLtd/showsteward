/**
 * Your files, the third tab of Themes (mock-up S-A03, decision 99): every picture, video, sound and font animations and alerts can
 * use, with its size, format, where it came from and where it is used. One row to narrow them down: search, a pill per kind, Mine
 * only and Built-in only. The chosen file's details are on the right: its facts, what uses it, Rename and Remove. Removing is refused while anything uses the file, and the page says what
 * does. A font is written in its own face, and a video can be made an animation from here.
 *
 * All data comes from `assets.*`.
 */
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactElement } from "react";
import { BASE_FOLDER, type Asset, type AssetRemoveResult, type AssetUse } from "@showsteward/protocol";
import { Banner, Button, Dialog, EmptyState, Icon, nextIndex, PageHeader, useConfirm, useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { MenuButton } from "../commands/commands-ui.js";
import { ADDING_FILES_ROUTE } from "../animations/animation-routes.js";
import { videoAnimation } from "../animations/examples.js";
import { SearchBox } from "../animations/animation-tiles.js";
import { useNewAnimation } from "../animations/new-animation.js";
import { ThemesTabs } from "../animations/themes-tabs.js";
import { useAssetsData } from "./assets-data.js";
import {
  ASSET_TABS,
  bytesWords,
  filterAssets,
  FONT_SAMPLE,
  fontLine,
  formatWords,
  hasSound,
  lengthWords,
  metaLine,
  assetUseHref,
  usedWords,
  type AssetKindTab,
  type AssetTab,
  type OriginFilter,
} from "./assets-format.js";
import { AssetThumb, FontSample, PlayButton } from "./media.js";
import { AssetWave } from "./asset-wave.js";

const PILLS: readonly { readonly tab: AssetTab; readonly label: string }[] = [{ tab: "all", label: "All" }, ...ASSET_TABS];
const ONLY: readonly { label: string; value: Exclude<OriginFilter, "all"> }[] = [
  { label: "Mine only", value: "mine" },
  { label: "Built-in only", value: "built-in" },
];

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export function AssetsScreen({ connection }: { connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const assets = useAssetsData(bridge, connection);
  const { making, make } = useNewAnimation();
  const toaster = useToaster();
  const [confirm, confirmDialog] = useConfirm();
  const [tab, setTab] = useState<AssetTab>("all");
  const [origin, setOrigin] = useState<OriginFilter>("all");
  const [search, setSearch] = useState("");
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<{ id: string; result: Extract<AssetRemoveResult, { removed: false }> } | null>(null);
  const [renaming, setRenaming] = useState<Asset | null>(null);
  const tabsBase = useId();
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const content = useRef<HTMLDivElement>(null);

  const ready = assets.state.kind === "ready" ? assets.state : null;
  const all = useMemo(() => ready?.list.assets ?? [], [ready]);
  // In the order they are on the page: with All, every kind has a part of its own.
  const parts = useMemo(
    () => ASSET_TABS.filter((t) => tab === "all" || t.tab === tab).map((t) => ({ ...t, files: filterAssets(all, t.tab, origin, search) })),
    [all, tab, origin, search],
  );
  const visible = parts.flatMap((p) => p.files);
  const countOf = (t: AssetTab): number => filterAssets(all, t, origin, search).length;
  // The chosen file: the one picked, or the first on show (S-A03 opens with one chosen).
  const chosen: Asset | null = visible.find((a) => a.id === chosenId) ?? visible[0] ?? null;
  const usesOf = (asset: Asset): readonly AssetUse[] | undefined => (asset.useCount === 0 ? [] : ready?.uses.get(asset.id));

  useEffect(() => {
    if (refusal && refusal.id !== chosen?.id) setRefusal(null);
  }, [chosen, refusal]);

  const onTabKey = (event: KeyboardEvent<HTMLElement>): void => {
    const at = tabRefs.current.findIndex((el) => el === document.activeElement);
    if (at < 0) return;
    const index = nextIndex(
      at,
      event.key,
      PILLS.map(() => true),
    );
    if (index === null) return;
    event.preventDefault();
    tabRefs.current[index]?.focus();
    setTab(PILLS[index]!.tab);
  };

  async function remove(asset: Asset): Promise<void> {
    const ok = await confirm({
      title: `Remove ${asset.name}?`,
      body: "It is taken out of your media library. The file you added it from is not changed.",
      confirmLabel: "Remove",
      icon: "trash",
      fallbackFocus: () => content.current,
    });
    if (!ok) return;
    try {
      const result = await bridge.request("assets.remove", { id: asset.id });
      if (result.removed) {
        setRefusal(null);
        toaster.show({ kind: "done", title: `Removed ${asset.name}` });
        await assets.load();
      } else {
        setRefusal({ id: asset.id, result });
      }
    } catch (err) {
      toaster.show({ kind: "problem", title: "Not removed", text: errorText(err) });
    }
  }

  /** One font file in S-A03's Fonts tab, written in its own face. */
  const fontRow = (asset: Asset): ReactElement => {
    const on = asset.id === chosen?.id;
    return (
      <div key={asset.id} role="listitem" className={on ? "item hover on" : "item hover"} onClick={() => setChosenId(asset.id)}>
        <button type="button" className="as-row-pick md-font-name" aria-pressed={on} onClick={() => setChosenId(asset.id)}>
          <span className="t truncate">{asset.name}</span>
          <span className="s">{fontLine(asset)}</span>
        </button>
        <FontSample asset={asset} text={FONT_SAMPLE} className="grow" />
        <span className="s as-used">{usedWords(asset.useCount, usesOf(asset))}</span>
      </div>
    );
  };
  /** The files of one kind: fonts and sounds in a list, pictures and videos as cards. */
  const listOf = (kind: AssetKindTab, files: readonly Asset[]): ReactElement => {
    if (kind === "fnt")
      return (
        <div className="panel">
          <div className="list md-fonts" role="list" aria-label="Fonts">
            {files.map(fontRow)}
          </div>
        </div>
      );
    if (kind === "snd")
      return (
        <div className="panel">
          <div className="list as-sounds" role="list" aria-label="Sounds">
            {files.map((asset) => {
              const on = asset.id === chosen?.id;
              return (
                <div key={asset.id} role="listitem" className={on ? "item hover on" : "item hover"} onClick={() => setChosenId(asset.id)}>
                  <PlayButton asset={asset} />
                  <button type="button" className="as-row-pick" aria-pressed={on} onClick={() => setChosenId(asset.id)}>
                    <span className="t truncate">{asset.name}</span>
                    <span className="s">{metaLine(asset)}</span>
                  </button>
                  <AssetWave asset={asset.id} />
                  <span className="s as-used">{usedWords(asset.useCount, usesOf(asset))}</span>
                </div>
              );
            })}
          </div>
        </div>
      );
    return (
      <div className="grid auto as-grid">
        {files.map((asset) => (
          <button
            key={asset.id}
            type="button"
            className={asset.id === chosen?.id ? "card acard pick on" : "card acard pick"}
            aria-pressed={asset.id === chosen?.id}
            onClick={() => setChosenId(asset.id)}
          >
            <AssetThumb asset={asset} />
            <b className="as-card-name" title={asset.name}>
              {asset.name}
            </b>
            <span className="small muted">{metaLine(asset)}</span>
            <span className="small dim">{usedWords(asset.useCount, usesOf(asset))}</span>
          </button>
        ))}
      </div>
    );
  };

  let panel: ReactElement;
  if (!ready) {
    panel =
      assets.state.kind === "error" ? (
        <Banner tone="bad" title="The media library could not be loaded" text="ShowSteward will try again when it is connected." icon="alert" />
      ) : (
        <p className="muted">{connection === "connected" ? "Loading your files…" : "Waiting for ShowSteward…"}</p>
      );
  } else if (visible.length === 0) {
    const kind = tab === "all" ? "files" : ASSET_TABS.find((t) => t.tab === tab)!.label.toLowerCase();
    panel =
      search.trim() || origin !== "all" ? (
        <EmptyState
          icon="search"
          title={`No ${kind} match`}
          text="Try other words, or show all files."
          action={
            <Button
              label="Show all"
              onClick={() => {
                setSearch("");
                setOrigin("all");
              }}
            />
          }
        />
      ) : (
        <EmptyState
          icon={tab === "snd" ? "volume" : tab === "vid" ? "video" : tab === "fnt" ? "type" : "image"}
          title={`No ${kind} yet`}
          text={
            tab === "fnt"
              ? "Fonts you add (TTF, OTF or WOFF2) appear here, ready to use in animations."
              : `${tab === "snd" ? "Sounds" : tab === "vid" ? "Videos" : tab === "img" ? "Pictures" : "Files"} you add appear here, ready to use in animations and alerts.`
          }
          action={
            <a className="btn primary" href={ADDING_FILES_ROUTE}>
              <Icon name="upload" size="sm" /> Add files
            </a>
          }
        />
      );
  } else {
    panel = (
      <>
        {parts.flatMap((p) =>
          p.files.length === 0
            ? []
            : [
                <section key={p.tab} className="sec as-part" aria-label={p.label}>
                  {tab === "all" && <h2>{p.label}</h2>}
                  {listOf(p.tab, p.files)}
                </section>,
              ],
        )}
      </>
    );
  }

  const tabIndex = PILLS.findIndex((t) => t.tab === tab);
  return (
    <div className="as">
      <PageHeader
        title="Themes"
        lead="Your pictures, videos, sounds and fonts, for any theme or animation."
        actions={
          <a className="btn primary" href={ADDING_FILES_ROUTE}>
            <Icon name="upload" size="sm" /> Add files
          </a>
        }
      />
      <ThemesTabs at="files" />
      <div className="af-filters">
        <SearchBox label="Search your files" placeholder="Search" value={search} onChange={setSearch} />
        <div className="as-kinds" role="tablist" aria-label="Kinds of file" onKeyDown={onTabKey}>
          {PILLS.map((t, i) => (
            <button
              key={t.tab}
              ref={(el) => {
                tabRefs.current[i] = el;
              }}
              type="button"
              role="tab"
              id={`${tabsBase}-tab-${i}`}
              aria-controls={`${tabsBase}-panel`}
              aria-selected={i === tabIndex ? "true" : "false"}
              className="af-pill"
              tabIndex={i === tabIndex ? 0 : -1}
              onClick={() => setTab(t.tab)}
            >
              {t.label}
              {ready && <span className="dim num"> {countOf(t.tab)}</span>}
            </button>
          ))}
        </div>
        {ONLY.map(({ label, value }) => (
          <button key={value} type="button" className="af-pill" aria-pressed={origin === value} onClick={() => setOrigin(origin === value ? "all" : value)}>
            {label}
          </button>
        ))}
        <span className="spacer" />
        {ready && <span className="small dim as-total">{bytesWords(ready.list.totalBytes)}, stored locally on this PC</span>}
      </div>
      <div className="as-body">
        <div className="as-content" ref={content} id={`${tabsBase}-panel`} role="tabpanel" aria-labelledby={`${tabsBase}-tab-${tabIndex}`} tabIndex={-1}>
          {panel}
        </div>
        <Details
          asset={chosen}
          uses={chosen ? usesOf(chosen) : undefined}
          refusal={refusal && chosen && refusal.id === chosen.id ? refusal.result : null}
          onRename={setRenaming}
          onRemove={(a) => void remove(a)}
          making={making}
          onMake={(a) => void make((id) => videoAnimation(id, a), BASE_FOLDER)}
        />
      </div>
      {renaming && (
        <RenameDialog
          asset={renaming}
          onClose={() => setRenaming(null)}
          onRenamed={async (name) => {
            toaster.show({ kind: "done", title: `Renamed to ${name}` });
            await assets.load();
          }}
        />
      )}
      {confirmDialog}
    </div>
  );
}

interface DetailsProps {
  asset: Asset | null;
  uses: readonly AssetUse[] | undefined;
  refusal: Extract<AssetRemoveResult, { removed: false }> | null;
  onRename: (asset: Asset) => void;
  onRemove: (asset: Asset) => void;
  making: boolean;
  onMake: (video: Asset) => void;
}

function UseLinks({ uses }: { uses: readonly AssetUse[] }): ReactElement {
  return (
    <div className="col small as-uses">
      {uses.map((use) => (
        <a key={`${use.where}-${use.id}`} href={assetUseHref(use)}>
          {use.name}
        </a>
      ))}
    </div>
  );
}

/** S-A03's right-hand pane: the chosen file. */
function Details({ asset, uses, refusal, onRename, onRemove, making, onMake }: DetailsProps): ReactElement {
  const refusalBox = useRef<HTMLDivElement>(null);
  // The pane scrolls; a refusal must be seen, so bring it into view when it appears.
  useEffect(() => {
    if (refusal) refusalBox.current?.scrollIntoView({ block: "nearest" });
  }, [refusal]);
  if (!asset) {
    return (
      <aside className="card as-pane" aria-label="File details">
        <div className="as-pane-head">
          <h2>No file chosen</h2>
        </div>
        <div className="as-pane-body">
          <p className="small dim">Choose a file to see its details and where it is used.</p>
        </div>
      </aside>
    );
  }
  const builtIn = asset.origin === "built-in";
  // A font has no length or pixels: its three facts sit in one row.
  const size =
    asset.kind === "sound"
      ? { label: "Length", value: lengthWords(asset.durationMs) ?? "Not known" }
      : asset.kind === "font"
        ? null
        : { label: "Pixels", value: asset.width && asset.height ? `${asset.width} × ${asset.height}` : "Not known" };
  return (
    <aside className="card as-pane" aria-label={`${asset.name} details`}>
      <div className="as-pane-head">
        <h2 className="truncate" title={asset.name}>
          {asset.name}
        </h2>
        <span className="spacer" />
        <MenuButton
          label={`${asset.name}: more`}
          trigger={
            <button type="button" className="btn ghost icon sm" aria-label="More" title="More">
              <Icon name="more" size="sm" />
            </button>
          }
          items={() => [
            { label: "Rename…", icon: "edit", later: builtIn ? "Built-in" : undefined, onSelect: () => onRename(asset) },
            { label: "Remove…", icon: "trash", danger: true, later: builtIn ? "Built-in" : undefined, onSelect: () => onRemove(asset) },
          ]}
        />
      </div>
      <div className="as-pane-body">
        <div className="as-big">
          <AssetThumb asset={asset} square />
          {hasSound(asset) && (
            <div className="as-big-play">
              <PlayButton asset={asset} size="md" />
            </div>
          )}
        </div>
        <div className={size ? "grid g2" : "grid g3"}>
          <div className="tile">
            <span>Format</span>
            <b>{formatWords(asset)}</b>
          </div>
          <div className="tile">
            <span>Size</span>
            <b>{bytesWords(asset.bytes)}</b>
          </div>
          {size && (
            <div className="tile">
              <span>{size.label}</span>
              <b>{size.value}</b>
            </div>
          )}
          <div className="tile">
            <span>From</span>
            <b>{builtIn ? "Built-in" : "Mine"}</b>
          </div>
        </div>
        <div className="sec">
          <h3>Used in</h3>
          {uses === undefined ? (
            <p className="small dim">{usedWords(asset.useCount)}</p>
          ) : uses.length === 0 ? (
            <p className="small dim">Not used yet</p>
          ) : (
            <UseLinks uses={uses} />
          )}
        </div>
        {refusal && (
          <div role="alert" ref={refusalBox}>
            <Banner tone="warn" icon="alert" title={`${asset.name} was not removed`} text={refusal.reason} asWritten />
            {/* "Used in" above already links to them when the uses are known. */}
            {uses === undefined && refusal.usedBy.length > 0 && <UseLinks uses={refusal.usedBy} />}
          </div>
        )}
        <p className="small dim">Built-in files cannot be removed. A file of your own can only be removed once nothing uses it, so nothing breaks on stream.</p>
        {asset.kind === "video" && <Button icon="film" label="Make an animation of it" busy={making} onClick={() => onMake(asset)} />}
      </div>
    </aside>
  );
}

function RenameDialog({ asset, onClose, onRenamed }: { asset: Asset; onClose: () => void; onRenamed: (name: string) => Promise<void> }): ReactElement {
  const bridge = useBridge();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = `as-rename-${useId()}`;
  const inputId = `${titleId}-name`;
  const [name, setName] = useState(asset.name);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    try {
      const renamed = await bridge.request("assets.rename", { id: asset.id, name });
      dialog.current?.close("saved");
      await onRenamed(renamed.name);
    } catch (err) {
      setProblem(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog ref={dialog} labelledBy={titleId} onClose={onClose}>
      <h2 id={titleId}>Rename {asset.name}</h2>
      <form
        className="col"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <div className="field">
          <label htmlFor={inputId}>Name</label>
          <input
            id={inputId}
            className="input"
            autoFocus
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
            aria-invalid={problem ? "true" : undefined}
            aria-describedby={problem ? `${inputId}-error` : undefined}
          />
          {problem && (
            <span className="error" id={`${inputId}-error`}>
              {problem}
            </span>
          )}
        </div>
        <p className="small">Only the name ShowSteward shows changes. Animations and alerts that use it keep working.</p>
        <div className="row end">
          <Button label="Cancel" variant="ghost" onClick={() => dialog.current?.close("")} />
          <Button label="Rename" variant="primary" type="submit" busy={busy} disabled={!name.trim()} />
        </div>
      </form>
    </Dialog>
  );
}
