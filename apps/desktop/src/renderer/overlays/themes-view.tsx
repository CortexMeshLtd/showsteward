/**
 * S-O01 Themes (Studio, Look): one theme for everything ShowSteward draws and plays on stream. The streamer's own (decision 37)
 * are first, newest first; the ones that come with ShowSteward can be looked through by the kind of game they are for. A card is
 * the theme itself on a whole stream; pressing it opens the theme (S-O06, S-O91), where all of it is changed. One theme is on
 * stream. Its other tabs are the animations (S-O85, animations/folders-view.tsx) and Your files (S-A03, assets/assets-view.tsx).
 *
 * New theme is the one way to get another (decision 99): a copy, a plain one, a file, or a theme page to change in a text editor
 * (S-O47). A file chosen there, or dropped on the window at any time, is checked (S-O45) before anything is added. Copy, export
 * and delete: theme-actions.tsx.
 *
 * The settings follow `settings.changed`, so a change made elsewhere (a restore, a profile import) shows here at once.
 */
import { useCallback, useId, useRef, useState, type ReactElement } from "react";
import { mayBeGame, mayBeTheme, THEME_FILE_EXTENSION, THEME_PAGE_EXTENSION, type LookSummary, type OwnTheme } from "@showsteward/protocol";
import { Banner, Button, buttonClass, Chip, Icon, MenuButton, PageHeader, useToaster, type MenuItem } from "@showsteward/ui";
import type { ConnectionState, PickedFile } from "../../bridge/api.js";
import type { ThemeExported, ThemePageToMake } from "../../bridge/themes-api.js";
import { ThemesTabs } from "../animations/themes-tabs.js";
import { useBridge, useTopic } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { themeLooksShown, type ThemeLooksShown } from "../widget-looks/look-rows.js";
import { themeRoute } from "./look-routes.js";
import { builtInLook, NewThemeDialog, ownLook, ThemeCardStage } from "./own-theme-dialogs.js";
import { useThemeData } from "./own-themes-data.js";
import { newestFirst, ownThemeLine } from "./own-themes-format.js";
import type { ThemeLook } from "./overlay-preview.js";
import { themeInfo } from "./overlays-format.js";
import { useThemeActions, useThemeFiles, useUseTheme } from "./theme-actions.js";
import { ThemeGames, themesShown, type GameShown } from "./theme-games.js";
import { ImportThemeDialog } from "./theme-import-dialog.js";
import { MakePageDialog, PageMadeDialog } from "./theme-page-dialogs.js";
import { htmlCount } from "./theme-places.js";
import type { FileToCheck } from "./use-file-check.js";
import { useWindowFileDrop } from "./window-file-drop.js";

const NO_LOOKS: readonly LookSummary[] = [];

type OpenDialog =
  | { kind: "new" }
  | { kind: "import"; chosen: FileToCheck }
  | { kind: "by-hand"; called: string | null }
  | { kind: "page-made"; name: string; made: ThemeExported };

