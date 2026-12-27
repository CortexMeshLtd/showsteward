/**
 * MV-07: redemptions waiting (Done, or Refund, which asks), and the rewards ShowSteward made (pause at once, change,
 * make one). Made elsewhere: listed, never changed. MV-09: the same rewards from the copy, held for the next start.
 */
import type { ModReward } from "@showsteward/protocol/modview";
import { button, h, icon, input, toggle, type Child } from "../dom.js";
import { cancel, empty, panel, seg } from "../parts.js";
import type { Screen } from "../screen.js";
import type { Ctl } from "../types.js";
import { ago, num, plural } from "../words.js";
import { copyBanner, holdNote, isOffline, saveOrHold, waitingChip } from "./games.js";

type Reward = ModReward & { id: string; version: number; managed?: boolean };

function rewardsOf(ctl: Ctl): Reward[] {
  if (isOffline(ctl)) return (ctl.m.offline.copy?.rewards ?? []).map((reward) => ({ ...reward, managed: true }));
  return ctl.m.views.rewards?.rewards ?? [];
}

const mayMark = (ctl: Ctl): boolean => !isOffline(ctl) && ctl.m.ticks.has("rewards.redemptions");
const mayChange = (ctl: Ctl): boolean => ctl.m.ticks.has("rewards.change");

function rewardIcon(reward: { title: string; userInput: boolean }): string {
  const title = reward.title.toLowerCase();
  if (title.includes("song") || title.includes("music")) return "music";
  if (title.includes("wheel") || title.includes("spin")) return "repeat";
  if (title.includes("emote")) return "smile";
  return "award";
}

function cooldownWords(seconds: number | null): string | null {
  if (seconds === null) return null;
  return seconds % 3600 === 0 ? `every ${plural(seconds / 3600, "hour", "hours")}` : `every ${Math.round(seconds / 60)} min`;
}

function rewardLine(reward: Reward): string {
  if (reward.managed === false) return "Made outside ShowSteward: can't be changed here";
  const parts = [num(reward.cost)];
  const wait = cooldownWords(reward.cooldownSeconds);
  if (wait) parts.push(wait);
  // As MV-07 draws it: the cost, the wait, paused. Whether it asks for text is in its editor.
  if (reward.paused) parts.push("paused");
  return parts.join(" · ");
}

// ---------------------------------------------------------------- waiting

function waitingList(ctl: Ctl): Child {
  const view = ctl.m.views.rewards;
  if (!view) return empty("Getting the redemptions…");
  if (view.waiting.length === 0) return empty("Nothing waiting. Redemptions to check show here.");
  const rewards = new Map(view.rewards.map((reward) => [reward.id, reward]));
  return view.waiting.map((each) => {
    const reward = rewards.get(each.rewardId);
    const markable = reward?.managed === true;
    const glyph = icon(rewardIcon({ title: each.reward, userInput: each.input !== "" }));
    glyph.style.setProperty("color", markable ? "var(--accent)" : "var(--text-3)");
    return h(
      "div",
      "rdm",
      glyph,
      h(
        "div",
        "grow",
        h("b", null, each.reward),
        " ",
        h("span", "small muted", `· ${num(each.cost)}`),
        h("div", "small", each.input === "" ? each.viewer.name : `${each.viewer.name}: "${each.input}"`),
        h("div", "small dim", markable ? ago(each.at, ctl.m.now) : "Made outside ShowSteward: Twitch doesn't let it be marked here"),
      ),
      markable && mayMark(ctl)
        ? h(
            "div",
            "acts",
            button("sm primary", "Done", () => void ctl.act({ type: "rewards.resolve", redemptionId: each.redemptionId, rewardId: each.rewardId, done: true })),
            button("sm", "Refund", () => ctl.setUi("rewards.refund", each.redemptionId)),
          )
        : null,
    );
  });
}

