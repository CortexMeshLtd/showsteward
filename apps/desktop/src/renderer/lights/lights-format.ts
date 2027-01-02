/**
 * The words of S-53 Philips Hue lights and S-54 Home Assistant, and of their cards on S-06 Integrations, that
 * depend on the state: kept apart from the pages so they are tested alone (decision record 63).
 */
import type { HA_ACTION } from "@showsteward/protocol";
import {
  actionChildren,
  HUE_ACTION,
  lowerFirst,
  type ActionNode,
  type HaCheckResult,
  type HaHealth,
  type HueHealth,
  type HaState,
  type HueState,
  type RuleView,
} from "@showsteward/protocol";
import { ruleRoute } from "../rules/rule-routes.js";
import { haStepLine, hueStepLine } from "../rules/lights-words.js";
import { dateLocale } from "../language.js";

/** The two pages, under Integrations. */
export const HUE_ROUTE = "#integrations/hue";
export const HA_ROUTE = "#integrations/home-assistant";
export const isHueRoute = (hash: string): boolean => hash === HUE_ROUTE || hash.startsWith(`${HUE_ROUTE}/`);
export const isHaRoute = (hash: string): boolean => hash === HA_ROUTE || hash.startsWith(`${HA_ROUTE}/`);

const plural = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;

/** "22 December", with the year when it isn't this year's. */
export function dayWords(at: number, now: number): string {
  const when = new Date(at);
  const sameYear = when.getFullYear() === new Date(now).getFullYear();
  return when.toLocaleDateString(dateLocale(), sameYear ? { day: "numeric", month: "long" } : { day: "numeric", month: "long", year: "numeric" });
}

// ---------------------------------------------------------------- Philips Hue lights

/** `Hue Bridge “Upstairs”`. */
export const bridgeTitle = (name: string): string => (name.trim() ? `Hue Bridge “${name.trim()}”` : "Hue Bridge");

/** "192.168.1.40 on your home network · paired on 22 December". */
export function bridgeLine(bridge: NonNullable<HueState["bridge"]>, now: number): string {
  return `${bridge.address} on your home network · paired on ${dayWords(bridge.pairedAt, now)}`;
}

/** "Found 2 bridges on your home network:". */
export const foundHeading = (n: number): string => `Found ${plural(n, "bridge")} on your home network:`;

/** The ring while the bridge waits for its button: "0:24", spoken "24 seconds left". */
export function countdown(endsAt: number, now: number): { text: string; label: string; left: number } {
  const left = Math.max(0, Math.ceil((endsAt - now) / 1000));
  return { text: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`, label: `${plural(left, "second")} left`, left };
}

type Group = { name: string; lights: readonly string[] };

/** "Office (4 lights), Living room (5), Hallway (2)": the first says what the number is. Long lists end "and 3 more". */
export function groupsLine(groups: readonly Group[], none: string, shown = 4): string {
  if (groups.length === 0) return none;
  const named = groups.slice(0, shown).map((g, i) => `${g.name} (${i === 0 ? plural(g.lights.length, "light") : g.lights.length})`);
  const more = groups.length - named.length;
  return more > 0 ? `${named.join(", ")} and ${more} more` : named.join(", ");
}

/** The room and zone choices of "Try your lights": rooms, then zones as "Desk (zone)". */
export function tryChoices(lists: HueState["lists"]): { value: string; label: string; kind: "room" | "zone"; id: string; name: string }[] {
  if (!lists) return [];
  return [
    ...lists.rooms.map((r) => ({ value: `room:${r.id}`, label: r.name, kind: "room" as const, id: r.id, name: r.name })),
    ...lists.zones.map((z) => ({ value: `zone:${z.id}`, label: `${z.name} (zone)`, kind: "zone" as const, id: z.id, name: z.name })),
  ];
}

/** The toast after Flash it: "The office lights breathed once". */
export function triedWords(name: string): string {
  return `The ${lowerFirst(name)} lights breathed once`;
}

/** The chip on Hue's card, and on its page: Connected only when the bridge answers. */
export function hueChip(state: HueState): { tone: "good" | "warn" | "neutral"; icon?: "check"; text: string } | null {
  if (!state.bridge) return null;
  switch (state.health) {
    case "connected":
      return { tone: "good", icon: "check", text: "Connected" };
    case "checking":
    case null:
      return { tone: "neutral", text: "Checking" };
    case "not-answering":
    case "different":
    case "missing-key":
    case "key-refused":
    case "certificate-ended":
    case "certificate-early":
      return { tone: "warn", text: "Needs you" };
  }
}

/** The banner over Hue's page while something is wrong, and its button; null while nothing is. */
export function hueBanner(state: Pick<HueState, "health" | "bridge">): { title: string; text: string; fix: "pair" | "try-again" } | null {
  const address = state.bridge?.address ?? "";
  switch (state.health) {
    case "connected":
    case "checking":
    case null:
      return null;
    case "different":
      return {
        title: "This isn't the bridge you paired",
        text: `The bridge at ${address} doesn't match the one you paired, perhaps after a move to a Bridge Pro or a reset. Rules carry on without the lights until you pair again.`,
        fix: "pair",
      };
    case "not-answering":
      return { title: "Your Hue Bridge isn't answering", text: `It was at ${address}. Rules carry on without the lights.`, fix: "try-again" };
    case "missing-key":
      return {
        title: "Your Hue Bridge needs pairing again",
        text: "Its key isn't in this PC's secure store, so ShowSteward can't use it. Rules carry on without the lights until you pair again.",
        fix: "pair",
      };
    case "key-refused":
      return {
        title: "Your Hue Bridge needs pairing again",
        text: "It no longer accepts ShowSteward's key, perhaps because ShowSteward was removed in the Hue app. Rules carry on without the lights until you pair again.",
        fix: "pair",
      };
    case "certificate-ended":
      return {
        title: "Your Hue Bridge's certificate has ended",
        text: `The certificate of the bridge at ${address} has ended, going by this PC's clock, so nothing was sent. Rules carry on without the lights. Check this PC's date and time.`,
        fix: "try-again",
      };
    case "certificate-early":
      return {
        title: "Your Hue Bridge's certificate isn't good yet",
        text: `The certificate of the bridge at ${address} starts later than this PC's clock says it is now, so nothing was sent. Rules carry on without the lights. Check this PC's date and time.`,
        fix: "try-again",
      };
  }
}

