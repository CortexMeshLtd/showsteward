/**
 * A step that came from a file or an AI assistant and needs a look (protocol needs-look.ts; the fifth
 * review, WEB5-1 and HA5-2): the banner above the step's fields, with "Use this step", which takes the
 * mark off. Drawn for any action held that way (a web request; a Home Assistant scene, script or
 * action), in the rule editor, a command's steps and a running order's part.
 */
import type { ReactElement } from "react";
import { NEEDS_LOOK_TEXT, NEEDS_LOOK_TITLE, NEEDS_LOOK_USE } from "@showsteward/protocol";
import { Banner, Button } from "@showsteward/ui";

export function NeedsLookNotice({ onUse }: { onUse: () => void }): ReactElement {
  return (
    <div className="re-needs-look-notice" role="note">
      <Banner tone="warn" title={NEEDS_LOOK_TITLE} text={NEEDS_LOOK_TEXT} actions={<Button label={NEEDS_LOOK_USE} size="sm" onClick={onUse} />} />
    </div>
  );
}