export function ThemesView({ connection }: { connection: ConnectionState | null }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const data = useThemeData(connection);
  const { settings } = data;
  const own = data.own ?? [];
  const looks = useTopic("widgetLooks.state")?.looks ?? NO_LOOKS;
  const putOnStream = useUseTheme(data);
  const actions = useThemeActions(data);
  const [showFile, openPage] = useThemeFiles();
  const [games, setGames] = useState<GameShown>("all");
  const [dialog, setDrawn] = useState<OpenDialog | null>(null);
  /** The dialog open now, for what comes back after a wait. */
  const open = useRef<OpenDialog | null>(null);
  const setDialog = useCallback((next: OpenDialog | null): void => {
    open.current = next;
    setDrawn(next);
  }, []);
  /** Closes `kind`, unless another dialog has taken its place. */
  const closed = (kind: OpenDialog["kind"]) => (): void => {
    if (open.current?.kind === kind) setDialog(null);
  };
  const takeDrop = useRef<((files: readonly PickedFile[]) => void) | null>(null);
  const offline = connection !== "connected";
  const disabled = offline || settings === null;

  /** S-O45: checked in its dialog, which shows once there is something to show. */
  const importFile = (file: PickedFile): void => setDialog({ kind: "import", chosen: { file } });

  const pickFile = async (): Promise<void> => {
    try {
      const [file] = await bridge.files.pick("theme");
      if (file) importFile(file);
    } catch (err) {
      toaster.show({ kind: "problem", title: "The file window didn't open", text: failureText(err, "change") });
    }
  };

  const dropped = async (files: File[]): Promise<void> => {
    const given = await bridge.files.dropped(files).catch(() => [] as PickedFile[]);
    if (open.current?.kind === "by-hand") {
      takeDrop.current?.(given);
      return;
    }
    if (open.current && open.current.kind !== "import" && open.current.kind !== "new") return;
    const theme = given.find((f) => mayBeTheme(f.name));
    if (theme) importFile(theme);
    else
      toaster.show({
        kind: "info",
        title: "That isn't a theme",
        text: given.some((f) => mayBeGame(f.name))
          ? "It is a game. Import it from Game layouts instead."
          : `Themes end in ${THEME_PAGE_EXTENSION} or ${THEME_FILE_EXTENSION}. Open a theme to add pictures and fonts to it.`,
      });
  };
  // The dialog about a page just made, and those about one theme, take no files.
  const dropping = useWindowFileDrop(!disabled && !actions.asking && dialog?.kind !== "page-made", (files) => void dropped(files));

  /** S-O47 "Make the page", then S-O48. */
  const makePage = async (page: ThemePageToMake): Promise<{ title: string; text: string } | null> => {
    const title = "The page wasn't made";
    try {
      const made = await bridge.themes.makePage(page);
      if (!made.result.saved) return { title: made.result.title, text: made.result.reason };
      if (open.current?.kind === "by-hand") setDialog({ kind: "page-made", name: page.name, made });
      else toaster.show({ kind: "done", title: `${page.name} is ready to change`, text: `${made.fileName} is in ${made.folder}.` });
      return null;
    } catch (err) {
      return { title, text: failureText(err, "save") };
    }
  };

  const mine = newestFirst(own);
  const card = (id: string, name: string): Pick<CardProps, "id" | "name" | "live" | "disabled" | "onUse"> => ({
    id,
    name,
    live: settings?.theme === id,
    disabled,
    onUse: () => void putOnStream(id),
  });
  return (
    <div className={`ovs-page${dropping ? " ot-dropping" : ""}`}>
      <PageHeader
        title="Themes"
        headingId="overlay-themes-title"
        lead="How everything on your stream looks, moves and sounds, alerts included."
        actions={<Button label="New theme" icon="plus" variant="primary" disabled={disabled} onClick={() => setDialog({ kind: "new" })} />}
      />
      <ThemesTabs at="themes" />
      {data.problem && <Banner tone="bad" title="ShowSteward could not read your themes" text={data.problem} asWritten />}

      <section className="sec th-shelf" aria-labelledby="ot-yours-title">
        <div className="sec-head">
          <h2 id="ot-yours-title">Your themes</h2>
        </div>
        {mine.length > 0 ? (
          <div className="th-cards">
            {mine.map((theme) => (
              <ThemeCard
                key={theme.id}
                {...card(theme.id, theme.name)}
                line={ownThemeLine(theme)}
                html={htmlCount(theme)}
                look={ownLook(theme)}
                looks={themeLooksShown(theme, looks)}
                busy={actions.exporting === theme.id}
                items={() => ownItems(theme, actions)}
              />
            ))}
          </div>
        ) : (
          data.own !== null && (
            <div className="card empty ot-empty">
              <Icon name="palette" size="xl" />
              <b>No themes of your own yet</b>
              <p>
                Open one of the themes below and change it, or press <b>New theme</b>: copy one, start from nothing, or open a file somebody sent you.
              </p>
            </div>
          )
        )}
      </section>

      <section className="sec th-shelf" aria-labelledby="ot-built-in-title">
        <div className="sec-head">
          <h2 id="ot-built-in-title">Come with ShowSteward</h2>
        </div>
        <ThemeGames all value={games} onChange={setGames} />
        <div className="th-cards">
          {themesShown(games).map((id) => {
            const { name, line } = themeInfo(id);
            return (
              <ThemeCard
                key={id}
                {...card(id, name)}
                line={line}
                look={builtInLook(settings, id)}
                items={() => [{ label: "Make a copy…", icon: "copy", onSelect: () => actions.copyTheme({ id, name }) }]}
              />
            );
          })}
        </div>
      </section>

      {dialog?.kind === "new" && (
        <NewThemeDialog
          own={own}
          settings={settings}
          onClose={closed("new")}
          onFile={() => void pickFile()}
          onByHand={(called) => setDialog({ kind: "by-hand", called })}
          onCreated={(theme) => {
            data.setOwn([theme, ...own]);
            location.hash = themeRoute(theme.id);
          }}
        />
      )}
      {dialog?.kind === "import" && (
        <ImportThemeDialog
          chosen={dialog.chosen}
          own={own}
          inUse={settings?.theme ?? null}
          onChooseAgain={() => void pickFile()}
          onClose={closed("import")}
          onAdded={() => void data.reload()}
        />
      )}
      {dialog?.kind === "by-hand" && (
        <MakePageDialog
          settings={settings}
          called={dialog.called}
          takeDrop={takeDrop}
          onMake={makePage}
          onEditor={() => setDialog({ kind: "new" })}
          onClose={closed("by-hand")}
        />
      )}
      {dialog?.kind === "page-made" && (
        <PageMadeDialog
          name={dialog.name}
          made={dialog.made}
          onShow={() => void showFile(dialog.made.file)}
          onOpen={() => void openPage(dialog.made.file)}
          onClose={closed("page-made")}
        />
      )}
      {actions.dialog}
    </div>
  );
}

