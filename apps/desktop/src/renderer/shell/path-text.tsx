/**
 * A folder path as every screen shows it (UX-026, mock-up docs/v2/audit/mockups/music-folders.html
 * `.pth`): the folder's own name first, then the path it is in, dimmed and cut at the START with an
 * ellipsis, so the part beside the name stays. It never wraps. The whole path is in the tooltip and
 * is what a screen reader reads.
 *
 *   two lines (the default)   Stream music (my own tracks…)
 *                             …\Temp\showsteward-plan\files\Music
 *   inline                    Stream music (my own tracks…)  …\files\Music      (a chip)
 */
import type { ReactElement } from "react";
import { pathParts } from "./path-parts.js";

export function PathText({
  path,
  inline = false,
  as: Tag = "span",
  className,
  id,
}: {
  /** The whole path, as the computer names it. */
  path: string;
  /** Name and parent on one line, for a chip or a row with no room for two. */
  inline?: boolean;
  /** "h3" for a pane's heading. */
  as?: "span" | "div" | "h2" | "h3";
  className?: string;
  id?: string;
}): ReactElement {
  const { name, parent } = pathParts(path);
  return (
    <Tag id={id} className={["path-text", inline && "inline", className].filter(Boolean).join(" ")} title={path}>
      <span className="sr-only">{path}</span>
      <span className="path-text-name" aria-hidden="true">
        {name}
      </span>
      {parent && (
        <span className="path-text-parent" aria-hidden="true">
          <bdi dir="ltr">{parent}</bdi>
        </span>
      )}
    </Tag>
  );
}
