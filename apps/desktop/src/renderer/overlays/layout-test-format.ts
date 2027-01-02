/**
 * "Test" on Overlay layouts (S-O02, decision 93), pure so it is tested alone: the samples that can be sent to the overlay in
 * OBS, and the words of the question before one is sent and of the message after. It goes to the layout showing in OBS now,
 * which needn't be the one being edited, and may have nothing to play it on.
 */
import type { AlertSample, AlertTypeKey, AnimationPlayTag, AppContract, MethodResult, PlayerLayout } from "@showsteward/protocol";
import type { IconName } from "@showsteward/ui";

export interface ChatSample {
  name: string;
  text: string;
  badges?: ("moderator" | "subscriber" | "vip" | "broadcaster")[];
}

/** "Chat burst": a run of quick lines. */
export const CHAT_BURST: readonly ChatSample[] = [
  { name: "quietlurker22", text: "let's goooo 🎉" },
  { name: "tin_can_tom", text: "HYPE", badges: ["subscriber"] },
  { name: "teacup_dragon", text: "Kreygasm Kreygasm Kreygasm" },
  { name: "alexplays", text: "what a save", badges: ["vip"] },
  { name: "quiet_harbour", text: "no way" },
];

/** The name tag sample (O-05): a command reaction on the effects stage, naming who used it. */
export const NAME_TAG: { animation: string; tag: AnimationPlayTag } = { animation: "hype-burst", tag: { kind: "command", name: "tin_can_tom", what: "!hype" } };

export type SampleId = "follow" | "sub" | "gift" | "cheer" | "raid" | "donation" | "long" | "burst" | "counter" | "name-tag";

export interface Sample {
  id: SampleId;
  label: string;
  icon: IconName;
  /** An alert sample: which alert types to play (the first the streamer has), with these words. */
  alert?: { types: readonly AlertTypeKey[]; sample: Record<string, string | number> };
}

/** What Test sends, in its order: an alert of each kind, a name too long to fit, a run of chat, a counter change and a name tag. */
export const SAMPLES: readonly Sample[] = [
  { id: "follow", label: "Follow", icon: "heart", alert: { types: ["follow"], sample: { user: "mossy_owl" } } },
  {
    id: "sub",
    label: "Sub",
    icon: "star",
    alert: { types: ["resub", "subscription"], sample: { user: "Rookwood", months: 7, tier: 1, message: "seven months of cosy builds" } },
  },
  { id: "gift", label: "Gift ×5", icon: "gift", alert: { types: ["gift"], sample: { user: "alexplays", amount: 5, tier: 1 } } },
  { id: "cheer", label: "Cheer 500", icon: "zap", alert: { types: ["cheer"], sample: { user: "tin_can_tom", amount: 500, message: "for the creeper fund" } } },
  { id: "raid", label: "Raid 42", icon: "send", alert: { types: ["raid"], sample: { user: "BlockByBlockBea", viewers: 42 } } },
  {
    id: "donation",
    label: "Donation £5",
    icon: "dollar",
    alert: { types: ["donation"], sample: { user: "DeeDeeBricks", amount: 5, currency: "GBP", message: "for the nether fund" } },
  },
  { id: "long", label: "Long name", icon: "type", alert: { types: ["follow"], sample: { user: "xX_TheLegendaryCreeperWhisperer_2009_Xx" } } },
  { id: "burst", label: "Chat burst", icon: "chat" },
  { id: "counter", label: "Counter +1", icon: "plus" },
  { id: "name-tag", label: "Name tag", icon: "command" },
];

/** A counter as it is here (CounterView, S-27). */
export interface TestCounter {
  id: string;
  name: string;
  value: number;
}

/** The counter "Counter +1" changes: the first in the layout that still exists. Null when there is none. */
export function counterTarget<C extends TestCounter>(layout: Pick<PlayerLayout, "widgets">, counters: readonly C[] | null): C | null {
  for (const w of layout.widgets) {
    const counter = w.type === "counter" && counters?.find((c) => c.id === w.props.counter);
    if (counter) return counter;
  }
  return null;
}

