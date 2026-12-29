/**
 * Add an animation (S-O90): from a video, in HTML from a small example that works, as a copy of one there is, by the streamer's
 * own assistant, or from a file somebody sent. Whichever it is, it goes in the folder chosen at the foot.
 */
import { useId, useMemo, useRef, useState, type ReactElement } from "react";
import type { Asset } from "@showsteward/protocol";
import { Dialog, Icon, type IconName } from "@showsteward/ui";
import { AssetPicker } from "../assets/asset-picker.js";
import { AnimationPicker } from "./animation-picker.js";
import { IMPORT_ROUTE } from "./animation-routes.js";
import { useAnimations } from "./animations-data.js";
import { foldersOf, seconds } from "./animations-format.js";
import { AskAssistantDialog } from "./ask-assistant.js";
import { EXAMPLES, videoAnimation, type Example } from "./examples.js";
import { LibraryThumb } from "./library-stage.js";
import { useNewAnimation } from "./new-animation.js";
import { useAnimationActions } from "./own-actions.js";
import { setImportFolder } from "./package-state.js";

type Way = "video" | "html" | "copy" | "ask" | "file";
const WAYS: readonly { readonly way: Way; readonly icon: IconName; readonly title: string; readonly about: string }[] = [
  { way: "video", icon: "film", title: "Use a video", about: "MP4, WebM or GIF. See-through video works." },
  { way: "html", icon: "command", title: "Write it in HTML", about: "Starts from a small example that already works." },
  { way: "copy", icon: "copy", title: "Start from one you have", about: "Copies any animation, so you only change what you want." },
  { way: "ask", icon: "sparkle", title: "Ask your AI assistant", about: "Say what you want. Nothing plays it until you pick it." },
  { way: "file", icon: "download", title: "Bring one in from a file", about: "Checked before it's added." },
];

/** `folder`: the one it was opened from, which it goes in unless another is chosen. `onClose`: it is done with, made or not. */
export function AddAnimation({ folder: from, onClose }: { folder: string; onClose: () => void }): ReactElement {
  const { entries, own, settings } = useAnimations();
  const folders = foldersOf(entries ?? [], own, settings?.theme ?? "");
  const [folder, setFolder] = useState(from);
  const [step, setStep] = useState<Way | null>(null);
  const { make } = useNewAnimation();
  const actions = useAnimationActions();
  const [picturing, setPicturing] = useState<Example | null>(null);
  const start = (example: Example, picture = ""): void => void make((id) => example.make(id, example.name, picture), folder);

  if (picturing) return <AssetPicker kind="image" current={null} onPick={(picture) => start(picturing, picture.id)} onClose={onClose} />;
  switch (step) {
    case "video":
      return (
        <AssetPicker kind="video-or-gif" current={null} onPick={(video: Asset) => void make((id) => videoAnimation(id, video), folder)} onClose={onClose} />
      );
    case "html":
      return (
        <Examples
          onPick={(example) => {
            if (example.picture) setPicturing(example);
            else {
              start(example);
              onClose();
            }
          }}
          onClose={onClose}
        />
      );
    case "copy":
      return (
        <AnimationPicker
          title="Start from one you have"
          note="A copy is made. The one you choose stays as it is."
          onPick={(id) => {
            const entry = entries?.find((e) => e.id === id);
            if (entry) void actions.copyToEdit(entry, folder);
          }}
          onClose={onClose}
        />
      );
    case "ask": {
      const name = folders.find((f) => f.id === folder)?.name;
      return <AskAssistantDialog {...(name ? { folder: name } : {})} onClose={onClose} />;
    }
    default:
      return (
        <Ways
          folder={folder}
          folders={folders}
          onFolder={setFolder}
          onPick={(way) => {
            if (way !== "file") return setStep(way);
            setImportFolder(folder);
            onClose();
            location.hash = IMPORT_ROUTE;
          }}
          onClose={onClose}
        />
      );
  }
}

