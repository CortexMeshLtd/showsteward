/**
 * Inside a theme (decision 92): its Look, its Alerts (S-O84), its Animations and its Pictures and fonts, the same four tabs for
 * a built-in theme and for one of the streamer's own.
 *
 * - One of their own (S-O06, S-O75, S-O79): a change to its look is saved as it is made, and Undo takes the last one back. HTML
 *   has a page of its own for each widget and alert, keeps drafts and waits for Save, which puts all of it on stream or nothing
 *   (use-theme-draft.ts). Undo and Redo step through every change, typing included.
 * - A built-in one (S-O91) holds an accent, a font and what its alerts play. Anything more is made in a copy, asked for first
 *   (edit-theme.tsx).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from "react";
import {
  builtInThemeKnobs,
  builtInThemeParts,
  isBuiltInOverlayTheme,
  isLookWidgetType,
  lookNamedAt,
  lookPlaceKey,
  lookPlaceOf,
  lookPlaceType,
  OWN_THEME_LIMITS,
  overlayThemeTweak,
  type LookContent,
  type LookFrom,
  type LookPlace,
  type LookSummary,
  type OverlayThemeFont,
  type OverlayThemeId,
  type OwnTheme,
  type OwnThemeFont,
  type OwnThemePart,
  type PlayerTheme,
} from "@showsteward/protocol";
import { partOfKind, type OwnPlaceHtml } from "@showsteward/player/theme-html";
import { Banner, Button, Chip, MenuButton, PageHeader, Tabs, useToaster, type MenuItem } from "@showsteward/ui";
import type { ConnectionState, PickedFile } from "../../bridge/api.js";
import { AlertHtmlTab } from "../alert-looks/alert-look-editor.js";
import { ALERT_WIDGET } from "../alert-looks/alert-stage.js";
import { AnimationFolderView } from "../animations/folder-view.js";
import { useBridge, useTopic } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { useDelayedSave } from "../shell/delayed-save.js";
import { ChangedElsewhere } from "../shell/newer-version.js";
import { studioCrumbs } from "../studio/studio-routes.js";
import { ImportLookDialog, useLookExport } from "../widget-looks/look-import-dialog.js";
import { themeLooksShown } from "../widget-looks/look-rows.js";
import { takeCarried, useOwnCopy } from "./edit-theme.js";
import { LookStage } from "./look-preview.js";
import { LOOK_KIND_WORDS, themeRoute, themeRouteOf, THEMES_ROUTE, themeTabRoute, type EditorTab, type ThemeRoute, type ThemeTab } from "./look-routes.js";
import { AlertVersions, WidgetVersions } from "./look-versions.js";
import { NameDialog } from "./name-dialog.js";
import { FONT_CHOICES, themeInfo } from "./overlays-format.js";
import type { ThemeLook } from "./overlay-preview.js";
import { builtInLook, ownLook } from "./own-theme-dialogs.js";
import { useThemeData, type ThemeData } from "./own-themes-data.js";
import { draftLook, everyPart, fontChoices, nameProblem, ownPlaces, setEvery, withFont, withHtml, type ThemeDraft } from "./own-themes-format.js";
import { contentOf } from "./place-draft.js";
import { useThemeActions, useUseTheme } from "./theme-actions.js";
import { ThemeAlertsTab } from "./theme-alerts-tab.js";
import { BuiltInFiles, ThemeFiles } from "./theme-files.js";
import { HtmlLine, WidgetHtmlTab, widgetFor, type HtmlTab, type PreviewedWidget } from "./theme-html-tab.js";
import { ThemeLookTab, WholeTheme } from "./theme-look.js";
import { htmlStep, KIND_ICONS, navGroups, oneName, onesOf, placedWidgets, placeName, typePlace, type NavGroup, type PlacedWidget } from "./theme-places.js";
import { StartFromDialog } from "./theme-start-dialog.js";
import { useThemeDraft, type ThemeDesk } from "./use-theme-draft.js";

const TABS: readonly ThemeTab[] = ["look", "alerts", "animations", "files"];
const TAB_NAMES: Readonly<Record<ThemeTab, string>> = { look: "Look", alerts: "Alerts", animations: "Animations", files: "Pictures and fonts" };
/** With more widgets or alerts than this, "Give one its own HTML" is a list of its own. */
const FEW = 6;
const NO_LOOKS: readonly LookSummary[] = [];
/** A built-in theme has no HTML of the streamer's own. */
const NO_HTML: readonly OwnPlaceHtml[] = [];

