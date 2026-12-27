/**
 * What uses an asset, from the overlay's layouts: any widget whose settings name one as
 * `asset: "<id>"`, at any depth (the Image widget's picture today). Hidden widgets count: showing
 * one again must find its picture.
 */
import type { PlayerWidget } from "@showsteward/protocol";
import { assetsIn } from "./rule-usage.js";
import type { AssetUseOf, AssetUsageSource } from "./store.js";

const KIND_NAMES: Readonly<Record<string, string>> = { image: "Image" };

/** "Image: Channel logo", as the overlay's widget pages name it. */
function widgetName(widget: PlayerWidget): string {
  const kind = KIND_NAMES[widget.type] ?? "Overlay widget";
  const label = typeof widget.props.label === "string" ? widget.props.label.trim().replace(/\s+/g, " ") : "";
  return label ? `${kind}: ${[...label].slice(0, 40).join("")}` : kind;
}

interface LayoutWidgets {
  readonly name: string;
  readonly widgets: readonly PlayerWidget[];
}

/** A usage source over every layout now; with more than one, the name says which ("Image: Channel logo, in Breaks"). */
export function overlayAssetUsage(layouts: () => readonly LayoutWidgets[]): AssetUsageSource {
  return () => {
    const all = layouts();
    return all.flatMap((layout) => {
      const names = layout.widgets.map(widgetName);
      return layout.widgets.flatMap((widget, i): AssetUseOf[] => {
        const name = names[i] ?? "Overlay widget";
        const own = names.filter((n) => n === name).length > 1 ? `${name} (${widget.id})` : name;
        const shown = all.length > 1 ? `${own}, in ${layout.name}` : own;
        return [...assetsIn(widget.props)].map((asset) => ({ asset, where: "overlay", id: widget.id, name: shown }));
      });
    });
  };
}
