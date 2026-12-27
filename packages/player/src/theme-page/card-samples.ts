/** The same as look-samples.ts, for the cards that come and go: here each just stays, half-way through. */
import type { LookType } from "@showsteward/protocol/widget-look-rules";
import { lookItem } from "../looks/look-now.js";
import type { Now } from "./look-samples.js";

export type CardShown = Extract<LookType, "poll" | "prediction" | "hype-train" | "chat-highlight" | "giveaway-card" | "heist-card">;

export const CARD_BOXES: Readonly<Record<CardShown, readonly [number, number]>> = {
  poll: [690, 500],
  prediction: [690, 480],
  "hype-train": [860, 330],
  "chat-highlight": [640, 240],
  "giveaway-card": [706, 560],
  "heist-card": [668, 500],
};
const outcome = (key: string, name: string, share: number, points: string, people: string, colour: string) => ({
  ...lookItem(key, { name, share: `${share}%`, points, people }),
  vars: { "--percent": share },
  colours: { "--colour": colour },
});
const choice = (name: string, share: number) => ({ ...lookItem(name, { name, share: `${share}%` }), vars: { "--percent": share } });

export const CARD_STARTS: Readonly<Record<CardShown, Now>> = {
  poll: {
    texts: { label: "Poll", question: "Where next?", votes: "126 votes", time: "1:12", status: "1:12 left" },
    vars: { "--seconds": 72 },
    classes: ["open"],
    lists: { choice: [choice("The castle", 46), choice("The mines", 33), choice("The sea", 21)] },
  },
  prediction: {
    texts: { label: "Prediction", question: "Will we beat the boss?", points: "12,400 points in all", time: "0:48", status: "Locks in 0:48" },
    vars: { "--seconds": 48 },
    classes: ["open"],
    lists: {
      outcome: [outcome("0", "Yes", 46, "5,700 points", "41 people", "#387aff"), outcome("1", "No", 54, "6,700 points", "38 people", "#f5009b")],
    },
  },
  "hype-train": {
    texts: { level: "3", next: "4", time: "3:42", line: "62% of the way to level 4", more: "Top bits mossy_owl", bits: "mossy_owl" },
    vars: { "--percent": 62, "--seconds": 222 },
    classes: [],
  },
  "chat-highlight": {
    texts: { name: "mossy_owl", message: "that creeper had a plan" },
    vars: {},
    classes: ["sub"],
    colours: { "--name-colour": "#8fd0ff" },
  },
  "giveaway-card": {
    texts: { label: "Giveaway", heading: "A signed poster", prize: "A signed poster", how: "Type !join", count: "214", who: "Everyone", time: "1:12" },
    vars: { "--percent": 60, "--seconds": 72 },
    classes: ["open", "timed"],
    lists: {
      piece: [lookItem("0", { words: "Type " }), lookItem("1", { words: "!join" }, ["code"])],
      entry: [lookItem("0", { name: "tin_can_tom", ago: "just now" }, ["newest"]), lookItem("1", { name: "alexplays", ago: "4 s" })],
    },
  },
  "heist-card": {
    texts: { label: "Heist", heading: "Gathering a crew", time: "0:42", crew: "3 in the crew · 1,700 Coins in", join: "Type !heist to join" },
    vars: { "--percent": 70, "--seconds": 42 },
    classes: ["open"],
    lists: {
      person: [
        lookItem("0", { name: "mossy_owl", amount: "500" }, ["newest"]),
        lookItem("1", { name: "tin_can_tom", amount: "1,000" }),
        lookItem("2", { name: "alexplays", amount: "200" }),
      ],
    },
  },
};
