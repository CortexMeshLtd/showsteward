/**
 * Animation Studio's asset browser (mock-up S-A03, docs/v2/mockups/animation.html #S-A03): every
 * picture, video, sound and font animations and alerts can use, with its size, format, where it came from
 * and where it is used. All / Built-in / Mine, search, a tab per kind, and the chosen file's details
 * on the right: its facts, what uses it, Rename and Remove. Removing is refused while anything uses the file, and the screen says what does.
 *
 * Fonts: the font files (built-in and the streamer's own), each written in its own face, then the
 * fonts on this computer that the streamer's own animations use (they are not files, so they are
 * not shared with an exported animation, S-A13).
 *
 * "Add to an animation" puts the chosen file (or font) into one of the streamer's own animations,
 * or a new one, and opens it in the editor (editor/media/add-to-animation.tsx). Opened from the
 * editor's "Browse assets" (#animations/assets/for/<id>), that animation is offered first.
 *
 * All data comes from `assets.*` (and `animations.*` for the fonts on this computer).
 */
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactElement } from "react";
import type { Asset, AssetRemoveResult, AssetUse } from "@showsteward/protocol";
import { Banner, Button, Dialog, EmptyState, Icon, nextIndex, Segmented, useConfirm, useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { MenuButton } from "../commands/commands-ui.js";
import { AddToAnimationDialog } from "../animations/editor/media/add-to-animation.js";
import type { AddedThing } from "../animations/editor/media/media-edit.js";
import { assetsForOf, FONT_SAMPLE, fontLine } from "../animations/editor/media/media-format.js";
import { useSystemFonts, type SystemFont } from "../animations/editor/media/system-fonts.js";
import type { AssetsData } from "./assets-data.js";
import {
  ASSET_TABS,
  bytesWords,
  filterAssets,
  formatWords,
  hasSound,
  lengthWords,
  metaLine,
  assetUseHref,
  usedWords,
  type AssetTab,
  type OriginFilter,
} from "./assets-format.js";
import { AssetThumb, FontSample, PlayButton } from "./media.js";
import { AssetWave } from "./asset-wave.js";

/** A font on this computer is chosen by this key, beside the files' ids. */
const SYSTEM = "system:";

const ORIGINS: readonly { label: string; value: OriginFilter }[] = [
  { label: "All", value: "all" },
  { label: "Built-in", value: "built-in" },
  { label: "Mine", value: "mine" },
];

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export function AssetsView({ assets, connection }: { assets: AssetsData; connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [confirm, confirmDialog] = useConfirm();
  const [tab, setTab] = useState<AssetTab>("img");
  const [origin, setOrigin] = useState<OriginFilter>("all");
  const [search, setSearch] = useState("");
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<{ id: string; result: Extract<AssetRemoveResult, { removed: false }> } | null>(null);
  const [renaming, setRenaming] = useState<Asset | null>(null);
  const [adding, setAdding] = useState<{ thing: AddedThing; name: string } | null>(null);
  const forId = assetsForOf(location.hash);
  const systemFonts = useSystemFonts(bridge, tab === "fnt" && connection === "connected");
  const tabsBase = useId();
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const content = useRef<HTMLDivElement>(null);

  const ready = assets.state.kind === "ready" ? assets.state : null;
  const all = useMemo(() => ready?.list.assets ?? [], [ready]);
  const visible = useMemo(() => filterAssets(all, tab, origin, search), [all, tab, origin, search]);
  // S-A03 Fonts: the fonts on this computer the streamer's animations use, under All only (they are neither built in nor files of theirs).
  const systemVisible = useMemo(() => {
    const words = search.trim().toLowerCase();
    return origin === "all" ? (systemFonts ?? []).filter((f) => !words || f.family.toLowerCase().includes(words)) : [];
  }, [systemFonts, origin, search]);
  const countOf = (t: AssetTab): number => filterAssets(all, t, origin, search).length + (t === "fnt" ? systemVisible.length : 0);
  // The chosen file: the one picked, or the first on show (S-A03 opens with one chosen).
  const chosenSystem = tab === "fnt" && chosenId?.startsWith(SYSTEM) ? (systemVisible.find((f) => SYSTEM + f.family === chosenId) ?? null) : null;
  const chosen = chosenSystem ? null : (visible.find((a) => a.id === chosenId) ?? visible[0] ?? null);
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
      ASSET_TABS.map(() => true),
    );
    if (index === null) return;
    event.preventDefault();
    tabRefs.current[index]?.focus();
    setTab(ASSET_TABS[index]!.tab);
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
          <span className="s">{fontLine({ origin: asset.origin, format: formatWords(asset), size: bytesWords(asset.bytes) })}</span>
        </button>
        <FontSample asset={asset} text={FONT_SAMPLE} className="grow" />
        <span className="s as-used">{usedWords(asset.useCount, usesOf(asset))}</span>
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
  } else if (visible.length === 0 && (tab !== "fnt" || systemVisible.length === 0)) {
    const kind = ASSET_TABS.find((t) => t.tab === tab)?.label.toLowerCase() ?? "files";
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
              : `${tab === "snd" ? "Sounds" : tab === "vid" ? "Videos" : "Pictures"} you add appear here, ready to use in animations and alerts.`
          }
          action={
            <a className="btn primary" href="#animations/assets/add">
              <Icon name="upload" size="sm" /> Add files
            </a>
          }
        />
      );
  } else if (tab === "fnt") {
    panel = (
      <div className="panel">
        <div className="list md-fonts" role="list" aria-label="Fonts">
          {/* As S-A03 orders them: ShowSteward's own, then the computer's, then the streamer's files. */}
          {visible.filter((a) => a.origin === "built-in").map(fontRow)}
          {systemVisible.map((font) => {
            const key = SYSTEM + font.family;
            const on = key === chosenId;
            return (
              <div key={key} role="listitem" className={on ? "item hover on" : "item hover"} onClick={() => setChosenId(key)}>
                <button type="button" className="as-row-pick md-font-name" aria-pressed={on} onClick={() => setChosenId(key)}>
                  <span className="t truncate">{font.family}</span>
                  <span className="s">{fontLine({ origin: "system" })}</span>
                </button>
                <span className="md-font-sample is-loaded grow" style={{ fontFamily: `"${font.family}", var(--font)` }}>
                  {FONT_SAMPLE}
                </span>
                <span className="s as-used">{systemUsedWords(font)}</span>
              </div>
            );
          })}
          {visible.filter((a) => a.origin !== "built-in").map(fontRow)}
        </div>
      </div>
    );
  } else if (tab === "snd") {
    panel = (
      <div className="panel">
        <div className="list as-sounds" role="list" aria-label="Sounds">
          {visible.map((asset) => {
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
  } else {
    panel = (
      <div className="grid auto as-grid">
        {visible.map((asset) => (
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
  }

  const tabIndex = ASSET_TABS.findIndex((t) => t.tab === tab);
  return (
    <div className="as">
      <header className="as-bar">
        {/* The page's one title (UX-032, SYS-12): the crumbs say it in sight. */}
        <h1 className="sr-only" tabIndex={-1}>
          Assets
        </h1>
        <div className="crumbs">
          Studio / Look / <a href="#animations">Animations</a> / <b>Assets</b>
        </div>
        <span className="spacer" />
        <Segmented
          label="Where files come from"
          options={ORIGINS.map((o) => ({ label: o.label }))}
          value={ORIGINS.findIndex((o) => o.value === origin)}
          onChange={(i) => setOrigin(ORIGINS[i]!.value)}
        />
        <div className="search as-search">
          <Icon name="search" size="sm" />
          <input
            className="input"
            type="search"
            placeholder="Search assets"
            aria-label="Search assets"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <a className="btn primary" href="#animations/assets/add">
          <Icon name="upload" size="sm" /> Add files
        </a>
      </header>
      <div className="tabs">
        <div className="lib-tablist" role="tablist" aria-label="Kinds of file" onKeyDown={onTabKey}>
          {ASSET_TABS.map((t, i) => {
            const button = (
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
                className={i === tabIndex ? "on" : undefined}
                tabIndex={i === tabIndex ? 0 : -1}
                onClick={() => setTab(t.tab)}
              >
                {t.label}
                {ready && <span className="dim num"> {countOf(t.tab)}</span>}
              </button>
            );
            return button;
          })}
        </div>
        <span className="spacer" />
        {ready && <span className="small dim as-total">Your files use {bytesWords(ready.list.totalBytes)} on this computer</span>}
      </div>
      <div className="as-body">
        <div
          className="content as-content"
          ref={content}
          id={`${tabsBase}-panel`}
          role="tabpanel"
          aria-labelledby={`${tabsBase}-tab-${tabIndex}`}
          tabIndex={-1}
        >
          {panel}
        </div>
        {chosenSystem ? (
          <SystemFontDetails
            font={chosenSystem}
            onAdd={() => setAdding({ thing: { kind: "system-font", family: chosenSystem.family }, name: chosenSystem.family })}
          />
        ) : (
          <Details
            asset={chosen}
            uses={chosen ? usesOf(chosen) : undefined}
            refusal={refusal && chosen && refusal.id === chosen.id ? refusal.result : null}
            onRename={setRenaming}
            onRemove={(a) => void remove(a)}
            onAdd={(a) => setAdding({ thing: { kind: "asset", asset: a }, name: a.name })}
          />
        )}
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
      {adding && (
        <AddToAnimationDialog thing={adding.thing} name={adding.name} forId={forId} onClose={() => setAdding(null)} fallbackFocus={() => content.current} />
      )}
      {confirmDialog}
    </div>
  );
}

/** "Used in 2 animations" for a font on this computer. */
const systemUsedWords = (font: SystemFont): string =>
  usedWords(
    font.uses.length,
    font.uses.map((u) => ({ where: "animation" as const, id: u.id, name: u.name })),
  );

/** S-A03's right-hand pane for a font on this computer: it is not a file, so it has no facts to show beyond where it is used. */
function SystemFontDetails({ font, onAdd }: { font: SystemFont; onAdd: () => void }): ReactElement {
  return (
    <aside className="pane r as-pane" aria-label={`${font.family} details`}>
      <div className="pane-h">
        <h3 aria-level={2} className="truncate" title={font.family}>
          {font.family}
        </h3>
      </div>
      <div className="pane-b grow">
        <div className="as-big">
          <div className="thumb checker as-thumb as-thumb-square">
            <span className="md-font-sample md-font-thumb is-loaded" style={{ fontFamily: `"${font.family}", var(--font)` }}>
              Aa
            </span>
          </div>
        </div>
        <div className="grid g2">
          <div className="tile">
            <span>Format</span>
            <b>Font</b>
          </div>
          <div className="tile">
            <span>From</span>
            <b>This computer</b>
          </div>
        </div>
        <div className="sec">
          <h4 aria-level={3}>Used in</h4>
          <UseLinks uses={font.uses.map((u) => ({ where: "animation" as const, id: u.id, name: u.name }))} />
        </div>
        <p className="small dim">
          This font is on this computer, not in your media library. It is not included when you share an animation; people without it see Nunito instead.
        </p>
        <span className="spacer" />
        <button type="button" className="btn" data-toasts-above="" onClick={onAdd}>
          <Icon name="plus" size="sm" /> Add to an animation
        </button>
      </div>
    </aside>
  );
}

interface DetailsProps {
  asset: Asset | null;
  uses: readonly AssetUse[] | undefined;
  refusal: Extract<AssetRemoveResult, { removed: false }> | null;
  onRename: (asset: Asset) => void;
  onRemove: (asset: Asset) => void;
  onAdd: (asset: Asset) => void;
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
function Details({ asset, uses, refusal, onRename, onRemove, onAdd }: DetailsProps): ReactElement {
  const refusalBox = useRef<HTMLDivElement>(null);
  // The pane scrolls; a refusal must be seen, so bring it into view when it appears.
  useEffect(() => {
    if (refusal) refusalBox.current?.scrollIntoView({ block: "nearest" });
  }, [refusal]);
  if (!asset) {
    return (
      <aside className="pane r as-pane" aria-label="File details">
        <div className="pane-h">
          <h3 aria-level={2}>No file chosen</h3>
        </div>
        <div className="pane-b grow">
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
    <aside className="pane r as-pane" aria-label={`${asset.name} details`}>
      <div className="pane-h">
        <h3 aria-level={2} className="truncate" title={asset.name}>
          {asset.name}
        </h3>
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
      <div className="pane-b grow">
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
          <h4 aria-level={3}>Used in</h4>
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
        <p className="small dim">
          Built-in assets cannot be removed. A file of your own can only be removed once no animation uses it, so nothing breaks on stream.
        </p>
        <span className="spacer" />
        <button type="button" className="btn" data-toasts-above="" onClick={() => onAdd(asset)}>
          <Icon name="plus" size="sm" /> Add to an animation
        </button>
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