/** What Hue's card says in place of its lights while something is wrong. */
const HUE_CARD_TROUBLE: Readonly<Record<HueHealth, ((address: string) => string) | null>> = {
  checking: null,
  connected: null,
  "not-answering": (address) => `Not answering at ${address}`,
  different: () => "A different bridge answers: pair again",
  "missing-key": () => "Needs pairing again",
  "key-refused": () => "Needs pairing again",
  "certificate-ended": () => "Its certificate has ended: check this PC's date",
  "certificate-early": () => "Its certificate isn't good yet: check this PC's date",
};

/** Hue's card on Integrations: “Upstairs” · 3 rooms, 11 lights · used by 3 rules and commands. */
export function hueCardLine(state: HueState, uses: readonly LightsUse[] | null): string {
  const bridge = state.bridge;
  if (!bridge) return "";
  const trouble = state.health && HUE_CARD_TROUBLE[state.health];
  if (trouble) return trouble(bridge.address);
  const parts = [bridge.name.trim() ? `“${bridge.name.trim()}”` : "Your bridge"];
  if (state.lists) parts.push(`${plural(state.lists.rooms.length, "room")}, ${plural(state.lists.lights.length, "light")}`);
  if (uses) parts.push(usedByWords(uses));
  return parts.join(" · ");
}

// ---------------------------------------------------------------- Home Assistant

/** "homeassistant.local:8123", from the address. */
export function hostOf(address: string): string {
  try {
    const url = new URL(address);
    return url.host || address;
  } catch {
    return address;
  }
}

/** "Office, Living room, Bedroom and 3 more"; three or fewer, all of them. */
export function namesLine(names: readonly string[], none: string, shown = 3): string {
  if (names.length === 0) return none;
  if (names.length <= shown) return names.join(", ");
  return `${names.slice(0, shown).join(", ")} and ${names.length - shown} more`;
}

/** "As Sam, since 22 December": who signed in on Home Assistant's own page, and when. */
export function signedInLine(auth: NonNullable<HaState["auth"]>, now: number): string {
  return auth.user ? `As ${auth.user}, since ${dayWords(auth.madeAt, now)}` : `Since ${dayWords(auth.madeAt, now)}`;
}

