/**
 * The Stream info icon and its panel (D-68): the dashboard's Stream info panel exactly, its title in the icon's name too.
 * Edit opens the same full form over it (D-23); what is saved there shows at once in both.
 */
import { useState, type ReactElement } from "react";
import { Button, RailItem, RailPanel, useRailPanel } from "@showsteward/ui";
import { StreamInfoDialog } from "../../status/stream-info-dialog.js";
import { StreamInfoBody, useStreamInfo } from "../stream-info-panel.js";
import { infoLabel } from "./icons-format.js";
import type { ToolProps } from "./tool.js";

export function InfoTool({ data: { connection, auth } }: ToolProps): ReactElement {
  const panel = useRailPanel("stream-info");
  const info = useStreamInfo(connection, auth);
  const [editing, setEditing] = useState(false);
  return (
    <>
      <RailItem label={infoLabel(info.info?.title ?? null)} asWritten icon="tv" panel={panel} />
      <RailPanel
        panel={panel}
        title="Stream info"
        icon="tv"
        width={340}
        actions={
          info.canEdit && <Button label="Edit" icon="edit" title="Edit title, category and tags" variant="ghost" size="sm" onClick={() => setEditing(true)} />
        }
      >
        <StreamInfoBody data={info} />
      </RailPanel>
      {editing && <StreamInfoDialog auth={auth} onClose={() => setEditing(false)} />}
    </>
  );
}
