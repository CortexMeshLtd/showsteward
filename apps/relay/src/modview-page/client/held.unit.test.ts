import { newKeyPair, openSealed, openSealedFrom } from "@showsteward/protocol/modview-crypto";
import { MODVIEW_SEAL, modHeldInsideSchema, type ModAction, type ModCopy } from "@showsteward/protocol/modview";
import { describe, expect, it } from "vitest";
import { openMine } from "./frames.js";
import { heldWords, sealHeld } from "./held.js";

const copy: ModCopy = {
  at: 1_700_000_000_000,
  level: "trusted",
  ticks: ["wheels.change", "rewards.change", "points.change"],
  wheels: [
    {
      id: "w1",
      version: 3,
      name: "Punishments",
      on: true,
      choices: [
        { text: "Sing", share: 1 },
        { text: "Squat", share: 2 },
      ],
    },
  ],
  games: null,
  rewards: [{ id: "r1", version: 1, title: "Hydrate", cost: 500, prompt: "", userInput: false, paused: false, enabled: true, cooldownSeconds: null }],
  points: { currency: "beans" },
  outcomes: [],
};

describe("held changes in words (MV-09)", () => {
  it("says what changed on a wheel", () => {
    const action: ModAction = {
      type: "wheels.save",
      base: 3,
      wheel: {
        id: "w1",
        name: "Punishments",
        on: true,
        choices: [
          { text: "Sing", share: 1 },
          { text: "Speak only in rhymes", share: 1 },
        ],
      },
    };
    expect(heldWords(action, copy)).toBe('Punishments: add "Speak only in rhymes", remove "Squat"');
    expect(heldWords({ type: "wheels.setOn", wheelId: "w1", on: false }, copy)).toBe("Punishments: switch off");
    expect(heldWords({ ...action, wheel: { ...action.wheel, id: "new" } }, copy)).toBe("Punishments: a new wheel with 2 choices");
  });

  it("says what changed on a reward, and points with the channel's currency", () => {
    const reward = { ...copy.rewards![0]!, cost: 750, paused: true };
    expect(heldWords({ type: "rewards.save", reward, base: 1 }, copy)).toBe("Hydrate: cost 500 to 750, pause");
    expect(heldWords({ type: "points.change", viewer: { login: "someone" }, amount: -1200, reason: "spam" }, copy)).toBe(
      'someone: take away 1,200 beans, "spam"',
    );
  });

  it("says what changed on a saved giveaway, and names a new one by its prize (decision 68)", () => {
    const giveaway = {
      id: "gv-elden01",
      name: "Elden Ring key",
      prize: "Elden Ring key (Steam)",
      how: "",
      enter: { command: { on: true, word: "join" }, reward: { on: false, title: "Enter the giveaway", cost: 1000 }, anywhere: { on: false, word: "giveaway" } },
      who: { who: "anyone" as const, followDays: null, mods: false, vips: false, accountDays: null, watchMinutes: null, leaveOutPastWinners: true },
      timer: { closeMinutes: 5, remindMinutes: null },
      winners: { count: 1, mode: "oneByOne" as const, inChat: true, claimSeconds: null },
      lineSet: "friendly" as const,
      lines: {},
    };
    const withGiveaway: ModCopy = { ...copy, giveaways: [{ ...giveaway, version: 2 }] };
    const changed = { ...giveaway, prize: "Two keys", timer: { closeMinutes: 10, remindMinutes: null } };
    expect(heldWords({ type: "giveaways.save", giveaway: changed, base: 2 }, withGiveaway)).toBe('Elden Ring key: the prize "Two keys", a new timer');
    const { id: _id, ...fresh } = giveaway;
    expect(heldWords({ type: "giveaways.save", giveaway: { ...fresh, name: "Merch" }, base: null }, withGiveaway)).toBe(
      'Merch: a new giveaway for "Elden Ring key (Steam)"',
    );
  });
});

describe("sealing a held change", () => {
  it("seals the change for the channel's key alone, as this device, and its line for this device alone", async () => {
    const channel = await newKeyPair(false);
    const device = await newKeyPair(false);
    const action: ModAction = { type: "wheels.setOn", wheelId: "w1", on: false };
    const id = crypto.randomUUID();
    const put = await sealHeld({
      id,
      channel: "streamer",
      userId: "123",
      channelPublicKey: channel.publicKey,
      device,
      action,
      copy,
      now: 1_700_000_100_000,
    });
    expect(put.id).toBe(id);

    const info = `${MODVIEW_SEAL.held}streamer`;
    const inside = modHeldInsideSchema.parse(await openSealedFrom(channel, [device.publicKey], info, put.sealed));
    expect(inside).toEqual({ id, userId: "123", at: 1_700_000_100_000, action, copyAt: copy.at });
    // Not for the device, not for another channel, and not as made by another device or by nobody in particular.
    expect(await openSealedFrom(device, [device.publicKey], info, put.sealed)).toBeNull();
    expect(await openSealedFrom(channel, [device.publicKey], `${MODVIEW_SEAL.held}other`, put.sealed)).toBeNull();
    expect(await openSealedFrom(channel, [(await newKeyPair(false)).publicKey], info, put.sealed)).toBeNull();
    expect(await openSealed(channel, info, put.sealed)).toBeNull();

    expect(await openMine(device, "streamer", "123", put.mine)).toEqual({ words: "Punishments: switch off", at: 1_700_000_100_000 });
    expect(await openMine(channel, "streamer", "123", put.mine)).toBeNull();
  });
});
