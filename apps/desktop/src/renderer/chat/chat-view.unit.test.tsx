// D-29: a message AutoMod holds keeps Allow and Deny for as long as it is held, an answer that failed included.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { ChatHeld, ChatPanelEntry } from "@showsteward/protocol";
import type { ShowStewardBridge } from "../../bridge/api.js";
import { BridgeContext } from "../bridge.js";
import { HeldLine } from "./chat-view.js";

const bridge = { subscribe: () => () => undefined, on: () => () => undefined } as unknown as ShowStewardBridge;
const line = (over: Partial<ChatHeld>, first = false): string => {
  const entry: ChatPanelEntry = {
    key: "m:1",
    messageIds: ["1"],
    user: { id: "42", login: "kettle_kat", displayName: "Kettle_Kat", roles: [] },
    text: "worst builder on twitch",
    at: 0,
    fromShowSteward: false,
    typedInApp: false,
    status: "delivered",
    failure: null,
    deleted: false,
    test: false,
    display: null,
    held: { state: "held", reason: { kind: "automod", category: "Bullying" }, by: null, byYou: false, answering: null, tried: null, failure: null, ...over },
  };
  return renderToStaticMarkup(
    <BridgeContext.Provider value={bridge}>
      <HeldLine entry={entry} background="#1d1a22" first={first} lineRef={() => undefined} onOpen={() => undefined} onAnswer={() => undefined} />
    </BridgeContext.Provider>,
  );
};

describe("a held message", () => {
  it("offers nothing twice while an answer is on its way", () => {
    expect(line({ answering: "allow" }).match(/<button[^>]*disabled=""/g)).toHaveLength(2);
  });
});
