/**
 * S-A10's font menu: looks like the mock-up's select ("Bungee", "Segoe UI (this computer)",
 * "BlockyCraft (mine)"), and opens a list of every font, each name in its own face, in three groups:
 * built in, on this computer, and the streamer's own, with "Add a font…" at the end.
 *
 * Keyboard: the button opens it (Enter, Space or Down); typing filters; Up and Down move; Home and
 * End; Enter chooses; Escape or Tab closes and focus goes back to the button.
 */
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactElement } from "react";
import { Icon } from "@showsteward/ui";
import { faceFamily, loadFace, systemChoice, type FontLists } from "./text-fonts.js";
import type { FontChoice } from "./text-model.js";

const GROUP_WORDS: Readonly<Record<FontChoice["group"], { heading: string; suffix: string }>> = {
  "built-in": { heading: "Built in", suffix: "" },
  system: {
    heading: "On this computer · not packed into exports",
    suffix: " (this computer)",
  },
  mine: { heading: "Yours · from your media library", suffix: " (mine)" },
};

/** "Segoe UI (this computer)": what the closed menu shows. */
export const choiceLabel = (choice: FontChoice): string => `${choice.label}${GROUP_WORDS[choice.group].suffix}`;

export interface FontPickerProps {
  labelId: string;
  lists: FontLists;
  value: FontChoice;
  disabled?: boolean;
  onChange: (choice: FontChoice) => void;
}

