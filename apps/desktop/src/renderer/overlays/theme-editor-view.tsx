/**
 * The theme editor (S-O75, S-O79, decisions 37 and 76): everything ShowSteward draws on stream, in one theme of the streamer's
 * own. The list on the left has every kind of widget, and under a kind the widgets and alerts with HTML of their own. Each has
 * a Style tab (its colours, text and shape) and an HTML tab; the theme's picture and font are in the same list. In a narrow
 * window or on a portrait monitor the list is one menu, by CSS (own-themes.css).
 *
 * Nothing reaches OBS until Save, which puts all of it on stream or nothing (use-theme-draft.ts). An amber dot marks what
 * changed since the last one. Undo and Redo step through every change, typing included; Cancel, Esc and every other way out
 * ask first when something is unsaved.
 */
import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactElement } from "react";
import {
  isLookWidgetType,
  lookNamedAt,
  lookPlaceKey,
  lookPlaceOf,
  lookPlaceType,
  OWN_THEME_LIMITS,
  OWN_THEME_PART_LABELS,
  type LookContent,
  type LookFrom,
  type LookPlace,
  type OwnTheme,
  type OwnThemePart,
  type PlayerTheme,
} from "@showsteward/protocol";
import { partOfKind } from "@showsteward/player/theme-html";
import { Banner, Button, Chip, Crumbs, Icon, MenuButton, Segmented, useToaster, type MenuItem } from "@showsteward/ui";
import type { ConnectionState, PickedFile } from "../../bridge/api.js";
import { AlertHtmlTab } from "../alert-looks/alert-look-editor.js";
import { ALERT_WIDGET } from "../alert-looks/alert-stage.js";
import { useBridge, useTopic } from "../bridge.js";
import { ChangedElsewhere } from "../shell/newer-version.js";
import { studioCrumbs } from "../studio/studio-routes.js";
import { ImportLookDialog, useLookExport } from "../widget-looks/look-import-dialog.js";
import { LookStage } from "./look-preview.js";
import { atKey, LOOK_KIND_WORDS, themeEditorRouteOf, themeRoute, THEMES_ROUTE, type EditorAt, type EditorTab } from "./look-routes.js";
import { AlertVersions, WidgetVersions } from "./look-versions.js";
import { useThemeData } from "./own-themes-data.js";
import { changedParts, draftLook, filesChanged, filesWords, withHtml } from "./own-themes-format.js";
import { contentOf } from "./place-draft.js";
import { ThemeFiles } from "./theme-files.js";
import { HtmlLine, WidgetHtmlTab, widgetFor, type HtmlTab } from "./theme-html-tab.js";
import { htmlStep, KIND_ICONS, navGroups, oneName, onesOf, placedWidgets, placeName, typePlace, type NavItem, type PlacedWidget } from "./theme-places.js";
import { StartFromDialog } from "./theme-start-dialog.js";
import { ThemeStyleTab, type PartsView } from "./theme-style-tab.js";
import { useThemeDraft, type ThemeDesk } from "./use-theme-draft.js";

const TABS = ["style", "html"] as const;
/** With more widgets or alerts than this, "Give one its own HTML" is a list of its own. */
const FEW = 6;

export function ThemeEditor({
  id,
  at,
  tab,
  connection,
}: {
  id: string;
  /** What is open; null for the first in the list. */
  at: EditorAt | null;
  /** Null: the one that was open last. */
  tab: EditorTab | null;
  connection: ConnectionState | null;
}): ReactElement {
  const data = useThemeData(connection);
  const theme = data.own?.find((t) => t.id === id) ?? null;
  if (data.own !== null && theme === null)
    return (
      <div className="te-gone">
        <Banner
          tone="warn"
          title="That theme isn't there any more"
          text="It may have been deleted in another window."
          actions={
            <a className="btn sm" href={THEMES_ROUTE}>
              Back to Overlay themes
            </a>
          }
        />
      </div>
    );
  if (!theme || !data.settings) return <p className="muted te-loading">Opening the theme editor…</p>;
  return <Editor key={theme.id} theme={theme} own={data.own ?? []} inUse={data.settings.theme === theme.id} at={at} tab={tab} connection={connection} />;
}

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