function refundCard(ctl: Ctl): Child {
  const id = ctl.ui<string | null>("rewards.refund", null);
  const each = id === null ? undefined : ctl.m.views.rewards?.waiting.find((one) => one.redemptionId === id);
  if (!each) return null;
  return h(
    "div",
    { class: "card col", style: { gap: "10px" }, attrs: { role: "alertdialog", "aria-label": "Refund" } },
    h("b", null, `Refund ${each.viewer.name}'s ${each.reward}?`),
    h("span", "small muted", `Their ${num(each.cost)} points go back to them. This can't be undone.`),
    h(
      "div",
      { class: "row", style: { gap: "8px" } },
      button("grow", "Refund", () => {
        ctl.setUi("rewards.refund", null);
        void ctl.act({ type: "rewards.resolve", redemptionId: each.redemptionId, rewardId: each.rewardId, done: false });
      }),
      button("ghost grow", "Cancel", () => ctl.setUi("rewards.refund", null)),
    ),
  );
}

// ---------------------------------------------------------------- rewards

function setPaused(ctl: Ctl, reward: Reward, paused: boolean): void {
  void saveOrHold(ctl, { type: "rewards.setPaused", rewardId: reward.id, paused });
}

function rewardList(ctl: Ctl): Child {
  const rewards = rewardsOf(ctl);
  if (rewards.length === 0) return empty(isOffline(ctl) ? "Your copy has no rewards ShowSteward made." : "No channel rewards yet.");
  return h(
    "div",
    "list",
    rewards.map((reward) => {
      const managed = reward.managed !== false;
      return h(
        "div",
        { class: "item", style: { opacity: managed ? null : ".6" } },
        icon(managed ? rewardIcon(reward) : "lock", "sm"),
        h("div", "grow", h("div", "t", reward.title), h("div", "s", rewardLine(reward))),
        waitingChip(ctl, reward.title),
        managed && mayChange(ctl) ? button("ghost sm", "Change", () => editReward(ctl, reward)) : null,
        managed && mayChange(ctl)
          ? toggle(!reward.paused, reward.paused ? `${reward.title}: paused` : `${reward.title}: on`, (on) => setPaused(ctl, reward, !on))
          : null,
      );
    }),
  );
}

/** Change a reward, or make one (a Trusted mod). */
function editReward(ctl: Ctl, reward: Reward | null): void {
  const id = reward?.id ?? "new";
  const k = (name: string): string => `rewards.${id}.${name}`;
  const start = reward ?? { title: "", cost: 100, prompt: "", userInput: false, paused: false, enabled: true, cooldownSeconds: null };
  ctl.openSheet("reward", () => {
    const title = ctl.draft(k("title"), start.title).trim();
    const cost = Number(ctl.draft(k("cost"), String(start.cost)).replace(/[ ,]/g, ""));
    const waitTyped = ctl.draft(k("wait"), start.cooldownSeconds === null ? "" : String(Math.round(start.cooldownSeconds / 60))).trim();
    const wait = waitTyped === "" ? null : Number(waitTyped);
    const userInput = ctl.draft(k("input"), start.userInput ? "1" : "0") === "1";
    const validCost = Number.isSafeInteger(cost) && cost >= 1 && cost <= 1_000_000_000;
    const validWait = wait === null || (Number.isSafeInteger(wait) && wait >= 1 && wait <= 7 * 24 * 60);
    const valid = title !== "" && title.length <= 45 && validCost && validWait;
    const field = (name: string, label: string, value: string, extra: { max?: number; type?: string; placeholder?: string } = {}): HTMLElement =>
      h(
        "div",
        { class: "col", style: { gap: "6px" } },
        h("span", "label", label),
        input({
          key: k(name),
          value: ctl.draft(k(name), value),
          label,
          ...extra,
          onInput: (typed) => {
            ctl.setDraft(k(name), typed);
            ctl.redraw();
          },
        }),
      );
    return [
      h("h3", null, reward ? `Change ${reward.title}` : "New reward"),
      holdNote(ctl, "this reward"),
      field("title", "Name", start.title, { max: 45 }),
      field("cost", "Cost (channel points)", String(start.cost), { type: "number" }),
      field("prompt", "What it says to viewers (optional)", start.prompt, { max: 200 }),
      h(
        "div",
        "setting",
        h("div", "grow", h("b", null, "Viewers type something"), h("span", null, "Such as which song they'd like")),
        toggle(userInput, "Viewers type something", (on) => {
          ctl.setDraft(k("input"), on ? "1" : "0");
          ctl.redraw();
        }),
      ),
      field(
        "wait",
        "Wait between redemptions, in minutes (leave empty for none)",
        start.cooldownSeconds === null ? "" : String(Math.round(start.cooldownSeconds / 60)),
        { type: "number" },
      ),
      h("p", null, `What it sets going is ${ctl.m.channel ?? ""}'s, in ShowSteward.`),
      button(
        "primary",
        isOffline(ctl) ? "Save for later" : reward ? "Save" : "Make it",
        valid
          ? () => {
              const saved: ModReward = {
                ...(reward ? { id: reward.id } : {}),
                title,
                cost,
                prompt: ctl.draft(k("prompt"), start.prompt).trim().slice(0, 200),
                userInput,
                paused: start.paused,
                enabled: start.enabled,
                cooldownSeconds: wait === null ? null : Math.max(60, wait * 60),
              };
              void saveOrHold(ctl, { type: "rewards.save", reward: saved, base: reward ? reward.version : null }).then((ok) => {
                if (!ok) return;
                ctl.dropDrafts(`rewards.${id}.`);
                ctl.closeSheet();
              });
            }
          : null,
      ),
      cancel(ctl),
    ];
  });
}