const shows = (layout: PlayerLayout, has: (w: PlayerLayout["widgets"][number]) => boolean): boolean => layout.widgets.some((w) => w.visible && has(w));

/** What a sample plays on that this layout does not have or has hidden ("no Alerts element"); null when it would show. */
export function missingFor(sample: Sample, layout: PlayerLayout): string | null {
  if (sample.alert) return shows(layout, (w) => w.type === "animation-stage" && w.props.lane !== "effects") ? null : "no Alerts element";
  if (sample.id === "burst") return shows(layout, (w) => w.type === "chat" || w.type === "emote-wall") ? null : "no chat";
  if (sample.id === "name-tag") return shows(layout, (w) => w.type === "animation-stage" && w.props.lane === "effects") ? null : "its effects hidden";
  return null;
}

/**
 * What the question before a test says it will do. `on`: the layout showing in OBS now; null when that is not known. "Counter
 * +1" really changes `counter` (counterTarget), as its + on the Counters page would.
 */
export function sendWords(
  sample: Sample,
  counter: TestCounter | null = null,
  on: { name: string; layout: PlayerLayout } | null = null,
  /** The scene on air and the source it plays through (layout-obs-format.ts testTarget); null when not known. */
  target: { scene: string; source: string; shared: boolean } | null = null,
): string {
  if (sample.id === "counter" && counter) {
    const unseen =
      on && !shows(on.layout, (w) => w.type === "counter" && w.props.counter === counter.id)
        ? ` ${on.name}, the layout showing in OBS now, doesn't show it, so you won't see it change there.`
        : "";
    return `This really adds one to "${counter.name}" (now ${counter.value.toLocaleString("en-GB")}): the count goes up in OBS and everywhere it shows, such as its chat command.${unseen} You can take it back from the message afterwards. Nothing is sent to Twitch.`;
  }
  const missing = on && missingFor(sample, on.layout);
  if (on && missing)
    return `This test will not show in OBS: ${on.name}, the layout showing there now, has ${missing}. Switch to a scene with another layout first. Nothing is sent to Twitch.`;
  // Decision record 61: it plays only in the scene on air, through the source of that scene's layout.
  const where = target ? `in the scene on air, ${target.scene},` : "in the scene on air,";
  const via = !target ? "its layout's source" : target.shared ? `the "${target.source}" source` : `its layout's source, "${target.source}"`;
  const what =
    sample.id === "burst"
      ? `The sample chat lines show in the chat ${where} through ${via}, so you can check them in OBS.`
      : sample.id === "name-tag"
        ? `The sample command reaction and its name tag play ${where} through ${via}, with its sound, so you can check them in OBS.`
        : `The sample plays ${where} through ${via}, with its sound, so you can check it in OBS.`;
  return `${what} If you are live, viewers will see and hear it. Nothing is sent to Twitch.`;
}

export interface TestToast {
  kind: "done" | "warning";
  title: string;
  text?: string;
}

/** The toast after a send: how many overlay pages got it. */
export function sentToast(pages: number): TestToast {
  if (pages === 0)
    return {
      kind: "warning",
      title: "No overlay page is open",
      text: "Nothing showed: OBS is not showing an overlay in the scene on air right now. Give that scene a layout, or open OBS, then try again.",
    };
  return { kind: "done", title: "Test sent. Look at the preview in OBS." };
}

export type AlertTestResult = MethodResult<AppContract, "alerts.test">;
/** "alerts.test", with what it is asked for here. */
export type AskAlertTest = (params: { id: string; sample?: AlertSample; onlyIfOpen?: true }) => Promise<AlertTestResult>;

/**
 * Sends an alert, and gives the toast after it. It asks for an open overlay page, as the chat lines and the name tag do: with
 * none, nothing is sent, so nothing is said to have been, and nothing comes up later when OBS opens.
 */
export async function sendAlert(ask: AskAlertTest, id: string, sample?: AlertSample): Promise<TestToast> {
  const result = await ask({ id, sample, onlyIfOpen: true });
  if (result.noPage) return sentToast(0);
  if (result.played.length > 0) return sentToast(1);
  return { kind: "warning", title: "The test did not play", text: result.skipped[0]?.reason ?? result.message };
}