function Ways({
  folder,
  folders,
  onFolder,
  onPick,
  onClose,
}: {
  folder: string;
  folders: readonly { readonly id: string; readonly name: string }[];
  onFolder: (folder: string) => void;
  onPick: (way: Way) => void;
  onClose: () => void;
}): ReactElement {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <Dialog
      ref={dialog}
      labelledBy={`${id}-title`}
      onClose={(value) => {
        const chosen = WAYS.find((w) => w.way === value);
        if (chosen) onPick(chosen.way);
        else onClose();
      }}
    >
      <div className="af-add">
        <div className="row">
          <h2 id={`${id}-title`} className="grow">
            Add an animation
          </h2>
          <button type="button" className="btn ghost icon sm" aria-label="Close" onClick={() => dialog.current?.close("")}>
            <Icon name="x" size="sm" />
          </button>
        </div>
        <ul className="af-ways">
          {WAYS.map(({ way, icon, title, about }) => (
            <li key={way}>
              <button type="button" onClick={() => dialog.current?.close(way)}>
                <Icon name={icon} size="lg" />
                <span className="grow">
                  <b>{title}</b>
                  <small>{about}</small>
                </span>
                <Icon name="right" size="sm" />
              </button>
            </li>
          ))}
        </ul>
        <div className="row">
          <label className="grow small muted" htmlFor={`${id}-folder`}>
            Goes in
          </label>
          <select id={`${id}-folder`} className="select" value={folder} onChange={(e) => onFolder(e.currentTarget.value)}>
            {folders.map((f) => (
              <option key={f.id} value={f.id} translate="no">
                {f.name}
              </option>
            ))}
          </select>
        </div>
      </div>
    </Dialog>
  );
}

/** The examples, each playing as it will while the pointer or the keyboard is on it. */
function Examples({ onPick, onClose }: { onPick: (example: Example) => void; onClose: () => void }): ReactElement {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [over, setOver] = useState<string | null>(null);
  return (
    <Dialog
      ref={dialog}
      size="wide"
      labelledBy={`${id}-title`}
      onClose={(value) => {
        const chosen = EXAMPLES.find((e) => e.key === value);
        if (chosen) onPick(chosen);
        else onClose();
      }}
    >
      <div className="af-add">
        <div className="row">
          <h2 id={`${id}-title`} className="grow">
            Start from an example
          </h2>
          <button type="button" className="btn ghost icon sm" aria-label="Close" onClick={() => dialog.current?.close("")}>
            <Icon name="x" size="sm" />
          </button>
        </div>
        <ul className="af-tiles">
          {EXAMPLES.map((example) => (
            <li key={example.key}>
              <button
                type="button"
                className="af-tile"
                onClick={() => dialog.current?.close(example.key)}
                onPointerEnter={() => setOver(example.key)}
                onPointerLeave={() => setOver(null)}
                onFocus={() => setOver(example.key)}
                onBlur={() => setOver(null)}
              >
                <ExampleThumb example={example} active={over === example.key} />
                <b>{example.title}</b>
                <small>{example.about}</small>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Dialog>
  );
}

const NO_PICTURE = "none.png";
/** Where the streamer's own picture will be. */
const SAMPLE_PICTURE =
  '<svg class="picture" viewBox="0 0 800 500" width="800" height="500"><rect width="800" height="500" rx="40" fill="#6fb7ff"/><circle cx="610" cy="130" r="60" fill="#ffe08a"/><path d="M0 430 230 190 400 370 540 250 800 460V460q0 40-40 40H40q-40 0-40-40z" fill="#2f6b4f"/></svg>';
function ExampleThumb({ example, active }: { example: Example; active: boolean }): ReactElement {
  const doc = useMemo(() => {
    const made = example.make("example", example.name, NO_PICTURE);
    return made.kind === "html" ? { ...made, html: made.html.replace(/<img [^>]*>/, SAMPLE_PICTURE) } : made;
  }, [example]);
  return <LibraryThumb doc={doc} active={active} length={seconds(doc.durationMs)} label="" />;
}