export function FontPicker({ labelId, lists, value, disabled, onChange }: FontPickerProps): ReactElement {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  // By its key, not its place: the PC's fonts can arrive while the list is open and move the rest down.
  const [activeKey, setActiveKey] = useState<string | null>(null);
  // Opens upwards when the room below is short, and the list keeps inside the window.
  const [place, setPlace] = useState({ up: false, listMax: 280 });
  const box = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const base = useId();
  const listId = `${base}-list`;
  const buttonId = `${base}-button`;

  useEffect(() => loadFace(value.face), [value.face]);

  const system = useMemo(() => (lists.system.kind === "ready" ? lists.system.families.map(systemChoice) : []), [lists.system]);
  const groups = useMemo(() => {
    const q = search.trim().toLowerCase();
    const match = (c: FontChoice) => q === "" || c.label.toLowerCase().includes(q);
    return [
      { group: "built-in" as const, items: lists.builtIn.filter(match) },
      { group: "system" as const, items: system.filter(match) },
      { group: "mine" as const, items: (lists.mine ?? []).filter(match) },
    ];
  }, [lists.builtIn, lists.mine, system, search]);
  const flat = groups.flatMap((g) => g.items);
  const active = Math.max(
    0,
    flat.findIndex((c) => c.key === activeKey),
  );
  const setActive = (i: number): void => setActiveKey(flat[i]?.key ?? null);

  useEffect(() => {
    if (!open) return;
    for (const c of [...lists.builtIn, ...(lists.mine ?? [])]) loadFace(c.face);
  }, [open, lists.builtIn, lists.mine]);

  useLayoutEffect(() => {
    if (!open) return;
    const rect = trigger.current?.getBoundingClientRect();
    // The pane scrolls, so the menu must fit inside it, not just inside the window.
    const frame = trigger.current?.closest(".pane-b")?.getBoundingClientRect() ?? { top: 0, bottom: window.innerHeight };
    if (rect) {
      const below = frame.bottom - rect.bottom - 12;
      const above = rect.top - frame.top - 12;
      const up = below < 420 && above > below;
      setPlace({ up, listMax: Math.max(120, Math.min(280, (up ? above : below) - 140)) });
    }
    input.current?.focus();
    setActiveKey(value.key);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when it opens: the active option then follows the keys
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    list.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: Event): void => {
      if (!box.current?.contains(event.target as Node)) {
        setOpen(false);
        setSearch("");
      }
    };
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, [open]);

  const show = (): void => {
    if (disabled) return;
    // Opening is a click or key press: a browser that asks for one before listing fonts gets it here.
    if (lists.system.kind === "unavailable") lists.askSystem();
    setSearch("");
    setOpen(true);
  };
  const close = (focus: boolean): void => {
    setOpen(false);
    setSearch("");
    if (focus) trigger.current?.focus();
  };
  const choose = (choice: FontChoice | undefined): void => {
    if (!choice) return;
    onChange(choice);
    close(true);
  };
  const addFont = async (): Promise<void> => {
    const added = await lists.add();
    if (added) choose(added);
  };

  const onTriggerKey = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      show();
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const last = flat.length - 1;
    const moves: Record<string, number> = {
      ArrowDown: active + 1,
      ArrowUp: active - 1,
      Home: 0,
      End: last,
      PageDown: active + 8,
      PageUp: active - 8,
    };
    if (event.key in moves && (event.target === input.current || event.key.startsWith("Arrow") || event.key.startsWith("Page"))) {
      if ((event.key === "Home" || event.key === "End") && event.target === input.current && search !== "") return;
      event.preventDefault();
      setActive(Math.max(0, Math.min(last, moves[event.key]!)));
    } else if (event.key === "Enter" && event.target === input.current) {
      event.preventDefault();
      choose(flat[active]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    } else if (event.key === "Tab" && !event.shiftKey && event.target !== input.current) {
      close(false);
    }
  };

  const optionId = (i: number) => `${base}-o${i}`;
  let index = -1;
  return (
    <div className="tx-font" ref={box}>
      <button
        ref={trigger}
        id={buttonId}
        type="button"
        className="select tx-font-btn"
        aria-haspopup="listbox"
        aria-expanded={open ? "true" : "false"}
        aria-labelledby={`${labelId} ${buttonId}`}
        disabled={disabled}
        style={{ fontFamily: faceFamily(value.face) }}
        title={value.fileName}
        onClick={() => (open ? close(false) : show())}
        onKeyDown={onTriggerKey}
      >
        <span className="truncate">{choiceLabel(value)}</span>
      </button>
      {open && (
        <div className={place.up ? "pop tx-pop tx-font-pop up" : "pop tx-pop tx-font-pop"} role="dialog" aria-label="Choose a font" onKeyDown={onKeyDown}>
          <div className="tx-font-search">
            <Icon name="search" size="sm" />
            <input
              ref={input}
              className="input"
              placeholder="Find a font"
              role="combobox"
              aria-label="Find a font"
              aria-expanded="true"
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={flat.length > 0 ? optionId(active) : undefined}
              value={search}
              onChange={(e) => {
                setSearch(e.currentTarget.value);
                setActiveKey(null);
              }}
            />
          </div>
          <div ref={list} id={listId} className="tx-font-list" style={{ maxHeight: place.listMax }} role="listbox" aria-label="Fonts">
            {groups.map(({ group, items }) => {
              const headingId = `${base}-${group}`;
              const note =
                group === "system" && lists.system.kind !== "ready"
                  ? lists.system.kind === "loading"
                    ? "Reading the fonts on this computer…"
                    : lists.system.reason
                  : group === "mine" && lists.mine !== null && lists.mine.length === 0 && search === ""
                    ? "No fonts of your own yet. Add a TTF, OTF or WOFF2 file below."
                    : items.length === 0 && search !== ""
                      ? "None match."
                      : null;
              return (
                <div key={group} role="group" aria-labelledby={headingId}>
                  <div id={headingId} className="tx-font-h" role="presentation">
                    {GROUP_WORDS[group].heading}
                  </div>
                  {note && <div className="small dim tx-font-note">{note}</div>}
                  {items.map((choice) => {
                    index++;
                    const i = index;
                    return (
                      <div
                        key={choice.key}
                        id={optionId(i)}
                        data-index={i}
                        role="option"
                        aria-selected={choice.key === value.key ? "true" : "false"}
                        className={["tx-font-opt", i === active && "active", choice.key === value.key && "on"].filter(Boolean).join(" ")}
                        style={{ fontFamily: faceFamily(choice.face) }}
                        title={choice.fileName}
                        onPointerMove={() => setActive(i)}
                        onClick={() => choose(choice)}
                      >
                        <span className="grow truncate">{choice.label}</span>
                        {choice.key === value.key && <Icon name="check" size="sm" />}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
          {lists.notes.length > 0 && (
            <div role="status" className="col small tx-font-notes">
              {lists.notes.map((n, i) => (
                <span key={i}>{n}</span>
              ))}
            </div>
          )}
          <div className="row tx-font-foot">
            <button type="button" className="btn sm" disabled={lists.adding} onClick={() => void addFont()}>
              <Icon name="upload" size="sm" /> {lists.adding ? "Adding…" : "Add a font…"}
            </button>
            <span className="small dim">TTF, OTF or WOFF2.</span>
          </div>
        </div>
      )}
    </div>
  );
}