/** S-54's toast after Read the lists again: "Read again from Home Assistant: 6 areas, 14 lights, 5 scenes, 3 scripts, 212 actions". */
export function readAgainLine(lists: NonNullable<HaState["lists"]>): string {
  const parts = [
    ...(lists.areas !== null ? [plural(lists.areas.length, "area")] : []),
    plural(lists.lights.length, "light"),
    plural(lists.scenes.length, "scene"),
    plural(lists.scripts.length, "script"),
    plural(lists.actions, "action"),
  ];
  return `Read again from Home Assistant: ${parts.join(", ")}`;
}

/** True for a plain http address: S-54 says it isn't encrypted (HA5-1). */
export const isPlainHttp = (address: string | null): boolean => !!address?.startsWith("http://");

/**
 * "https://homeassistant.local:8123 · version 2026.12.1"; "· not encrypted" for a plain http one, and "· its own
 * certificate, trusted on this PC" for one whose self-signed certificate the streamer trusted.
 */
export function haLine(state: HaState): string {
  const parts = [state.address ?? ""];
  if (state.version) parts.push(`version ${state.version}`);
  if (isPlainHttp(state.address)) parts.push("not encrypted");
  if (state.certificate && !isPlainHttp(state.address)) parts.push("its own certificate, trusted on this PC");
  return parts.join(" · ");
}

/** A SHA-256 fingerprint in two lines of 16 pairs, so it can be read against the browser's. */
export function fingerprintLines(fingerprint: string): [string, string] {
  const pairs = fingerprint.split(":");
  return [pairs.slice(0, 16).join(":"), pairs.slice(16).join(":")];
}

/** The words of the trust card (S-54): a certificate this PC doesn't know, or one that replaced the one trusted. */
export function certificateWords(
  certificate: NonNullable<HaCheckResult["certificate"]>,
  address: string,
  now: number,
): { title: string; text: string; made: string } {
  const host = hostOf(address);
  const made = [
    certificate.name ? `Made out to ${certificate.name}` : "Made out to nobody by name",
    ...(certificate.validTo !== null ? [`good until ${dayWords(certificate.validTo, now)}`] : []),
  ].join(" · ");
  return certificate.changed
    ? {
        title: "Home Assistant's certificate has changed",
        text: `ShowSteward trusts another certificate at ${host}, so it sent nothing there. If you made Home Assistant a new certificate, check this fingerprint against the one your browser shows for it, then trust it. If you didn't, don't: something else may be answering at that address.`,
        made,
      }
    : {
        title: "This PC doesn't trust this Home Assistant's certificate",
        text: `If ${host} is your own Home Assistant at home, with a certificate you made for it, check this fingerprint against the one your browser shows for its certificate, then trust it. ShowSteward then trusts this one certificate at this address only, and refuses it if it ever changes.`,
        made,
      };
}

/** "homeassistant.local:8123 · 2026.12.1", for one found on the network; "http://…" with "not encrypted" for a plain one. */
export function foundLine(found: { address: string; version: string | null }): string {
  const parts = [isPlainHttp(found.address) ? found.address : hostOf(found.address)];
  if (found.version) parts.push(found.version);
  if (isPlainHttp(found.address)) parts.push("not encrypted");
  return parts.join(" · ");
}

/** The chip on Home Assistant's card, and on its page. */
export function haChip(state: HaState): { tone: "good" | "warn" | "neutral"; icon?: "check"; text: string } | null {
  if (!state.auth) return null;
  switch (state.health) {
    case "connected":
      return { tone: "good", icon: "check", text: "Connected" };
    case "checking":
    case null:
      return { tone: "neutral", text: "Checking" };
    case "not-answering":
    case "signed-out":
    case "missing-key":
    case "different":
    case "certificate-ended":
    case "certificate-early":
      return { tone: "warn", text: "Needs you" };
  }
}