const newRewardButton = (ctl: Ctl): Child => (mayChange(ctl) ? button("", [icon("plus", "sm"), " New reward"], () => editReward(ctl, null)) : null);

export const rewardsScreen: Screen = {
  top(ctl) {
    const waiting = ctl.m.views.rewards?.waiting.length ?? 0;
    const tab = rewardsTab(ctl);
    return {
      title: "Channel rewards",
      sub: isOffline(ctl)
        ? "Prepare changes"
        : tab === "waiting"
          ? plural(waiting, "redemption waiting", "redemptions waiting")
          : plural(rewardsOf(ctl).length, "reward", "rewards"),
      live: !isOffline(ctl),
    };
  },
  body(ctl) {
    const offline = isOffline(ctl);
    const waiting = ctl.m.views.rewards?.waiting.length ?? 0;
    if (ctl.m.phone) {
      const tab = rewardsTab(ctl);
      const both = !offline && ctl.m.ticks.has("rewards.redemptions") && mayChange(ctl);
      return [
        both
          ? seg({
              key: "rewards.seg",
              value: tab,
              choices: [
                { value: "waiting", label: `Waiting · ${num(waiting)}` },
                { value: "rewards", label: "Rewards" },
              ],
              onPick: (value) => ctl.setUi("rewards.tab", value),
            })
          : null,
        tab === "waiting"
          ? [panel(null, waitingList(ctl), { flush: true }), refundCard(ctl)]
          : [
              panel(null, rewardList(ctl), { flush: true }),
              newRewardButton(ctl),
              h(
                "p",
                { class: "small dim", style: { margin: "0" } },
                offline ? "A switch holds a pause or resume for the next start." : "A switch pauses or resumes a reward on Twitch at once.",
              ),
            ],
      ];
    }
    return [
      copyBanner(ctl),
      h("div", "row", h("h1", "grow", "Channel rewards"), newRewardButton(ctl)),
      h(
        "div",
        "g2c",
        !offline && ctl.m.ticks.has("rewards.redemptions")
          ? h(
              "div",
              "col",
              panel(h("h3", null, "Waiting"), waitingList(ctl), { flush: true, head: waiting > 0 ? h("span", "chip accent", String(waiting)) : null }),
              refundCard(ctl),
            )
          : null,
        mayChange(ctl) || offline ? panel("Rewards", rewardList(ctl), { flush: true }) : null,
      ),
    ];
  },
};

function rewardsTab(ctl: Ctl): "waiting" | "rewards" {
  if (isOffline(ctl) || !ctl.m.ticks.has("rewards.redemptions")) return "rewards";
  if (!mayChange(ctl)) return "waiting";
  return ctl.ui<"waiting" | "rewards">("rewards.tab", "waiting");
}