export function ThemeView({ route, connection }: { route: ThemeRoute; connection: ConnectionState | null }): ReactElement {
  const data = useThemeData(connection);
  const { settings, own, problem } = data;
  const { id } = route;
  if (!settings || !own)
    return (
      <div className="ovs-page">
        <PageHeader title="Theme" crumbs={studioCrumbs("overlay-themes", { label: "Theme" })} />
        {problem ? (
          <Banner
            tone="bad"
            title="ShowSteward could not read your themes"
            text={problem}
            asWritten
            actions={<Button label="Try again" size="sm" onClick={() => void data.reload()} />}
          />
        ) : (
          <p className="muted">Opening the theme…</p>
        )}
      </div>
    );
  if (isBuiltInOverlayTheme(id)) return <BuiltInThemePage key={id} id={id} route={route} data={data} connection={connection} />;
  const theme = own.find((t) => t.id === id);
  if (!theme)
    return (
      <div className="ovs-page">
        <PageHeader title="Theme" crumbs={studioCrumbs("overlay-themes", { label: "Theme" })} />
        <Banner
          tone="warn"
          title="That theme isn't there any more"
          text="It may have been deleted in another window."
          actions={
            <a className="btn sm" href={THEMES_ROUTE}>
              See your themes
            </a>
          }
        />
      </div>
    );
  return <OwnThemePage key={id} theme={theme} route={route} data={data} connection={connection} />;
}

// ---------------------------------------------------------------- what both have

/** Every widget in every layout, followed as they change. */
function usePlacedWidgets(connection: ConnectionState | null): readonly PlacedWidget[] | null {
  const bridge = useBridge();
  const [widgets, setWidgets] = useState<readonly PlacedWidget[] | null>(null);
  useEffect(() => {
    if (connection !== "connected") return;
    let here = true;
    const load = (): void => {
      // Without them the kinds are still all there.
      placedWidgets(bridge).then(
        (next) => here && setWidgets(next),
        () => here && setWidgets((was) => was ?? []),
      );
    };
    load();
    const stop = bridge.subscribe("settings.changed", ({ area }) => {
      if (area === "overlay-layout") load();
    });
    return () => {
      here = false;
      stop();
    };
  }, [bridge, connection]);
  return widgets;
}

const FIRST = typePlace("alert");

/** What is open in a theme, what it is called, and the ways to the rest of it. */
function useOpenPlace(route: ThemeRoute, connection: ConnectionState | null) {
  const placed = usePlacedWidgets(connection);
  const widgets = useMemo(() => placed ?? [], [placed]);
  const alerts = useTopic("alertLooks.state");
  const place = route.at ?? FIRST;
  const nameOne = (p: LookPlace): string => oneName(p, widgets, alerts);
  const named = (p: LookPlace): string => placeName(p, nameOne(p));
  const { id } = route;
  /** The HTML is a page further in, so Back leads to the look. Everything else takes the place of what is open. */
  const go = useCallback(
    (to: LookPlace, page: EditorTab | null = null): void => {
      const next = themeRoute(id, to, page);
      const now = themeRouteOf(location.hash);
      if (page === "html" && now?.id === id && now.page !== "html" && now.page !== "versions") location.hash = next;
      else location.replace(next);
    },
    [id],
  );
  const goPart = (part: OwnThemePart): void =>
    go(
      typePlace(
        part === "alerts"
          ? "alert"
          : part === "tags"
            ? "name-tag"
            : part === "widgets"
              ? (widgets.find((w) => partOfKind(w.type) === "widgets")?.type ?? "goal")
              : part,
      ),
    );
  const widget: PreviewedWidget | null = place.kind !== "alert" && place.type !== "alert" ? widgetFor(place, widgets) : null;
  return {
    placed,
    widgets,
    alerts,
    place,
    key: lookPlaceKey(place),
    name: named(place),
    one: place.kind !== "type" ? nameOne(place) : null,
    nameOne,
    named,
    go,
    goPart,
    widget,
  };
}

/** Ctrl+S saves, Ctrl+Z undoes, Ctrl+Y redoes: not while a dialog is open, nor in a box whose own Undo is the one that counts. */
function useEditKeys({ save, undo }: { save?: () => void; undo: (back: boolean) => void }): void {
  const onKey = useRef<(event: KeyboardEvent) => void>(() => undefined);
  onKey.current = (event) => {
    if (document.querySelector("dialog[open]") || !(event.ctrlKey || event.metaKey) || event.altKey) return;
    const letter = event.key.toLowerCase();
    // The code hasn't an Undo of its own: it is the theme's.
    const typing = event.target instanceof HTMLInputElement && ["text", "search"].includes(event.target.type);
    if (letter === "s" && !event.shiftKey) {
      event.preventDefault();
      save?.();
    } else if (!typing && (letter === "z" || letter === "y")) {
      event.preventDefault();
      undo(letter === "z" && !event.shiftKey);
    }
  };
  useEffect(() => {
    const keys = (event: KeyboardEvent): void => onKey.current(event);
    addEventListener("keydown", keys);
    return () => removeEventListener("keydown", keys);
  }, []);
}