const ownItems = (theme: OwnTheme, { copyTheme, exportTheme, deleteTheme }: ReturnType<typeof useThemeActions>): MenuItem[] => [
  { label: "Make a copy…", icon: "copy", onSelect: () => copyTheme(theme) },
  { label: "Export…", icon: "upload", onSelect: () => exportTheme(theme) },
  { label: "Delete…", icon: "trash", danger: true, divider: true, onSelect: () => deleteTheme(theme) },
];

interface CardProps {
  id: string;
  name: string;
  line: string;
  /** "1 widget with its own HTML". */
  html?: string | null;
  look: ThemeLook;
  /** The HTML it has of its own. */
  looks?: ThemeLooksShown | undefined;
  /** On stream. */
  live: boolean;
  disabled: boolean;
  /** Its export is being got ready. */
  busy?: boolean;
  onUse: () => void;
  items: () => MenuItem[];
}

function ThemeCard({ id, name, line, html = null, look, looks, live, disabled, busy = false, onUse, items }: CardProps): ReactElement {
  const ids = useId();
  const open = useRef<HTMLAnchorElement>(null);
  return (
    <article className={live ? "th-card on" : "th-card"} aria-labelledby={`${ids}-name`} data-theme-card={id}>
      {/* The picture opens it too. The button under it is the one the keyboard and a screen reader have. */}
      <a className="th-card-stage" href={themeRoute(id)} tabIndex={-1} aria-hidden="true">
        <ThemeCardStage look={look} label={name} looks={looks} />
      </a>
      <div className="row">
        <h3 className="grow" id={`${ids}-name`} translate="no">
          {name}
        </h3>
        {live && (
          <Chip tone="accent" dot>
            On stream
          </Chip>
        )}
      </div>
      <p className="small muted">
        {line} {html && <Chip className="ot-html">{html}</Chip>}
      </p>
      <div className="row th-card-foot">
        <a
          ref={open}
          className={buttonClass({ size: "sm", ...(live ? { variant: "primary" as const } : {}) })}
          href={themeRoute(id)}
          aria-label={`Open ${name}`}
        >
          Open
        </a>
        {!live && (
          <Button
            label="Use on stream"
            aria-label={`Use ${name} on stream`}
            size="sm"
            disabled={disabled}
            onClick={() => {
              onUse();
              // The button goes with what it does.
              open.current?.focus();
            }}
          />
        )}
        <span className="spacer" />
        <MenuButton
          label={`More for ${name}`}
          align="right"
          trigger={<Button label={`More for ${name}`} asWritten icon="more" iconOnly size="sm" variant="ghost" disabled={disabled} busy={busy} />}
          items={items}
        />
      </div>
    </article>
  );
}
