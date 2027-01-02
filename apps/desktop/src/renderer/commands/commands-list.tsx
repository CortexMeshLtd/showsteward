/**
 * The Commands list, mock-up S-12 (docs/v2/mockups/studio.html, section "S-12 commands"): heading,
 * New command and a menu with the rest (New group, Add from a pack, Share as a pack; decision 99), then "Yours":
 * search, filter tabs and sort, the table (On, Command, What it does, Costs, Who can
 * use it, Cooldown, Uses, Test and Edit) and the line under it, then "Built in" with !title, !game, !clip and
 * !marker (builtin-list.tsx, decision record 38), beside yours from 2,400 px of page (decision 98).
 *
 * UX-015 (docs/v2/audit/mockups/commands-list.html): a fixed table that fits its panel, one line a
 * cell, Test and Edit always whole. Under 1,100 px of its own room, who and the cooldown fold under "What it
 * does" and Uses leaves the row (the sort still uses it); under 700, Costs folds under too and Test
 * is its play icon (app.css, the cmd-list container). "Add from a pack" is pack-dialog.tsx; "Share as a pack" and
 * "Import a pack file" are pack-file.tsx.
 *
 * UX-056: every row one height. A command of several steps (built up in the rule editor) says how many
 * and what kinds, in the rule editor's words ("14 steps: …", commands-format whatItDoes); its price,
 * read from its rule, is in Costs. "Cost points" and "Off" filter with counts, and "Most used" says
 * when nothing has been used yet, so the list is A to Z. In a narrow page the filter tabs become a
 * drop-down and the line under "What it does" also says what else starts the command.
 *
 * Command groups (mock-up #S-12-groups): with a group, the table has a heading row for each, A to Z, then
 * "Not in a group": its switch, name, how many commands, what they use unless they set their own, and Group
 * settings (group-dialog.tsx). A group switched off dims its rows; each command keeps its own switch.
 */
import { useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import { COMMANDS_LIMITS, type AlertsCatalogue, type ChatCommandMessage, type CommandGroupMessage, type CommandsList } from "@showsteward/protocol";
import { Badge, Banner, Button, EmptyState, Icon, PageHeader, Segmented, Switch, useConfirm, useToaster } from "@showsteward/ui";
import { AlertArt } from "../alerts/alert-art.js";
import { missingAnimation } from "../alerts/alerts-format.js";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import {
  alsoStarts,
  commandPrice,
  cooldownCell,
  countText,
  filterLabel,
  foldedLine,
  failureText,
  FILTERS,
  sharedCooldownWords,
  showingText,
  sortNote,
  SORTS,
  TEST_STILL_RUNNING,
  testToast,
  visibleCommands,
  whatItDoes,
  whoCanUse,
  type CommandFilter,
  type CommandSort,
} from "./commands-format.js";
import { BuiltinSection } from "./builtin-list.js";
import { commandsCount, deleteGroupQuestion, groupDefaults, groupOf, groupSections, heldByGroup, type GroupSection } from "./command-groups-format.js";
import { GroupDialog } from "./group-dialog.js";
import { ExtraIcon, laterOption, MenuButton } from "./commands-ui.js";
import type { LoadState } from "./commands-view.js";
import { PackDialog } from "./pack-dialog.js";
import { SharedCooldownDialog } from "./shared-cooldown.js";
import { ExportPackDialog, usePackFileImport } from "./pack-file.js";
import { SoundsMovedNote } from "../sounds/sounds-links.js";
import { currencyWords, priceWords } from "../points/points-format.js";
import type { RuleLabels } from "../rules/rule-words.js";

type AnimationOption = AlertsCatalogue["groups"][number]["animations"][number];

/** An animation in the catalogue, by id. */
export function findAnimation(catalogue: AlertsCatalogue | null, id: string | null | undefined): AnimationOption | undefined {
  if (!catalogue || !id) return undefined;
  for (const group of catalogue.groups) {
    const found = group.animations.find((a) => a.id === id);
    if (found) return found;
  }
  return undefined;
}

/**
 * Runs a command as a test (`rules.test`; a command is a rule with the same id) and says how it
 * went. Nothing reaches Twitch: the animation plays on the overlay, the reply shows in Chat.
 */
export function useCommandTest(): (command: Pick<ChatCommandMessage, "id" | "name" | "animation">, from: "list" | "editor") => Promise<void> {
  const bridge = useBridge();
  const toaster = useToaster();
  return async (command, from) => {
    const name = `!${command.name}`;
    try {
      const result = await bridge.request("rules.test", { id: command.id });
      toaster.show(testToast(name, Boolean(command.animation), result, from));
    } catch (err) {
      const code = typeof err === "object" && err !== null && "code" in err ? String(err.code) : "";
      if (code === "timeout") toaster.show({ kind: "info", title: `${name} is still running`, text: TEST_STILL_RUNNING });
      else toaster.show({ kind: "problem", title: `Could not test ${name}`, text: failureText(err, "change") });
    }
  };
}

/** What the list keeps while another screen shows. */
export interface ListMemory {
  filter: CommandFilter;
  sort: CommandSort;
  search: string;
}

function CommandRow({
  command,
  catalogue,
  reload,
  currencyName,
  labels,
  groups,
}: {
  command: ChatCommandMessage;
  /** Command groups: a command in one switched off is dimmed, and "(group)" marks what it takes from its group. */
  groups: readonly CommandGroupMessage[];
  catalogue: AlertsCatalogue | null;
  reload: () => Promise<void>;
  /** A currency's name by its id (decision record 60), for the Costs cell. */
  currencyName: (id: string) => string;
  /** The rule editor's names, for a command of several steps (UX-056, UX-060). */
  labels: RuleLabels;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const runTest = useCommandTest();
  const [testing, setTesting] = useState(false);
  const name = `!${command.name}`;
  const held = heldByGroup(command, groups);
  const off = !command.enabled || held;
  const inGroup = groupOf(command, groups) !== null;
  const fromGroup = (uses: boolean | undefined): ReactNode => (inGroup && uses !== false ? <span className="dim cmd-from-group"> (group)</span> : null);
  // Decision record 63: the roles picked beside the button, by name; a deleted one is left out.
  const roleNames = (command.roles ?? []).flatMap((id) => labels.roleName?.(id) ?? []);
  const who = whoCanUse(command.permission, roleNames);
  const option = findAnimation(catalogue, command.animation);
  const missing = catalogue && command.animation && !option ? missingAnimation(command.animation) : null;
  const sound = command.sound;
  const soundName =
    sound?.source === "library"
      ? catalogue?.sounds.find((x) => x.id === sound.id)?.name
      : sound?.source === "file"
        ? catalogue?.soundFiles.find((x) => x.asset === sound.asset)?.name
        : undefined;
  const does = whatItDoes(
    command,
    command.animation
      ? { name: option?.name ?? missing?.name ?? command.animation, hasSound: Boolean(option?.sound), deleted: missing?.deleted === true }
      : undefined,
    soundName,
    labels,
  );
  // Shows the change at once; the reload that follows brings the Core's answer.
  const [on, setOn] = useState(command.enabled);
  useEffect(() => setOn(command.enabled), [command.enabled]);

  async function setEnabled(enabled: boolean): Promise<void> {
    // Not disabled while saving: that would drop keyboard focus.
    setOn(enabled);
    try {
      await bridge.request("commands.setEnabled", { id: command.id, enabled });
    } catch (err) {
      setOn(!enabled);
      toaster.show({
        kind: "problem",
        title: enabled ? `Could not switch !${command.name} on` : `Could not switch !${command.name} off`,
        text: failureText(err, "change"),
      });
    }
    await reload();
  }

  const dim = (...names: string[]): string => [...names, off && "dim"].filter(Boolean).join(" ");
  const cooldown = cooldownCell(command);
  const aliases = command.aliases.map((a) => `!${a}`).join(" ");
  // The price is read from the command's rule (decision record 60), for every command.
  const cost = commandPrice(command);
  const price = cost?.on ? priceWords(cost.amount, currencyName(cost.currency)) : null;
  const also = alsoStarts(command.extraTriggers, labels);
  // One line a cell (UX-015, UX-056): what is cut with "…" is whole in the cell's title.
  return (
    <tr className={off ? "off" : undefined}>
      <td>
        <Switch label={`${name} on`} data-focus-key={`switch:${command.id}`} on={on} onChange={(next) => void setEnabled(next)} />
      </td>
      <td>
        <div className="cmd-nm" title={aliases ? `${name} ${aliases}` : name}>
          <a className={dim("mono", "cmd-name")} href={`#commands/${command.id}`} data-focus-key={`name:${command.id}`}>
            <b>{name}</b>
          </a>
          {command.builtIn && <span className="chip cmd-builtin">Built in</span>}
          {held && <span className="sr-only">, its group is off</span>}
          {command.aliases.length > 0 && (
            <span className="cmd-als">
              {command.aliases.map((a) => (
                <span key={a} className="dim small mono cmd-alias">
                  {` !${a}`}
                </span>
              ))}
            </span>
          )}
        </div>
      </td>
      <td className={dim("small", "cmd-does")}>
        <div className="cmd-does-line" title={does.text}>
          {does.kind === "animation" ? (
            <AlertArt
              animation={option}
              alert={option?.forAlert ?? "cheer"}
              icon={option?.forAlert === null ? "sparkle" : (catalogue?.types.find((t) => t.key === option?.forAlert)?.icon ?? "sparkle")}
              width={40}
              iconSize="sm"
            />
          ) : does.kind === "steps" ? (
            <Icon name="list" size="sm" />
          ) : (
            <ExtraIcon name={does.kind === "sound" ? "volume" : "chat"} size="sm" />
          )}
          <span className="cmd-cut">
            {does.lead ? (
              <>
                <b className="cmd-steps">{does.lead}</b>
                {does.text.slice(does.lead.length)}
              </>
            ) : (
              does.text
            )}
          </span>
        </div>
        <span className="cmd-sub">
          <span className="cmd-sub-who">{[foldedLine(who.text, cooldown), also].filter(Boolean).join(" · ")}</span>
          {price && <span className="cmd-sub-cost">{` · ${price}`}</span>}
        </span>
      </td>
      <td className={dim("small", "cmd-cost")}>{price ? <span className="cmd-cost-text">{price}</span> : <span className="dim">None</span>}</td>
      <td className={dim("small", "cmd-who")}>
        {who.badge ? <Badge kind="mod">{who.text}</Badge> : who.text}
        {fromGroup(command.groupWho)}
      </td>
      <td className={dim("small", "num", "cmd-cooldown")}>
        {cooldown}
        {fromGroup(command.groupWait)}
      </td>
      <td className={dim("num", "cmd-uses")}>{countText(command.uses ?? 0)}</td>
      <td>
        <div className="row end cmd-row-actions">
          <Button
            label="Test"
            icon="play"
            variant="ghost"
            size="sm"
            className="cmd-test"
            aria-label={`Test ${name}`}
            title={`Test ${name}`}
            data-focus-key={`test:${command.id}`}
            busy={testing}
            onClick={() => {
              if (testing) return;
              setTesting(true);
              void runTest(command, "list").finally(() => setTesting(false));
            }}
          />
          <a className="btn sm" href={`#commands/${command.id}`} aria-label={`Edit ${name}`} data-focus-key={`edit:${command.id}`}>
            Edit
          </a>
        </div>
      </td>
    </tr>
  );
}

/** A group's heading row (mock-up #S-12-groups): its switch, name, count, what its commands use, Group settings. */
function GroupRow({
  group,
  count,
  labels,
  reload,
  onSettings,
}: {
  group: CommandGroupMessage;
  count: number;
  labels: RuleLabels;
  reload: () => Promise<void>;
  onSettings: (group: CommandGroupMessage) => void;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const [on, setOn] = useState(group.enabled);
  useEffect(() => setOn(group.enabled), [group.enabled]);
  const roleNames = (group.roles ?? []).flatMap((id) => labels.roleName?.(id) ?? []);
  const defaults = groupDefaults(group, roleNames);

  async function setEnabled(enabled: boolean): Promise<void> {
    setOn(enabled);
    try {
      await bridge.request("commands.setGroupEnabled", { id: group.id, enabled });
    } catch (err) {
      setOn(!enabled);
      toaster.show({
        kind: "problem",
        title: enabled ? `Could not switch ${group.name} on` : `Could not switch ${group.name} off`,
        text: failureText(err, "change"),
      });
    }
    await reload();
  }

  return (
    <tr className={on ? "cmd-group-row" : "cmd-group-row is-off"}>
      <td>
        <Switch label={`${group.name} group on`} data-focus-key={`group-switch:${group.id}`} on={on} onChange={(next) => void setEnabled(next)} />
      </td>
      <td colSpan={2}>
        <div className="cmd-group-head">
          <Icon name="folder" size="sm" />
          <b className="cmd-group-title" title={group.name}>
            {group.name}
          </b>
          <span className="small muted">{commandsCount(count)}</span>
          {!on && <span className="chip warn cmd-group-off">Off: none of its commands run</span>}
        </div>
        <span className="cmd-sub">{defaults.line}</span>
      </td>
      <td className="cmd-cost" />
      <td className="small cmd-who">{defaults.who.badge ? <Badge kind="mod">{defaults.who.text}</Badge> : defaults.who.text}</td>
      <td className="small num cmd-cooldown">{defaults.cooldown}</td>
      <td className="cmd-uses" />
      <td>
        <div className="row end cmd-row-actions">
          <Button
            label="Group settings"
            variant="ghost"
            size="sm"
            aria-label={`Group settings for ${group.name}`}
            data-focus-key={`group-settings:${group.id}`}
            onClick={() => onSettings(group)}
          />
        </div>
      </td>
    </tr>
  );
}

function CommandsTable({
  sections,
  groups,
  catalogue,
  reload,
  labels,
  onGroupSettings,
}: {
  sections: GroupSection[];
  groups: readonly CommandGroupMessage[];
  catalogue: AlertsCatalogue | null;
  reload: () => Promise<void>;
  labels: RuleLabels;
  onGroupSettings: (group: CommandGroupMessage) => void;
}): ReactElement {
  const points = useTopic("points.state");
  const currencyName = (id: string): string => points?.currencies.find((c) => c.id === id)?.name ?? currencyWords(id);
  const th = (text: string, className?: string): ReactElement => (
    <th className={className} scope="col">
      {text}
    </th>
  );
  return (
    <table className="table cmd-table cmd-list">
      <caption className="sr-only">Your commands</caption>
      <thead>
        <tr>
          {th("On", "cmd-col-on")}
          {th("Command", "cmd-col-name")}
          {th("What it does")}
          {th("Costs", "cmd-col-cost")}
          {th("Who can use it", "cmd-col-who")}
          {th("Cooldown", "cmd-col-cooldown")}
          {th("Uses", "cmd-col-uses")}
          <th scope="col" className="cmd-col-acts">
            <span className="sr-only">Test and edit</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {sections.map((section) => [
          section.group ? (
            <GroupRow
              key={`group:${section.group.id}`}
              group={section.group}
              count={section.total}
              labels={labels}
              reload={reload}
              onSettings={onGroupSettings}
            />
          ) : groups.length > 0 ? (
            <tr key="group:none" className="cmd-group-row cmd-group-none">
              <td />
              <td colSpan={2}>
                <div className="cmd-group-head">
                  <b>Not in a group</b>
                  <span className="small muted">{commandsCount(section.total)}</span>
                </div>
              </td>
              {/* A cell for each of the rest, not one across them all: some go where there is less room (lesson 201). */}
              <td className="cmd-cost" />
              <td className="cmd-who" />
              <td className="cmd-cooldown" />
              <td className="cmd-uses" />
              <td />
            </tr>
          ) : null,
          ...section.commands.map((command) => (
            <CommandRow key={command.id} command={command} groups={groups} catalogue={catalogue} reload={reload} currencyName={currencyName} labels={labels} />
          )),
        ])}
      </tbody>
    </table>
  );
}

export function CommandsListView({
  state,
  reload,
  memory,
  connection,
  labels,
}: {
  state: LoadState;
  reload: () => Promise<void>;
  memory: ListMemory;
  connection: ConnectionState | null;
  /** The rule editor's names (rule-names.ts), for what a command of several steps does. */
  labels: RuleLabels;
}): ReactElement {
  const [packsOpen, setPacksOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [cooldownOpen, setCooldownOpen] = useState(false);
  const packFile = usePackFileImport(() => void reload());
  /** Group settings open on this group; "new" for New group. */
  const [groupOpen, setGroupOpen] = useState<CommandGroupMessage | "new" | null>(null);
  const [confirm, confirmDialog] = useConfirm();
  const bridge = useBridge();
  const toaster = useToaster();
  const [filter, setFilterState] = useState(memory.filter);
  const [sort, setSortState] = useState(memory.sort);
  const [search, setSearchState] = useState(memory.search);
  const searchBox = useRef<HTMLInputElement>(null);
  const setFilter = (value: CommandFilter): void => {
    memory.filter = value;
    setFilterState(value);
  };
  const setSort = (value: CommandSort): void => {
    memory.sort = value;
    setSortState(value);
  };
  const setSearch = (value: string): void => {
    memory.search = value;
    setSearchState(value);
  };

  // The search box, the sort button and New command change only when the lists have loaded.
  const lastReady = useRef<CommandsList | null>(null);
  if (state.kind === "ready") lastReady.current = state.data;
  const ready = lastReady.current;
  const sortLabel = ready ? (SORTS.find((s) => s.value === sort)?.label ?? "") : "";
  const sortFallback = ready ? sortNote(ready.commands, sort) : "";
  const atLimit = ready !== null && ready.commands.length >= ready.limits.maxCommands;
  const groups = ready?.groups ?? [];
  const groupsFull = groups.length >= COMMANDS_LIMITS.maxGroups;
  /** Delete the group was pressed in Group settings: asked once that dialog has closed. */
  const deleteAfter = useRef<CommandGroupMessage | null>(null);

  async function deleteGroup(group: CommandGroupMessage): Promise<void> {
    const count = (ready?.commands ?? []).filter((c) => c.group === group.id).length;
    const words = deleteGroupQuestion(group, count);
    const ok = await confirm({ ...words, confirmLabel: "Delete the group", cancelLabel: "Keep it", tone: "danger", icon: "trash" });
    if (!ok) return;
    try {
      await bridge.request("commands.removeGroup", { id: group.id });
      toaster.show({ kind: "done", title: `${group.name} deleted` });
    } catch (err) {
      toaster.show({ kind: "problem", title: `Could not delete ${group.name}`, text: failureText(err, "delete") });
    }
    await reload();
  }

  let problem: ReactNode = null;
  let panel: ReactNode;
  let foot = "";
  if (state.kind === "loading") {
    panel = (
      <div className="empty">
        <span className="spinner" aria-hidden="true" />
        <p>Loading your commands…</p>
      </div>
    );
  } else if (state.kind === "error") {
    problem = (
      <Banner
        tone="warn"
        title="Your commands could not be loaded"
        text="ShowSteward's background service did not answer. They load again as soon as it does."
        actions={<Button label="Try again" size="sm" onClick={() => void reload()} />}
      />
    );
    panel = (
      <div className="empty">
        <Icon name="command" size="xl" />
        <b>Nothing to show yet</b>
        <p>Your commands appear here once they have loaded.</p>
      </div>
    );
  } else if (state.data.commands.length === 0) {
    panel = (
      <EmptyState
        icon="command"
        title="No commands yet"
        text="A command is a word viewers type in chat, such as !discord, and ShowSteward replies."
        action={
          <span className="row wrap cmd-empty-acts">
            <a className="btn sm primary" href="#commands/new">
              <Icon name="plus" size="sm" />
              <span>New command</span>
            </a>
            {/* In view while there is nothing yet: with commands it is in the menu at the top. */}
            <Button label="Add from a pack" icon="package" size="sm" onClick={() => setPacksOpen(true)} />
          </span>
        }
      />
    );
  } else {
    const all = state.data.commands;
    const shown = visibleCommands(all, { filter, search, sort });
    panel =
      shown.length === 0 ? (
        <EmptyState
          icon="search"
          title="No commands match"
          text={search ? `Nothing matches "${search.trim()}".` : "None of your commands are in this group."}
          asWritten
          action={
            <Button
              label={search ? "Clear the search" : "Show all"}
              size="sm"
              onClick={() => {
                setSearch("");
                setFilter("all");
                searchBox.current?.focus();
              }}
            />
          }
        />
      ) : (
        <CommandsTable
          sections={groupSections(shown, all, state.data.groups ?? [], filter !== "all" || search.trim() !== "")}
          groups={state.data.groups ?? []}
          catalogue={state.catalogue}
          reload={reload}
          labels={labels}
          onGroupSettings={setGroupOpen}
        />
      );
    foot = showingText(shown.length, all.length);
  }

  return (
    <section className="cmd-page cmd-list-page" aria-labelledby="commands-title">
      <PageHeader
        title="Commands"
        headingId="commands-title"
        lead="Things viewers type in chat. A command can reply in chat, play an animation, play a sound, or all three."
        actions={
          <>
            <a className="btn primary" href={atLimit ? undefined : "#commands/new"} aria-disabled={atLimit ? "true" : undefined}>
              <Icon name="plus" size="sm" />
              <span>New command</span>
            </a>
            <MenuButton
              label="More"
              trigger={
                <button type="button" className="btn icon" aria-label="More" title="More">
                  <Icon name="more" size="sm" />
                </button>
              }
              items={() => [
                {
                  label: "New group",
                  icon: "folder",
                  later: !ready ? "still loading" : groupsFull ? `at most ${COMMANDS_LIMITS.maxGroups} groups` : undefined,
                  onSelect: () => setGroupOpen("new"),
                },
                { label: "Add from a pack", icon: "package", onSelect: () => setPacksOpen(true) },
                {
                  label: "Share as a pack",
                  icon: "upload",
                  later: !ready ? "still loading" : ready.commands.length === 0 ? "no commands yet" : undefined,
                  onSelect: () => setExportOpen(true),
                },
              ]}
            />
          </>
        }
      />
      <div role="status">{problem}</div>
      <div className="cmd-pair">
        <section aria-labelledby="yours-title">
          <div className="row cmd-toolbar">
            <h2 id="yours-title" className="sec-title">
              Yours
            </h2>
            <div className="search grow">
              <Icon name="search" size="sm" />
              <input
                ref={searchBox}
                className="input"
                type="search"
                placeholder={
                  ready
                    ? `Search ${ready.commands.length} ${ready.commands.length === 1 ? "command" : "commands"}, their other names and replies`
                    : "Search commands"
                }
                aria-label="Search commands"
                autoComplete="off"
                spellCheck="false"
                value={search}
                onChange={(event) => setSearch(event.currentTarget.value)}
              />
            </div>
            {/* The tabs; in a narrow page the same choice as a drop-down (app.css, the cmd-list container). */}
            <Segmented
              label="Show"
              className="cmd-filter-tabs"
              value={FILTERS.findIndex((f) => f.value === filter)}
              onChange={(index) => setFilter(FILTERS[index]?.value ?? "all")}
              options={FILTERS.map((f) => ({
                label: filterLabel(f, ready?.commands ?? null),
                ...(f.available ? {} : laterOption("Playing a sound from a command")),
              }))}
            />
            <select
              className="select cmd-filter-pick"
              aria-label="Which commands"
              value={filter}
              onChange={(event) => setFilter(event.currentTarget.value as CommandFilter)}
            >
              {FILTERS.filter((f) => f.available).map((f) => (
                <option key={f.value} value={f.value}>
                  {filterLabel(f, ready?.commands ?? null)}
                </option>
              ))}
            </select>
            <MenuButton
              label="Sort commands"
              align="right"
              trigger={
                <button className="btn ghost sm" type="button" aria-label={ready ? `Sort: ${sortLabel}${sortFallback ? ` ${sortFallback}` : ""}` : undefined}>
                  <ExtraIcon name="sort" size="sm" />
                  <span>{sortLabel}</span>
                  {sortFallback && <span className="dim cmd-sort-note">{sortFallback}</span>}
                </button>
              }
              items={() =>
                SORTS.map((s) => ({
                  label: s.label,
                  checked: s.value === sort,
                  later: s.available ? undefined : "later version",
                  onSelect: () => setSort(s.value),
                }))
              }
            />
          </div>
          {/* Decision record 66: the commands that only played a sound are sounds now (S-12). */}
          <SoundsMovedNote place="commands" />
          <div className="panel cmd-table-panel">{panel}</div>
          <div className="row wrap cmd-foot">
            <p className="small dim grow">{foot || null}</p>
            {ready?.settings && (
              <Button
                size="sm"
                variant="ghost"
                icon="clock"
                label={`Cooldown for every command: ${sharedCooldownWords(ready.settings)}`}
                onClick={() => setCooldownOpen(true)}
              />
            )}
          </div>
        </section>
        <BuiltinSection />
      </div>
      {packsOpen && <PackDialog connection={connection} onImportFile={() => void packFile.choose()} onClose={() => setPacksOpen(false)} />}
      {packFile.dialog}
      {cooldownOpen && ready?.settings && (
        <SharedCooldownDialog settings={ready.settings} onSaved={() => void reload()} onClose={() => setCooldownOpen(false)} />
      )}
      {exportOpen && ready && <ExportPackDialog commands={ready.commands} onClose={() => setExportOpen(false)} />}
      {groupOpen && ready && (
        <GroupDialog
          group={groupOpen === "new" ? null : groupOpen}
          groups={groups}
          commands={ready.commands}
          onSaved={(saved) => {
            toaster.show({ kind: "done", title: `${saved.name} saved` });
            void reload();
          }}
          onDelete={(group) => {
            deleteAfter.current = group;
          }}
          onClose={() => {
            setGroupOpen(null);
            const group = deleteAfter.current;
            deleteAfter.current = null;
            if (group) void deleteGroup(group);
          }}
        />
      )}
      {confirmDialog}
    </section>
  );
}
