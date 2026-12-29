/**
 * Media library pieces shared by S-A03, S-A04, the asset picker and S-10's sound: a file's
 * thumbnail, playing a sound in the window, and a file shown larger.
 * Files are loaded from the window's own `/assets/<id>` (the Core's overlay server, through the app
 * scheme); nothing is fetched from anywhere else.
 */
import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactElement, type ReactNode } from "react";
import { assetPath, type Asset } from "@showsteward/protocol";
import { Button, Dialog, Icon } from "@showsteward/ui";
import { formatWords, lengthWords } from "./assets-format.js";

// ---------- playing a sound in the window ----------

/** A part of a file to play: from and to, ms into it (Sounds' "The part that plays", S-56 and S-57). */
export interface PlayPart {
  startMs: number;
  endMs: number;
}

export interface SoundPlayer {
  /** The id of what is playing now, or null. */
  playing: string | null;
  /** Plays `src` (stopping anything else), or stops it if it is the one playing. With `part`, only that part. */
  toggle(key: string, src: string, volume?: number, part?: PlayPart): void;
  stop(): void;
  /** How far what is playing has got, ms from where it started; 0 when nothing plays. */
  position(): number;
}

/** One sound at a time for the whole window. */
const sound = (() => {
  let audio: HTMLAudioElement | null = null;
  let from = 0;
  let playing: string | null = null;
  const listeners = new Set<() => void>();
  const set = (key: string | null): void => {
    playing = key;
    for (const l of [...listeners]) l();
  };
  const stop = (): void => {
    const el = audio;
    audio = null;
    if (el) {
      el.pause();
      el.removeAttribute("src");
      el.load();
    }
    if (playing !== null) set(null);
  };
  return {
    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    playing: (): string | null => playing,
    stop,
    position: (): number => (audio ? Math.max(0, Math.round(audio.currentTime * 1000) - from) : 0),
    toggle(key: string, src: string, volume = 1, part?: PlayPart): void {
      const was = playing;
      stop();
      if (was === key) return;
      const el = new Audio(src);
      el.volume = Math.max(0, Math.min(1, volume));
      audio = el;
      from = part ? Math.max(0, part.startMs) : 0;
      const ended = (): void => {
        if (audio === el) stop();
      };
      el.addEventListener("ended", ended);
      el.addEventListener("error", ended);
      if (part) {
        el.currentTime = from / 1000;
        el.addEventListener("timeupdate", () => {
          if (el.currentTime * 1000 >= part.endMs) ended();
        });
      }
      set(key);
      void el.play().catch(ended);
    },
  };
})();

/** The window's sound player; a sound stops when the screen that started it goes. */
export function useSoundPlayer(): SoundPlayer {
  const playing = useSyncExternalStore(sound.subscribe, sound.playing);
  const mine = useRef(new Set<string>());
  useEffect(
    () => () => {
      const now = sound.playing();
      if (now !== null && mine.current.has(now)) sound.stop();
    },
    [],
  );
  return {
    playing,
    toggle: (key, src, volume, part) => {
      mine.current.add(key);
      sound.toggle(key, src, volume, part);
    },
    stop: sound.stop,
    position: sound.position,
  };
}

/** A play / stop button for a sound (or a video's sound). */
export function PlayButton({ asset, size = "sm", label }: { asset: Pick<Asset, "id" | "name">; size?: "sm" | "md"; label?: string }): ReactElement {
  const player = useSoundPlayer();
  const on = player.playing === asset.id;
  return (
    <Button
      label={on ? `Stop ${asset.name}` : (label ?? `Play ${asset.name}`)}
      asWritten
      icon={on ? "stop" : "play"}
      iconOnly
      size={size}
      pressed={on}
      onClick={(event) => {
        event.stopPropagation();
        player.toggle(asset.id, assetPath(asset.id));
      }}
    />
  );
}

// ---------- a font file, loaded in the window ----------

/** Font files the window has loaded, by asset id: the family name it was given, once loaded (null if it could not be). */
const fontLoads = new Map<string, Promise<string | null>>();