function UndoButtons({ canUndo, canRedo, undo }: { canUndo: boolean; canRedo: boolean; undo: (back: boolean) => void }): ReactElement {
  return (
    <>
      <Button label="Undo" icon="reply" iconOnly size="sm" variant="ghost" title="Undo (Ctrl+Z)" disabled={!canUndo} onClick={() => undo(true)} />
      <span className="te-flip">
        <Button label="Redo" icon="reply" iconOnly size="sm" variant="ghost" title="Redo (Ctrl+Y)" disabled={!canRedo} onClick={() => undo(false)} />
      </span>
    </>
  );
}

/** The page's head and its four tabs. Only the open one is there: each has previews that are drawn while they are. */
function ThemeFrame({
  id,
  name,
  inUse,
  offline,
  onUse,
  note,
  actions,
  menu,
  tab,
  children,
}: {
  id: string;
  name: string;
  inUse: boolean;
  offline: boolean;
  onUse: () => void;
  /** Beside the name: how it is saved. */
  note: ReactNode;
  actions: ReactNode;
  menu: () => MenuItem[];
  tab: ThemeTab;
  children: ReactNode;
}): ReactElement {
  return (
    <div className="ovs-page th-page">
      <PageHeader
        className="th-head"
        crumbs={studioCrumbs("overlay-themes", { label: name, asWritten: true })}
        title={<span translate="no">{name}</span>}
        actions={
          <>
            {actions}
            <MenuButton
              label={`More for ${name}`}
              trigger={<Button label={`More for ${name}`} asWritten icon="more" iconOnly size="sm" variant="ghost" disabled={offline} />}
              items={menu}
            />
          </>
        }
      >
        {inUse ? (
          <Chip tone="accent" dot>
            On stream
          </Chip>
        ) : (
          <Button label="Use on stream" size="sm" disabled={offline} onClick={onUse} />
        )}
        {note}
      </PageHeader>
      <Tabs
        label={`Parts of ${name}`}
        panelClassName="th-body"
        value={TABS.indexOf(tab)}
        onChange={(i) => location.replace(themeTabRoute(id, TABS[i]!))}
        tabs={TABS.map((t) => ({ label: TAB_NAMES[t], panel: t === tab ? children : null }))}
      />
    </div>
  );
}

/** The way to a place's HTML, under its settings. */
function HtmlRow({ onEdit, disabled, children }: { onEdit: () => void; disabled: boolean; children?: ReactNode }): ReactElement {
  return (
    <div className="row wrap th-html">
      <Button label="Edit the HTML" icon="command" size="sm" disabled={disabled} onClick={onEdit} />
      <span className="small muted grow">For anything the settings can&apos;t do</span>
      {children}
    </div>
  );
}

// ---------------------------------------------------------------- a built-in theme

/** The accent and font of a built-in theme, saved a moment after the last change, with a list of steps to undo. */
function useTweak(id: OverlayThemeId, { settings, setSettings }: ThemeData) {
  const bridge = useBridge();
  const toaster = useToaster();
  type Tweak = ReturnType<typeof overlayThemeTweak>;
  const saved = overlayThemeTweak(settings!, id);
  const [changed, setChanged] = useState<Tweak | null>(null);
  const now = changed ?? saved;
  const steps = useRef<{ undo: Tweak[]; redo: Tweak[]; key: string; at: number }>({ undo: [], redo: [], key: "", at: 0 });
  const saver = useDelayedSave<"tweak", Tweak>(300, (_key, next) => void save(next));
  const save = async (next: Tweak): Promise<void> => {
    try {
      setSettings(await bridge.request("overlayTheme.tweak", { theme: id, ...next }));
    } catch (err) {
      toaster.show({ kind: "problem", title: "Not saved", text: failureText(err, "save") });
    }
    if (!saver.waiting()) setChanged(null);
  };
  const show = (next: Tweak): void => {
    setChanged(next);
    saver.later("tweak", next);
  };
  return {
    now,
    canUndo: steps.current.undo.length > 0,
    canRedo: steps.current.redo.length > 0,
    change(next: Partial<Tweak>): void {
      const key = Object.keys(next).join();
      const at = performance.now();
      // A colour that is dragged about is one step.
      if (steps.current.key !== key || at - steps.current.at > 1_000) steps.current.undo.push(now);
      Object.assign(steps.current, { key, at, redo: [] });
      show({ ...now, ...next });
    },
    undo: (back: boolean): void => {
      const { undo, redo } = steps.current;
      const next = (back ? undo : redo).pop();
      if (!next) return;
      (back ? redo : undo).push(now);
      steps.current.key = "";
      show(next);
    },
    flush: () => saver.flush(),
  };
}

