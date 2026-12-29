/**
 * The icons in the main window's bar that the streamer chose (D-62, decision 95), and the plus under them that chooses
 * them. Each opens a small panel beside the bar (packages/ui rail-panel.tsx), also when the same panel is on the
 * dashboard: they are the same parts reading the same things, so both stay up to date. The choice is the `main-icons`
 * settings area: the same for every profile, in backups and in set-up files.
 */
import type { ButtonHTMLAttributes, ComponentType, ReactElement, Ref } from "react";
import { MAIN_ICONS, MAIN_ICONS_WHILE_LIVE, parseMainIcons, toggleMainIcon, type DashboardLayouts, type MainIconId } from "@showsteward/protocol";
import { Icon, MenuButton, Tooltip, useToaster, type IconName, type MenuItem } from "@showsteward/ui";
import { useSettingsArea } from "../../shell/settings-area.js";
import { panelOf, shownLayout } from "../layout-model.js";
import { PANELS } from "../panels.js";
import { ChattersTool } from "./chatters-tool.js";
import { CountersTool } from "./counters-tool.js";
import { GiveawayTool } from "./giveaway-tool.js";
import { CHOOSE_HEADING, CHOOSE_LABEL, choiceHint } from "./icons-format.js";
import { InfoTool } from "./info-tool.js";
import { MixerTool } from "./mixer-tool.js";
import { MusicTool } from "./music-tool.js";
import { OrderTool } from "./order-tool.js";
import { RewardsTool } from "./rewards-tool.js";
import type { ToolProps } from "./tool.js";

const TOOLS: Readonly<Record<MainIconId, { icon: IconName; Tool: ComponentType<ToolProps> }>> = {
  music: { icon: "music", Tool: MusicTool },
  mixer: { icon: "sliders", Tool: MixerTool },
  counters: { icon: "hash", Tool: CountersTool },
  chatters: { icon: "users", Tool: ChattersTool },
  rewards: { icon: "award", Tool: RewardsTool },
  "stream-info": { icon: "tv", Tool: InfoTool },
  "running-order": { icon: "flag", Tool: OrderTool },
  giveaway: { icon: "gift", Tool: GiveawayTool },
};

export function MainIcons({
  data,
  music,
  awake,
  layouts,
}: Omit<ToolProps, "onBoard"> & {
  /** The dashboard's, or null while it isn't on show. */
  layouts: DashboardLayouts | null;
}): ReactElement | null {
  const toaster = useToaster();
  const [chosen, change] = useSettingsArea("main-icons", parseMainIcons, data.connection);
  // Nothing is guessed: icons that then went away would be pressed by mistake.
  if (!chosen) return null;
  const board = layouts && shownLayout(layouts);
  const onBoard = (id: MainIconId): boolean => {
    const at = board && panelOf(board, id);
    return at ? !at.collapsed : false;
  };
  const items = (): MenuItem[] =>
    MAIN_ICONS.map((id) => ({
      id,
      label: PANELS[id].title,
      icon: TOOLS[id].icon,
      toggle: true,
      checked: chosen.icons.includes(id),
      stayOpen: true,
      hint: choiceHint(id, MAIN_ICONS_WHILE_LIVE),
      onSelect: () =>
        void change((now) => toggleMainIcon(now, id)).then((problem) => {
          if (problem !== null) toaster.show({ kind: "problem", title: "The icons did not change", text: problem });
        }),
    }));
  return (
    <>
      <hr />
      {chosen.icons.map((id) => {
        const { Tool } = TOOLS[id];
        return <Tool key={id} data={data} music={music} awake={awake} onBoard={onBoard(id)} />;
      })}
      <MenuButton align="beside" className="rail-choose" label={CHOOSE_HEADING} heading={CHOOSE_HEADING} trigger={<Plus />} items={items} />
    </>
  );
}

/** The bar's own look and tooltip. The arrow keys go along the bar, so they don't open the menu as they do for other buttons. */
function Plus({ onKeyDown: _own, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { ref?: Ref<HTMLButtonElement> }): ReactElement {
  return (
    <Tooltip text={CHOOSE_LABEL} placement="right">
      <button {...rest} type="button" className="rail-item" aria-label={CHOOSE_LABEL}>
        <Icon name="plus" />
      </button>
    </Tooltip>
  );
}