function Editor({
  theme,
  own,
  inUse,
  at: asked,
  tab: askedTab,
  connection,
}: {
  theme: OwnTheme;
  own: readonly OwnTheme[];
  inUse: boolean;
  at: EditorAt | null;
  tab: EditorTab | null;
  connection: ConnectionState | null;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const offline = connection !== "connected";
  const placed = usePlacedWidgets(connection);
  const widgets = placed ?? [];
  const alerts = useTopic("alertLooks.state");
  const nameOne = (place: LookPlace): string => oneName(place, widgets, alerts);
  const named = (place: LookPlace): string => placeName(place, nameOne(place));

  // ---------- where in the theme

  const at: EditorAt = asked ?? typePlace("alert");
  const place = typeof at === "string" ? null : at;
  const key = atKey(at);
  /** The tab that was open last, for whatever is chosen next in the list. */
  const [lastTab, setLastTab] = useState<EditorTab>(askedTab ?? "style");
  if (askedTab !== null && askedTab !== lastTab) setLastTab(askedTab);
  const wantedTab = askedTab ?? (lastTab === "versions" ? "html" : lastTab);
  // One entry in the window's history for the whole editor, so Back leaves it.
  const go = useCallback((to: EditorAt, tab: EditorTab | null = null): void => location.replace(themeRoute(theme.id, to, tab)), [theme.id]);
  /** Another place has been chosen, and this one is still on the screen: the address changes first. What is typed now is meant for that one. */
  const leaving = (): boolean => {
    const next = themeEditorRouteOf(location.hash);
    return next !== null && atKey(next.at ?? typePlace("alert")) !== key;
  };
  const goPart = (part: OwnThemePart): void =>
    go(
      part === "tags"
        ? "tags"
        : typePlace(part === "alerts" ? "alert" : part === "widgets" ? (widgets.find((w) => partOfKind(w.type) === "widgets")?.type ?? "goal") : part),
    );

  // ---------- the theme

  const puttingIn = useRef<{ key: string; label: string } | null>(null);
  const desk = useThemeDraft({ theme, own, inUse, connection, named, openAt: (to) => go(to, "html"), puttingIn });
  const { draft, saved, dirty, saving, problem, change, step, html, looks } = desk;
  const placeKey = place && lookPlaceKey(place);
  useEffect(() => {
    const open = placeKey === null ? null : lookPlaceOf(placeKey);
    if (open && !offline) void html.open(open);
  }, [html, placeKey, offline]);
  const shown = place && desk.shownAt(place);
  const mine = placeKey === null ? null : html.at(placeKey);
  const tab: EditorTab = wantedTab === "versions" && mine && !mine.look?.named ? "html" : wantedTab;

  const player: PlayerTheme = { look: theme.look, accent: null, font: "theme", own: draftLook(draft) };
  const widget = place && place.kind !== "alert" && place.type !== "alert" ? widgetFor(place, widgets) : null;
  const name = place ? named(place) : at === "tags" ? OWN_THEME_PART_LABELS.tags : "Theme files";
  const one = place && place.kind !== "type" ? nameOne(place) : null;
  const themeName = draft.name.trim() || theme.name;
  const held = mine?.look?.held === true && Boolean(shown?.own);

  /** Changes the HTML of the place that is open. */
  const put = (label: string, content: LookContent | null, from?: LookFrom): void => {
    if (placeKey === null || leaving()) return;
    if (content && from) html.put(placeKey, content, from);
    change(label, (d) => withHtml(d, placeKey, content), undefined, placeKey);
  };
  const edit: HtmlTab["edit"] = (part) => {
    if (!place || !shown || leaving()) return;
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

  // ---------- More

  const [starting, setStarting] = useState(false);
  const [partsView, setPartsView] = useState<PartsView>({ all: false, backdrop: "game" });
  const [file, setFile] = useState<{ readonly file: PickedFile } | null>(null);
  const [exportFile, exportDialog] = useLookExport();
  const chooseFile = async (): Promise<void> => {
    const [chosen] = await bridge.files.pick("look").catch(() => [] as PickedFile[]);
    if (!chosen || !placeKey) return;
    puttingIn.current = { key: placeKey, label: `${name} from ${chosen.name}` };
    setFile({ file: chosen });
  };
  const has = (to: LookPlace): boolean => {
    const k = lookPlaceKey(to);
    return k in draft.html ? draft.html[k] !== null : lookNamedAt(theme, to) !== undefined;
  };
  /**
   * The kind's HTML as it is now, copied into one of them. The editor goes there first: while it is read, what is typed would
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
  const more = (): MenuItem[] => {
    if (!place) return [];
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
          : { later: shown?.own ? "Save the theme first" : "It has the built-in HTML" }),
        onSelect: () => {
          if (lookName) void exportFile({ id: lookName, name });
        },
      },
    ];
  };

  // ---------- the keyboard, and the ways out

  const undo = (back: boolean): void => {
    const did = step(back);
    // What is typed on this very page is seen to go; anything else is named.
    if (did && back && !(did.html === key && tab === "html")) toaster.show({ kind: "info", title: `Undid: ${did.label}` });
  };
  const leave = useCallback((): void => {
    location.hash = THEMES_ROUTE;
  }, []);
  // Ctrl+S saves, Ctrl+Z undoes, Ctrl+Y redoes, Esc is Cancel (not while a dialog or menu has it).
  const onKey = useRef<(event: KeyboardEvent) => void>(() => undefined);
  onKey.current = (event) => {
    if (document.querySelector("dialog[open]")) return;
    const mod = event.ctrlKey || event.metaKey;
    const letter = event.key.toLowerCase();
    // A box that is typed in and saved as it is left has an Undo of its own. The code hasn't: it is the theme's.
    const typing = event.target instanceof HTMLInputElement && ["text", "search"].includes(event.target.type);
    if (mod && letter === "s" && !event.altKey && !event.shiftKey) {
      event.preventDefault();
      if (dirty || saving) void desk.save();
    } else if (mod && !typing && letter === "z" && !event.altKey) {
      event.preventDefault();
      undo(!event.shiftKey);
    } else if (mod && !typing && letter === "y" && !event.altKey) {
      event.preventDefault();
      undo(false);
    } else if (event.key === "Escape" && !event.defaultPrevented) {
      event.preventDefault();
      leave();
    }
  };
  useEffect(() => {
    const keys = (event: KeyboardEvent): void => onKey.current(event);
    addEventListener("keydown", keys);
    return () => removeEventListener("keydown", keys);
  }, []);

  // A button that goes with what it did leaves the keyboard on the list, or on the menu there is in its place.
  const root = useRef<HTMLDivElement>(null);
  const page = `${key} ${tab} ${shown?.own ?? ""}`;
  const pageWas = useRef(page);
  useEffect(() => {
    if (pageWas.current === page) return;
    pageWas.current = page;
    if (document.activeElement !== document.body) return;
    const row = root.current?.querySelector<HTMLElement>(".te-nav [aria-current]");
    (row?.offsetParent ? row : root.current?.querySelector<HTMLElement>(".te-pick"))?.focus();
  }, [page]);

  // ---------- the list

  const listed = [
    ...new Map(
      [
        ...Object.keys(theme.ones?.widgets ?? {}).flatMap((w): LookPlace[] => {
          const type = widgets.find((x) => x.id === w)?.type ?? looks?.looks.find((l) => l.id === theme.ones?.widgets[w])?.type;
          return type && isLookWidgetType(type) ? [{ kind: "widget", type, widget: w }] : [];
        }),
        ...Object.keys(theme.ones?.alerts ?? {}).flatMap((a) => lookPlaceOf(`alert/${a}`) ?? []),
        ...Object.keys(draft.html).flatMap((k) => lookPlaceOf(k) ?? []),
        ...(place ? [place] : []),
      ]
        .filter((p) => p.kind !== "type" && (has(p) || lookPlaceKey(p) === key))
        .map((p) => [lookPlaceKey(p), p] as const),
    ).values(),
  ];
  const parts = changedParts(draft, saved);
  /** A kind of widget has a dot for its HTML; the part it shares its style with, for that. */
  const changedAt = (to: EditorAt): boolean => {
    if (to === "files") return filesChanged(draft, saved);
    if (to === "tags") return parts.includes("tags");
    return desk.changedKeys.includes(lookPlaceKey(to)) || (to.kind === "type" && parts.includes(partOfKind(to.type)));
  };
  const groups = [
    ...navGroups(widgets, alerts, listed),
    { heading: "This theme", items: [{ at: "files", icon: "folder", label: "Theme files", ones: [] }] satisfies NavItem[] },
  ];

  const seg = place && (
    <Segmented
      className="te-tabs"
      label="Show"
      options={[{ label: "Style" }, { label: "HTML" }]}
      value={tab === "versions" ? -1 : TABS.indexOf(tab)}
      onChange={(i) => go(place, TABS[i])}
    />
  );

  let body: ReactElement;
  if (at === "files") body = <ThemeFiles theme={theme} draft={draft} change={change} onPart={goPart} offline={offline} />;
  else if (place && (!shown || !mine || (lookPlaceType(place) === "alert" && !alerts) || !placed)) {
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
  } else if (!place || tab === "style" || !shown || !mine) {
    body = (
      <ThemeStyleTab
        desk={desk}
        saved={theme}
        part={place ? partOfKind(lookPlaceType(place)) : "tags"}
        place={place}
        shown={shown}
        widget={widget}
        name={name}
        one={one}
        theme={player}
        filesRoute={themeRoute(theme.id, "files")}
        onPart={goPart}
        parts={partsView}
        onParts={setPartsView}
      />
    );
  } else if (tab === "versions" && mine.look) {
    const versions = {
      look: mine.look,
      name,
      theme: player,
      inUse,
      offline,
      onBack: () => go(place, "html"),
      onPut(number: number, content: LookContent) {
        put(`${name} back to version ${number}`, content, { kind: "version", number });
        go(place, "html");
      },
    };
    body = widget ? <WidgetVersions key={key} {...versions} widget={widget} /> : <AlertVersions key={key} {...versions} place={place} />;
  } else {
    const htmlTab: HtmlTab = { desk, place, shown, name, theme: player, accent: draft.parts[partOfKind(lookPlaceType(place))].accent, offline, edit };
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
    <div ref={root} className="te-ed">
      <div className="te-toolbar" role="toolbar" aria-label="Theme editor">
        <Crumbs trail={studioCrumbs("overlay-themes", { label: "Theme editor" })} />
        {/* The page's title is the theme's name, which is typed here. */}
        <h1 className="te-title" tabIndex={-1}>
          <input
            className="input te-name"
            aria-label="Theme name"
            aria-invalid={problem !== null}
            title={problem ?? undefined}
            value={draft.name}
            maxLength={OWN_THEME_LIMITS.name + 10}
            onChange={(e) => {
              const value = e.currentTarget.value;
              change("the name", (d) => ({ ...d, name: value }), "name");
            }}
          />
        </h1>
        {inUse && (
          <span title="This is the theme on your overlay now">
            <Chip tone="accent" icon="check">
              In use
            </Chip>
          </span>
        )}
        <span className="spacer" />
        {dirty ? (
          <Chip tone="warn" dot>
            Unsaved changes
          </Chip>
        ) : (
          <span className="small muted">
            <Icon name="check" size="sm" /> All changes saved
          </span>
        )}
        <Button label="Undo" icon="reply" iconOnly size="sm" variant="ghost" title="Undo (Ctrl+Z)" disabled={!desk.canUndo} onClick={() => undo(true)} />
        <span className="te-flip">
          <Button label="Redo" icon="reply" iconOnly size="sm" variant="ghost" title="Redo (Ctrl+Y)" disabled={!desk.canRedo} onClick={() => undo(false)} />
        </span>
        {dirty ? (
          <Button label="Cancel" size="sm" onClick={leave} />
        ) : (
          <a className="btn sm" href={THEMES_ROUTE}>
            Close
          </a>
        )}
        <Button
          label="Save"
          icon="save"
          size="sm"
          variant="primary"
          busy={saving}
          disabled={!dirty || saving || offline || desk.stopped !== null}
          title={desk.stopped ?? (inUse ? "Puts it on stream (Ctrl+S)" : "Saves the theme (Ctrl+S)")}
          onClick={() => void desk.save()}
        />
      </div>
      {desk.clash && <ChangedElsewhere what="theme" onShow={() => desk.take(desk.clash!)} onKeep={() => desk.keepMine(desk.clash!)} />}
      <div className="te-cols">
        <ThemeNav groups={groups} at={key} has={has} changed={changedAt} onOpen={go} files={filesWords(draft)} madeFrom={theme.madeFrom} />
        <div className="te-page">
          <div className="te-head">
            <h2>{name}</h2>
            <select
              className="select te-pick"
              aria-label="Widget"
              value={key}
              onChange={(e) => {
                const k = e.currentTarget.value;
                go(k === "tags" || k === "files" ? k : (lookPlaceOf(k) ?? at));
              }}
            >
              {groups.map((group) => (
                <optgroup key={group.heading} label={group.heading}>
                  {group.items.flatMap((item) => [
                    <option key={atKey(item.at)} value={atKey(item.at)}>
                      {item.label}
                    </option>,
                    ...item.ones.map((o) => (
                      <option key={lookPlaceKey(o.place)} value={lookPlaceKey(o.place)}>
                        {placeName(o.place, o.name)}
                      </option>
                    )),
                  ])}
                </optgroup>
              ))}
            </select>
            {seg}
            <span className="spacer" />
            {place && (
              <MenuButton
                label={`More for ${name}`}
                className="te-more"
                trigger={<Button label="More" icon="more" size="sm" variant="ghost" disabled={offline || !mine} />}
                items={more}
              />
            )}
          </div>
          {body}
        </div>
      </div>
      <Measurer desk={desk} widgets={widgets} theme={player} skip={tab === "html" && !saving ? key : null} />
      {starting && place && (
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
      {file && place && (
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
      {exportDialog}
    </div>
  );
}

// ---------------------------------------------------------------- the list

function ThemeNav({
  groups,
  at,
  has,
  changed,
  onOpen,
  files,
  madeFrom,
}: {
  groups: readonly { readonly heading: string; readonly items: readonly NavItem[] }[];
  at: string;
  has: (place: LookPlace) => boolean;
  changed: (at: EditorAt) => boolean;
  onOpen: (at: EditorAt) => void;
  /** "1 picture, 1 font". */
  files: string;
  madeFrom: string | null;
}): ReactElement {
  const row = (to: EditorAt, label: string, inside: ReactElement | null, one = false): ReactElement => {
    const key = atKey(to);
    const on = key === at;
    return (
      <button
        key={key}
        type="button"
        className={["te-item", one && "is-one", on && "on"].filter(Boolean).join(" ")}
        aria-current={on ? "page" : undefined}
        tabIndex={on ? 0 : -1}
        onClick={() => onOpen(to)}
      >
        {inside}
        <span className="grow t" {...(one ? { translate: "no" } : {})}>
          {label}
          {to === "files" && <span className="s">{files}</span>}
        </span>
        {typeof to !== "string" && has(to) && (
          <span className="te-own" title={one ? "Has HTML of its own" : "Has its own HTML in this theme"}>
            HTML
          </span>
        )}
        {changed(to) && <span className="te-dirty" role="img" aria-label="Changed since you last saved" title="Changed since you last saved" />}
      </button>
    );
  };
  return (
    <nav className="te-nav" aria-label="Parts and widgets" onKeyDown={listKeys}>
      {groups.map((group) => (
        <div key={group.heading} role="group" aria-label={group.heading}>
          <h3 className="ovs-cap" aria-hidden="true">
            {group.heading}
          </h3>
          {group.items.flatMap((item) => [
            row(item.at, item.label, <Icon name={item.icon} size="sm" />),
            ...item.ones.map((o) => row(o.place, o.name, null, true)),
          ])}
        </div>
      ))}
      <p className="small dim te-made">{madeFrom === null ? "Started from scratch." : `Made from ${madeFrom}. ${madeFrom} itself stays as it is.`}</p>
    </nav>
  );
}

/** Arrow keys move through the list, Home and End to its ends. */
function listKeys(event: ReactKeyboardEvent<HTMLElement>): void {
  const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(".te-item"));
  const from = items.indexOf(document.activeElement as HTMLElement);
  const last = items.length - 1;
  const to = { ArrowDown: Math.min(from + 1, last), ArrowUp: Math.max(from - 1, 0), Home: 0, End: last }[event.key];
  if (from < 0 || to === undefined) return;
  event.preventDefault();
  items[to]!.focus();
  items[to]!.click();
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