function BuiltInThemePage({
  id,
  route,
  data,
  connection,
}: {
  id: OverlayThemeId;
  route: ThemeRoute;
  data: ThemeData;
  connection: ConnectionState | null;
}): ReactElement {
  const settings = data.settings!;
  const info = themeInfo(id);
  const { name } = info;
  const offline = connection !== "connected";
  const use = useUseTheme(data);
  const actions = useThemeActions(data);
  const [copy, copyDialog] = useOwnCopy();
  const tweak = useTweak(id, data);
  const open = useOpenPlace(route, connection);
  const look = builtInLook({ ...settings, tweaks: { ...settings.tweaks, [id]: tweak.now } }, id);
  useEditKeys({ undo: tweak.undo });

  const draft: ThemeDraft = {
    name,
    look: id,
    alertSet: id,
    parts: builtInThemeParts(id, tweak.now),
    knobs: builtInThemeKnobs(id, tweak.now) ?? {},
    picture: null,
    font: null,
    html: {},
  };
  const theme = { id, name };
  /** More than it can hold: it goes in a copy, which is made as it is now. */
  const askCopy: typeof copy = (...asked) => {
    tweak.flush();
    copy(...asked);
  };
  const editHtml = (place: LookPlace): void => askCopy(theme, { at: place, tab: "html" });

  let body: ReactElement;
  if (route.tab === "alerts") body = <ThemeAlertsTab theme={theme} look={look} own={null} open={route.alert} onHtml={editHtml} connection={connection} />;
  else if (route.tab === "animations") body = <AnimationFolderView folder={id} />;
  else if (route.tab === "files") body = <BuiltInFiles draft={draft} look={look} name={name} disabled={offline} onAdd={() => askCopy(theme, "files")} />;
  else
    body = (
      <ThemeLookTab
        theme={theme}
        look={look}
        looks={undefined}
        draft={draft}
        own={NO_HTML}
        back={null}
        change={(label, next) => askCopy(theme, { at: open.place, tab: null }, { label, next })}
        filesRoute={themeTabRoute(id, "files")}
        whole={
          <WholeTheme
            theme={name}
            swatches={info.accents}
            accent={tweak.now.accent ?? info.accents[0]!.colour}
            onAccent={(colour) => tweak.change({ accent: colour === info.accents[0]!.colour ? null : colour })}
            font={tweak.now.font}
            fonts={FONT_CHOICES}
            onFont={(font) => tweak.change({ font: font as OverlayThemeFont })}
            disabled={offline}
          />
        }
        at={open.place}
        name={open.name}
        one={open.one}
        drawn="built-in"
        widget={open.widget}
        groups={navGroups(open.widgets, open.alerts, [])}
        has={() => false}
        onOpen={open.go}
        onPart={open.goPart}
        html={<HtmlRow disabled={offline} onEdit={() => editHtml(open.place)} />}
      />
    );
  return (
    <>
      <ThemeFrame
        id={id}
        name={name}
        inUse={settings.theme === id}
        offline={offline}
        onUse={() => void use(id)}
        note={<span className="small muted">Saved as you go</span>}
        actions={<UndoButtons {...tweak} />}
        menu={() => [{ label: "Make a copy…", icon: "copy", onSelect: () => actions.copyTheme(theme) }]}
        tab={route.tab}
      >
        {body}
      </ThemeFrame>
      {actions.dialog}
      {copyDialog}
    </>
  );
}

// ---------------------------------------------------------------- one of the streamer's own