/** The banner over Home Assistant's page while something is wrong, and its button; null while nothing is. */
export function haBanner(state: Pick<HaState, "health" | "address">): { title: string; text: string; fix: "sign-in" | "try-again" | "look" } | null {
  const host = hostOf(state.address ?? "");
  switch (state.health) {
    case "connected":
    case "checking":
    case null:
      return null;
    case "signed-out":
      return {
        title: "Home Assistant ended ShowSteward's sign-in",
        text: "A sign-in ends when it isn't used for 90 days, or when it is removed in Home Assistant. Rules carry on without Home Assistant until you sign in again.",
        fix: "sign-in",
      };
    case "missing-key":
      return {
        title: "Home Assistant needs you to sign in again",
        text: "ShowSteward's sign-in isn't in this PC's secure store any more. Rules carry on without Home Assistant until you sign in again.",
        fix: "sign-in",
      };
    case "not-answering":
      return { title: "Home Assistant isn't answering", text: `Nothing at ${host}. Rules carry on without it.`, fix: "try-again" };
    case "different":
      return {
        title: "Home Assistant's certificate has changed",
        text: `ShowSteward trusts one certificate at ${host}, and something answered there with another, so nothing was sent. Rules carry on without Home Assistant. If you made Home Assistant a new certificate, look at it and trust it.`,
        fix: "look",
      };
    case "certificate-ended":
      return {
        title: "Home Assistant's certificate has ended",
        text: `The certificate at ${host} has ended, going by this PC's clock, so nothing was sent. Rules carry on without Home Assistant. Check this PC's date and time. If they are right, make Home Assistant a new certificate.`,
        fix: "try-again",
      };
    case "certificate-early":
      return {
        title: "Home Assistant's certificate isn't good yet",
        text: `The certificate at ${host} starts later than this PC's clock says it is now, so nothing was sent. Rules carry on without Home Assistant. Check this PC's date and time.`,
        fix: "try-again",
      };
  }
}

/** What Home Assistant's card says in place of its lights while something is wrong. */
const HA_CARD_TROUBLE: Readonly<Record<HaHealth, ((host: string) => string) | null>> = {
  checking: null,
  connected: null,
  "signed-out": () => "Signed out: sign in again",
  "missing-key": () => "Signed out: sign in again",
  "not-answering": (host) => `Not answering at ${host}`,
  different: () => "Its certificate has changed: check it",
  "certificate-ended": () => "Its certificate has ended: check this PC's date, or make a new one",
  "certificate-early": () => "Its certificate isn't good yet: check this PC's date",
};

/** Home Assistant's card on Integrations: “Home” · 14 lights, 3 scripts · used by 3 rules. */
export function haCardLine(state: HaState, uses: readonly LightsUse[] | null): string {
  if (!state.auth) return "";
  const trouble = state.health && HA_CARD_TROUBLE[state.health];
  if (trouble) return trouble(hostOf(state.address ?? ""));
  const parts = [state.name?.trim() ? `“${state.name.trim()}”` : "Your Home Assistant"];
  if (state.lists) parts.push(`${plural(state.lists.lights.length, "light")}, ${plural(state.lists.scripts.length, "script")}`);
  if (uses) parts.push(usedByWords(uses));
  return parts.join(" · ");
}

// ---------------------------------------------------------------- Used by

export interface LightsUse {
  id: string;
  /** The rule's name, or the command as chat types it ("!lights"). */
  title: string;
  command: boolean;
  /** The first such step, folded. */
  line: string;
  href: string;
}

function stepsOf(node: ActionNode, action: string, into: ActionNode[]): ActionNode[] {
  if (node.type === "action") {
    if (node.action === action) into.push(node);
  } else for (const child of actionChildren(node)) stepsOf(child, action, into);
  return into;
}

/** The rules and commands with a step for this app, in the order the Core lists them, each with its first such step. */
export function usesOf(views: readonly RuleView[], action: typeof HUE_ACTION | typeof HA_ACTION): LightsUse[] {
  const uses: LightsUse[] = [];
  for (const { rule } of views) {
    const [first] = stepsOf(rule.actions, action, []);
    if (!first || first.type !== "action") continue;
    const trigger = rule.kind === "command" ? rule.triggers.find((t) => t.event === "chat.command") : undefined;
    const name = trigger?.command?.name;
    const command = rule.kind === "command";
    uses.push({
      id: rule.id,
      title: command && name ? `!${name}` : rule.name,
      command,
      line: action === HUE_ACTION ? hueStepLine(first.params) : haStepLine(first.params),
      href: command ? `#commands/${encodeURIComponent(rule.id)}` : ruleRoute(rule.id),
    });
  }
  return uses;
}

/** "used by 3 rules and commands", "used by 1 rule", "used by 2 commands", "not used yet". */
export function usedByWords(uses: readonly LightsUse[]): string {
  if (uses.length === 0) return "not used yet";
  const commands = uses.filter((u) => u.command).length;
  if (commands === 0) return `used by ${plural(uses.length, "rule")}`;
  if (commands === uses.length) return `used by ${plural(uses.length, "command")}`;
  return `used by ${uses.length.toLocaleString("en-GB")} rules and commands`;
}
