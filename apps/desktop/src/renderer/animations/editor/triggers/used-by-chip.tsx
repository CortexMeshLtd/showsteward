/**
 * S-A05's "Used by: Follow alert" chip in the editor's header: it opens a menu with every alert,
 * command, reward and rule that plays the animation, each opening where it is changed, and "Change
 * what plays this…", which opens S-A11 (the chip's title in the mock-up). The uses come from
 * `rules.animationUsage`, so they have ids to link to.
 */
import { useCallback, useEffect, useRef, useState, type ReactElement } from "react";
import type { AnimationUsage } from "@showsteward/protocol";
import { Icon, type IconName } from "@showsteward/ui";
import { usedByChip } from "../editor-format.js";
import { EditorMenu, type EditorMenuItem } from "../editor-ui.js";
import type { EditorApi } from "../use-editor.js";
import { usageHref, usageName } from "./triggers-format.js";
import { openUse } from "./use-screen.js";

type Use = AnimationUsage["uses"][number];

const WHERE: Readonly<Record<Use["where"], { icon: IconName; hint: string }>> = {
  alert: { icon: "bell", hint: "Alert" },
  command: { icon: "command", hint: "Command" },
  reward: { icon: "award", hint: "Reward" },
  timer: { icon: "clock", hint: "Timed message" },
  rule: { icon: "zap", hint: "Rule" },
};

export function UsedByChip({ editor }: { editor: EditorApi }): ReactElement {
  const [open, setOpen] = useState(false);
  const [uses, setUses] = useState<Use[] | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const { bridge, id } = editor;
  const usedBy = editor.entry?.usedBy;

  const load = useCallback(() => {
    void bridge.request("rules.animationUsage", { animation: id }).then(
      (usage) => setUses(usage.uses.filter((u) => u.animation === id)),
      () => setUses(null),
    );
  }, [bridge, id]);
  // Again whenever the library's "Used by" changes.
  useEffect(load, [load, usedBy]);

  const go = (href: string): void => {
    location.hash = href; // The leave guard saves first.
  };
  const items: EditorMenuItem[] = [
    ...(uses ?? []).map((u) => ({ label: usageName(u), icon: WHERE[u.where].icon, hint: WHERE[u.where].hint, onSelect: () => go(usageHref(u)) })),
    {
      label: uses && uses.length > 0 ? "Change what plays this…" : "Choose what plays this…",
      icon: "edit" as const,
      divider: !!uses && uses.length > 0,
      onSelect: () => openUse(id),
    },
  ];

  return (
    <span className="ed-used-wrap">
      <button
        ref={button}
        type="button"
        className="chip ed-used"
        title="Change what plays this"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          if (!open) load();
          setOpen(!open);
        }}
      >
        <Icon name="bell" size="sm" /> {usedByChip(editor.entry)}
      </button>
      {open && (
        <EditorMenu
          label="Used by"
          heading={uses && uses.length > 0 ? "Plays for" : undefined}
          className="ed-used-menu"
          opener={() => button.current}
          align="left"
          items={items}
          onClose={(focus) => {
            setOpen(false);
            if (focus) button.current?.focus();
          }}
        />
      )}
    </span>
  );
}
