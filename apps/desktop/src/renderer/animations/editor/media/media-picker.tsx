/**
 * The editor's asset picker (mock-ups S-A07 "Add a layer" Image, Video and Sound, and S-A05's "Add
 * image" tool): the media library's own picker (assets/asset-picker.tsx), opened over the editor.
 * Registered with the editor (editor-registry.ts), which makes those controls live.
 *
 * It opens in a little React root of its own on the page, so no editor file has to hold it; the
 * dialog is modal, keeps focus inside, and on closing gives focus back to what opened it, or, if
 * that has gone (a menu item), to the layer list.
 */
import { createRoot } from "react-dom/client";
import type { Asset, AssetKind } from "@showsteward/protocol";
import { BridgeContext } from "../../../bridge.js";
import { AssetPicker } from "../../../assets/asset-picker.js";
import { registerAssetPicker } from "../editor-registry.js";
import type { EditorApi } from "../use-editor.js";
import { pickerKindOf } from "./media-format.js";

/** Where focus goes when the control that opened the picker has gone. */
const fallbackFocus = (): HTMLElement | null =>
  document.querySelector<HTMLElement>(".anim-ed .ly-pick[tabindex='0']") ?? document.querySelector<HTMLElement>(".anim-ed .ed-stage[tabindex='0']");

/** Opens the picker for files of `kind`; resolves with the file chosen, or null. */
export function pickAsset(kind: AssetKind, editor: EditorApi): Promise<Asset | null> {
  const list = pickerKindOf(kind);
  if (!list) return Promise.resolve(null);
  return new Promise((resolve) => {
    const host = document.createElement("div");
    host.className = "md-picker-host";
    document.body.append(host);
    const root = createRoot(host);
    let chosen: Asset | null = null;
    root.render(
      <BridgeContext.Provider value={editor.bridge}>
        <AssetPicker
          kind={list}
          current={null}
          fallbackFocus={fallbackFocus}
          onPick={(asset) => {
            chosen = asset;
          }}
          onClose={() => {
            resolve(chosen);
            // After this render has finished: the dialog unmounts with its root.
            queueMicrotask(() => {
              root.unmount();
              host.remove();
            });
          }}
        />
      </BridgeContext.Provider>,
    );
  });
}

registerAssetPicker(pickAsset);