function OwnThemePage({
  theme,
  route,
  data,
  connection,
}: {
  theme: OwnTheme;
  route: ThemeRoute;
  data: ThemeData;
  connection: ConnectionState | null;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const own = data.own ?? [];
  const inUse = data.settings?.theme === theme.id;
  const offline = connection !== "connected";
  const allLooks = useTopic("widgetLooks.state")?.looks ?? NO_LOOKS;
  const { placed, widgets, alerts, place, key, name, one, nameOne, named, go, goPart, widget } = useOpenPlace(route, connection);
  const code = route.page === "html" || route.page === "versions";
  /** Another place has been chosen, and this one is still on the screen: the address changes first. What is typed now is meant for that one. */
  const leaving = (): boolean => {
    const next = themeRouteOf(location.hash);
    return next !== null && lookPlaceKey(next.at ?? FIRST) !== key;
  };

  // ---------- the theme

  const puttingIn = useRef<{ key: string; label: string } | null>(null);
  const desk = useThemeDraft({ theme, own, inUse, connection, named, openAt: (to) => go(to, "html"), puttingIn });
  const { draft, unsaved, saving, change, step, html, looks } = desk;
  useEffect(() => {
    const open = lookPlaceOf(key);
    if (open && !offline) void html.open(open);
  }, [html, key, offline]);
  // The Look shows a setting that does something in the part: each thing in it with HTML of its own is read for that.
  const partShown = route.tab === "look" && !code ? partOfKind(lookPlaceType(place)) : null;
  useEffect(() => {
    if (offline || partShown === null) return;
    for (const { home, type } of looks?.looks ?? []) if (home.theme === theme.id && partOfKind(type) === partShown) void html.open(home.place);
  }, [html, looks, partShown, theme.id, offline]);
  const now = draft.html;
  // `html` stays the same object: its version says that what it holds has changed.
  const version = html.version();
  const ownHtml = useMemo(
    () =>
      ownPlaces({ html: now }, (k) => {
        const there = html.at(k)?.look;
        return there?.check.ok === true && !there.held;
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- see above
    [now, html, version],
  );
  const shown = desk.shownAt(place);
  const mine = html.at(key);
  const page: EditorTab = route.page === "versions" && mine && !mine.look?.named ? "html" : (route.page ?? "style");

  const player: PlayerTheme = { look: theme.look, accent: null, font: "theme", own: draftLook(draft) };
  const look: ThemeLook = { ...ownLook(theme), theme: player };
  const themeName = draft.name.trim() || theme.name;
  const held = mine?.look?.held === true && Boolean(shown?.own);

  // What a built-in theme couldn't hold: this copy was made for it.
  useEffect(() => {
    const carried = takeCarried(theme.id);
    if (carried) change(carried.label, carried.next);
  }, [theme.id, change]);

  /** Changes the HTML of the place that is open. */
  const put = (label: string, content: LookContent | null, from?: LookFrom): void => {
    if (leaving()) return;
    if (content && from) html.put(key, content, from);
    change(label, (d) => withHtml(d, key, content), undefined, key);
  };
  const edit: HtmlTab["edit"] = (part) => {
    if (!shown || leaving()) return;
    const typed = part.html !== undefined ? "html" : part.css !== undefined ? "css" : null;
    change(
      htmlStep(place, nameOne(place)),
      (d) => {
        const { html, css, files, ownWay } = { ...(d.html[shown.key] ?? shown.content), ...part };
        return withHtml(d, shown.key, { html, css, files, ...(ownWay ? { ownWay } : {}) });
      },
      // A line typed is one step; the next line is another.
      typed ? `html ${shown.key} ${typed} ${part[typed]!.split("\n").length}` : undefined,
      shown.key,
    );
  };

  // ---------- the menus

  const use = useUseTheme(data);
  const actions = useThemeActions(data, () => {
    desk.gone();
    location.hash = THEMES_ROUTE;
  });
  const [renaming, setRenaming] = useState(false);
  const themeMenu = (): MenuItem[] => [
    { label: "Rename…", icon: "edit", onSelect: () => setRenaming(true) },
    { label: "Make a copy…", icon: "copy", onSelect: () => actions.copyTheme({ id: theme.id, name: themeName }) },
    { label: "Delete…", icon: "trash", danger: true, divider: true, onSelect: () => actions.deleteTheme(theme) },
  ];

  const [starting, setStarting] = useState(false);
  const [file, setFile] = useState<{ readonly file: PickedFile } | null>(null);
  const [exportFile, exportDialog] = useLookExport();
  const chooseFile = async (): Promise<void> => {
    const [chosen] = await bridge.files.pick("look").catch(() => [] as PickedFile[]);
    if (!chosen) return;
    puttingIn.current = { key, label: `${name} from ${chosen.name}` };
    setFile({ file: chosen });
  };
  const has = (to: LookPlace): boolean => {
    const k = lookPlaceKey(to);
    return k in draft.html ? draft.html[k] !== null : lookNamedAt(theme, to) !== undefined;
  };
  /**
   * The kind's HTML as it is now, copied into one of them. The page goes there first: while it is read, what is typed would
   * otherwise still be for all of them.
   */
  const giveOne = async (to: LookPlace): Promise<void> => {
    if (!shown) return;
    const { content } = shown;
    go(to, "html");
    await html.open(to);
    const k = lookPlaceKey(to);
    const problemReading = html.failed(k);
    if (problemReading !== null) return void toaster.show({ kind: "problem", title: "It has no HTML of its own yet", text: problemReading });
    change(`HTML of its own for ${nameOne(to)}`, (d) => (d.html[k] ? d : withHtml(d, k, content)), undefined, k);
  };
  const htmlMenu = (): MenuItem[] => {
    const type = lookPlaceType(place);
    const ones = place.kind === "type" ? onesOf(type, widgets, alerts) : [];
    const give = ones.map((o): MenuItem => ({
      label: o.name,
      title: o.name,
      icon: KIND_ICONS[type],
      ...(has(o.place) ? { later: "It has its own" } : {}),
      onSelect: () => void giveOne(o.place),
    }));
    const lookName = mine?.look?.named ? mine.look.id : null;
    return [
      { label: "Start from something else…", icon: "copy", ...(held ? { later: "Look at what is there first" } : {}), onSelect: () => setStarting(true) },
      ...(give.length > FEW
        ? [
            {
              label: "Give one its own HTML",
              icon: KIND_ICONS[type],
              submenu: (query: string) => give.filter((i) => i.label.toLowerCase().includes(query.trim().toLowerCase())),
              submenuFilter: {
                label: type === "alert" ? "Find an alert" : "Find a widget",
                placeholder: "Find one",
                after: 0,
                none: type === "alert" ? "No alert is called that" : "No widget is called that",
              },
            },
          ]
        : give.map((item, i) => (i === 0 ? { ...item, group: "Give one its own HTML" } : item))),
      {
        label: "Versions",
        icon: "history",
        divider: true,
        ...(lookName ? {} : { later: "None are saved yet" }),
        onSelect: () => go(place, "versions"),
      },
      {
        label: `Save this ${isLookWidgetType(type) ? "widget" : LOOK_KIND_WORDS[type].each} to a file…`,
        icon: "upload",
        ...(lookName
          ? desk.changedKeys.includes(key)
            ? { hint: "as last saved" }
            : {}
          : { later: shown?.own ? "Save it first" : "It has the built-in HTML" }),
        onSelect: () => {
          if (lookName) void exportFile({ id: lookName, name });
        },
      },
    ];
  };
  const htmlMenuButton = (
    <MenuButton
      label={`More for ${name}`}
      className="te-more"
      trigger={<Button label="More" icon="more" size="sm" variant="ghost" disabled={offline || !mine} />}
      items={htmlMenu}
    />
  );

  // ---------- undo and Save

  const undo = (back: boolean): void => {
    const did = step(back);
    // What is typed on this very page is seen to go; anything else is named.
    if (did && back && !(did.html === key && page === "html")) toaster.show({ kind: "info", title: `Undid: ${did.label}` });
  };
  useEditKeys({ save: () => void ((unsaved || saving) && desk.save()), undo });
  const saveButtons = (
    <>
      <UndoButtons canUndo={desk.canUndo} canRedo={desk.canRedo} undo={undo} />
      {(unsaved || saving || code) && (
        <Button
          label="Save"
          icon="save"
          size="sm"
          variant="primary"
          busy={saving}
          disabled={!unsaved || saving || offline || desk.stopped !== null}
          title={desk.stopped ?? (inUse ? "Puts it on stream (Ctrl+S)" : "Saves the HTML (Ctrl+S)")}
          onClick={() => void desk.save()}
        />
      )}
    </>
  );
  const unsavedChip = unsaved && (
    <Chip tone="warn" dot>
      HTML not saved
    </Chip>
  );

  // A button that goes with what it did leaves the keyboard on the page's name.
  const root = useRef<HTMLDivElement>(null);
  const where = `${key} ${page} ${shown?.own ?? ""}`;
  const whereWas = useRef(where);
  useEffect(() => {
    if (whereWas.current === where) return;
    whereWas.current = where;
    if (document.activeElement === document.body) root.current?.querySelector<HTMLElement>("h1")?.focus({ preventScroll: true });
  }, [where]);

  // ---------- what there is to open

  const listed = [
    ...new Map(
      [
        ...Object.keys(theme.ones?.widgets ?? {}).flatMap((w): LookPlace[] => {
          const type = widgets.find((x) => x.id === w)?.type ?? looks?.looks.find((l) => l.id === theme.ones?.widgets[w])?.type;
          return type && isLookWidgetType(type) ? [{ kind: "widget", type, widget: w }] : [];
        }),
        ...Object.keys(theme.ones?.alerts ?? {}).flatMap((a) => lookPlaceOf(`alert/${a}`) ?? []),
        ...Object.keys(draft.html).flatMap((k) => lookPlaceOf(k) ?? []),
        place,
      ]
        .filter((p) => p.kind !== "type" && (has(p) || lookPlaceKey(p) === key))
        .map((p) => [lookPlaceKey(p), p] as const),
    ).values(),
  ];
  const groups = navGroups(widgets, alerts, listed);

  // ---------- the HTML's own page

  const codePage = (): ReactElement => {
    let body: ReactElement;
    if (!shown || !mine || (lookPlaceType(place) === "alert" && !alerts) || !placed) {
      const failed = html.failed(key);
      body = (
        <div className="te-loading">
          {failed ? (
            <Banner
              tone="bad"
              title="It couldn't be read"
              text={failed}
              asWritten
              actions={<Button label="Try again" size="sm" onClick={() => void html.open(place)} />}
            />
          ) : (
            <p className="muted">Opening {name}…</p>
          )}
        </div>
      );
    } else if (page === "versions" && mine.look) {
      const versions = {
        look: mine.look,
        name,
        theme: player,
        inUse,
        offline,
        onPut(number: number, content: LookContent) {
          put(`${name} back to version ${number}`, content, { kind: "version", number });
          go(place, "html");
        },
      };
      body = widget ? <WidgetVersions key={key} {...versions} widget={widget} /> : <AlertVersions key={key} {...versions} place={place} />;
    } else {
      const htmlTab: HtmlTab = {
        desk,
        place,
        shown,
        name,
        theme: player,
        accent: draft.parts[partOfKind(lookPlaceType(place))].accent,
        offline,
        edit,
      };
      body = (
        <>
          <HtmlLine
            place={place}
            own={shown.own}
            one={nameOne(place)}
            theme={themeName}
            disabled={offline}
            onBack={() => {
              put(place.kind === "type" ? `${name} back to the built-in HTML` : `${name} the same as the others`, null);
              if (place.kind !== "type") go(typePlace(lookPlaceType(place)), "html");
            }}
          />
          {widget ? <WidgetHtmlTab key={key} {...htmlTab} widget={widget} /> : <AlertHtmlTab key={key} {...htmlTab} />}
        </>
      );
    }
    return (
      <div className="te-ed">
        <PageHeader
          className="te-toolbar"
          crumbs={studioCrumbs(
            "overlay-themes",
            { label: themeName, href: themeRoute(theme.id, place), asWritten: true },
            { label: page === "versions" ? `Versions of ${name}` : `HTML of ${name}`, asWritten: true },
          )}
          title={<span translate="no">{name}</span>}
          actions={
            <>
              <PlacePicker groups={groups} at={place} changed={desk.changedKeys} has={has} onOpen={(to) => go(to, "html")} />
              {saveButtons}
              {htmlMenuButton}
            </>
          }
        >
          {unsavedChip || <span className="small muted">HTML goes on your stream when you save it</span>}
        </PageHeader>
        {body}
      </div>
    );
  };

  // ---------- its tabs

  const themed = themeLooksShown(theme, allLooks);
  const tabBody = (): ReactElement => {
    switch (route.tab) {
      case "alerts":
        return (
          <ThemeAlertsTab
            theme={{ id: theme.id, name: themeName }}
            look={look}
            own={theme}
            open={route.alert}
            onHtml={(to) => go(to, "html")}
            connection={connection}
          />
        );
      case "animations":
        return <AnimationFolderView folder={theme.id} />;
      case "files":
        return <ThemeFiles theme={theme} look={look} draft={draft} change={change} onPart={goPart} offline={offline} />;
      case "look": {
        const { builtIn, own: ownFont } = fontChoices(draft.font);
        return (
          <ThemeLookTab
            theme={{ id: theme.id, name: themeName }}
            look={look}
            looks={themed && { ...themed, theme: player }}
            draft={draft}
            own={ownHtml}
            back={{ opened: desk.opened, origin: theme.origin, madeFrom: theme.madeFrom }}
            change={change}
            filesRoute={themeTabRoute(theme.id, "files")}
            whole={
              <WholeTheme
                theme={themeName}
                swatches={themeInfo(theme.look).accents}
                accent={everyPart(draft.parts, "accent")}
                onAccent={(colour) => change("the accent colour", (d) => ({ ...d, parts: setEvery(d.parts, "accent", colour) }), "accent")}
                font={everyPart(draft.parts, "font") ?? ""}
                fonts={[...(ownFont ? [ownFont] : []), ...builtIn]}
                onFont={(font) => change("the font", (d) => withFont(d, font as OwnThemeFont), "font")}
                disabled={offline}
              />
            }
            at={place}
            name={name}
            one={one}
            drawn={shown?.drawn ?? null}
            widget={widget}
            groups={groups}
            has={has}
            onOpen={go}
            onPart={goPart}
            html={
              <HtmlRow disabled={offline} onEdit={() => go(place, "html")}>
                {htmlMenuButton}
              </HtmlRow>
            }
          />
        );
      }
    }
  };

  return (
    <div ref={root} className={code ? "th-code" : undefined}>
      {desk.clash && <ChangedElsewhere what="theme" onShow={() => desk.take(desk.clash!)} onKeep={() => desk.keepMine(desk.clash!)} />}
      {code ? (
        codePage()
      ) : (
        <ThemeFrame
          id={theme.id}
          name={themeName}
          inUse={inUse}
          offline={offline}
          onUse={() => void use(theme.id)}
          note={unsavedChip || <span className="small muted">Saved as you go</span>}
          actions={
            <>
              {saveButtons}
              <Button label="Export…" icon="upload" size="sm" disabled={offline} busy={actions.exporting !== null} onClick={() => actions.exportTheme(theme)} />
            </>
          }
          menu={themeMenu}
          tab={route.tab}
        >
          {tabBody()}
        </ThemeFrame>
      )}
      <Measurer desk={desk} widgets={widgets} theme={player} skip={page === "html" && !saving ? key : null} />
      {starting && (
        <StartFromDialog
          home={{ theme: theme.id, place }}
          widget={widget}
          theme={player}
          themeName={themeName}
          one={one}
          looks={looks?.looks ?? []}
          onClose={() => setStarting(false)}
          onStart={(content, from, title) => {
            put(`${name} started from ${from.kind === "theme" ? title : title.charAt(0).toLowerCase() + title.slice(1)}`, content, from);
            go(place, "html");
          }}
          onFile={() => void chooseFile()}
        />
      )}
      {file && (
        <ImportLookDialog
          chosen={file}
          home={{ theme: theme.id, place }}
          name={name}
          theme={player}
          onChooseAgain={() => void chooseFile()}
          onClose={() => {
            setFile(null);
            puttingIn.current = null;
          }}
          onIn={(look) => {
            put(puttingIn.current?.label ?? `${name} from a file`, contentOf(look));
            go(place, "html");
          }}
        />
      )}
      {renaming && (
        <NameDialog
          title={`Rename ${themeName}`}
          label="Name"
          start={themeName}
          confirm="Rename"
          maxLength={OWN_THEME_LIMITS.name}
          placeholder={themeName}
          problemOf={(next) => nameProblem(next, own, theme.id)}
          onSave={(next) => {
            change("the name", (d) => ({ ...d, name: next }));
            return Promise.resolve();
          }}
          onClose={() => setRenaming(false)}
          fallbackFocus={() => root.current?.querySelector<HTMLElement>("h1") ?? null}
        />
      )}
      {actions.dialog}
      {exportDialog}
    </div>
  );
}

/** Another widget's or alert's HTML, without going back to the look first. */
function PlacePicker({
  groups,
  at,
  changed,
  has,
  onOpen,
}: {
  groups: readonly NavGroup[];
  at: LookPlace;
  changed: readonly string[];
  has: (place: LookPlace) => boolean;
  onOpen: (at: LookPlace) => void;
}): ReactElement {
  const option = (place: LookPlace, label: string): ReactElement => {
    const key = lookPlaceKey(place);
    return (
      <option key={key} value={key}>
        {`${label}${changed.includes(key) ? ", not saved" : has(place) ? ", its own" : ""}`}
      </option>
    );
  };
  return (
    <select
      className="select te-pick"
      aria-label="Widget or alert"
      value={lookPlaceKey(at)}
      onChange={(e) => {
        const to = lookPlaceOf(e.currentTarget.value);
        if (to) onOpen(to);
      }}
    >
      {groups.map((group) => (
        <optgroup key={group.heading} label={group.heading}>
          {group.items.flatMap((item) => [option(item.at, item.label), ...item.ones.map((o) => option(o.place, placeName(o.place, o.name)))])}
        </optgroup>
      ))}
    </select>
  );
}

// ---------------------------------------------------------------- what changed, drawn where nobody sees it

/** Draws each change that isn't on the page once, so Save knows how quickly it draws. One at a time, and never seen. */
function Measurer({
  desk,
  widgets,
  theme,
  skip,
}: {
  desk: ThemeDesk;
  widgets: readonly PlacedWidget[];
  theme: PlayerTheme;
  skip: string | null;
}): ReactElement | null {
  const { html, book, changedKeys, draft } = desk;
  const next = changedKeys
    .filter((key) => key !== skip && draft.html[key])
    .flatMap((key) => html.at(key) ?? [])
    .find((p) => p.look && !p.look.held && p.saved && p.look.check.ok && !book.of(p.look.check.hash));
  if (!next?.look) return null;
  const { place, look } = next;
  const type = lookPlaceType(place);
  const widget = place.kind !== "alert" && place.type !== "alert" ? widgetFor(place, widgets) : null;
  return (
    <div className="te-measure" aria-hidden="true">
      <LookStage
        key={look.check.hash}
        layout={widget?.layout}
        widget={widget ?? ALERT_WIDGET}
        look={{ id: look.id, hash: look.check.hash }}
        label={LOOK_KIND_WORDS[type].one}
        theme={theme}
        measure
        small
        onItem={(item) => book.note(type, item)}
      />
    </div>
  );
}