/** The family name to write in a font file of the media library, loaded through the FontFace API from the window's own /assets/<id>. */
export function loadAssetFont(id: string): Promise<string | null> {
  let load = fontLoads.get(id);
  if (!load) {
    const family = `ss-asset-${id.replace(/[^A-Za-z0-9_-]/g, "-")}`;
    if (typeof FontFace === "undefined") load = Promise.resolve(null);
    else {
      const face = new FontFace(family, `url("${assetPath(id)}")`);
      document.fonts.add(face);
      load = face.load().then(
        () => family,
        () => null,
      );
    }
    fontLoads.set(id, load);
  }
  return load;
}

/** The CSS font-family for a font file once it has loaded; null until then, or if it cannot be read. */
export function useAssetFont(id: string | null): string | null {
  const [family, setFamily] = useState<{ id: string; family: string | null } | null>(null);
  useEffect(() => {
    if (!id) return;
    let current = true;
    void loadAssetFont(id).then((f) => current && setFamily({ id, family: f }));
    return () => {
      current = false;
    };
  }, [id]);
  return family && family.id === id && family.family ? `"${family.family}", var(--font)` : null;
}

/** Words written in a font file of the media library (S-A03's Fonts tab), in the window's own font until it has loaded. */
export function FontSample({
  asset,
  text,
  className,
  picture = false,
}: {
  asset: Pick<Asset, "id" | "name">;
  text: string;
  className?: string;
  /** Beside the font's name: its letters are only looked at. */
  picture?: boolean;
}): ReactElement {
  const family = useAssetFont(asset.id);
  const italic = /italic/i.test(asset.name);
  return (
    <span
      className={["md-font-sample", className, family ? "is-loaded" : null].filter(Boolean).join(" ")}
      aria-hidden={picture || undefined}
      style={family ? { fontFamily: family, fontStyle: italic ? "italic" : undefined } : undefined}
    >
      {text}
    </span>
  );
}

// ---------- a file's picture ----------

/** S-A03's card picture: the picture itself, the video's first frame, a font's letters, or a sound's icon. */
export function AssetThumb({ asset, className, square }: { asset: Asset; className?: string; square?: boolean }): ReactElement {
  const [broken, setBroken] = useState(false);
  const length = asset.kind === "video" || asset.kind === "animated-image" ? lengthWords(asset.durationMs) : null;
  const cls = ["thumb", "checker", "as-thumb", square && "as-thumb-square", className].filter(Boolean).join(" ");
  let inner: ReactNode;
  if (asset.kind === "font") inner = <FontSample asset={asset} text="Aa" className="md-font-thumb" picture />;
  else if (broken || asset.kind === "sound")
    inner = <Icon name={asset.kind === "sound" ? "volume" : asset.kind === "video" ? "video" : "image"} size="lg" className="as-thumb-icon" />;
  else if (asset.kind === "video")
    inner = <video className="as-thumb-media" src={assetPath(asset.id)} muted preload="metadata" playsInline onError={() => setBroken(true)} />;
  else inner = <img className="as-thumb-media" src={assetPath(asset.id)} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} />;
  return (
    <div className={cls}>
      {inner}
      {length && <span className="len">{length}</span>}
    </div>
  );
}

// ---------- a file shown larger ----------

export function AssetPreviewDialog({ asset, onClose }: { asset: Asset; onClose: () => void }): ReactElement {
  const titleId = `asset-preview-${useId()}`;
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <Dialog ref={dialog} className="dialog wide as-preview" labelledBy={titleId} onClose={onClose}>
      <div className="row">
        <h2 className="grow truncate" id={titleId}>
          {asset.name}
        </h2>
        <Button label="Close" icon="x" iconOnly variant="ghost" size="sm" onClick={() => dialog.current?.close("")} />
      </div>
      <div className="thumb checker as-preview-stage">
        {asset.kind === "font" ? (
          <FontSample asset={asset} text="mossy_owl just followed" className="md-font-preview" />
        ) : asset.kind === "sound" ? (
          <audio src={assetPath(asset.id)} controls autoPlay />
        ) : asset.kind === "video" ? (
          <video src={assetPath(asset.id)} controls autoPlay playsInline />
        ) : (
          <img src={assetPath(asset.id)} alt={asset.name} />
        )}
      </div>
      <p className="small muted">
        {[formatWords(asset), asset.width && asset.height ? `${asset.width} × ${asset.height}` : null, lengthWords(asset.durationMs)]
          .filter(Boolean)
          .join(" · ")}
      </p>
    </Dialog>
  );
}
