import type { StreamInfo } from "@showsteward/protocol";
import { expect, it, vi } from "vitest";
import type { BuiltinCommands } from "./builtin-commands.js";
import type { TwitchGoals } from "./goals.js";
import { createStreamInfoHandlers } from "./ipc.js";
import type { StreamInfoService } from "./stream-info.js";

function setup() {
  const answers: ((title: string) => void)[] = [];
  const get = vi.fn(() => new Promise<StreamInfo>((resolve) => answers.push((title) => resolve({ title } as StreamInfo))));
  const save = vi.fn(() => Promise.resolve({ title: "saved" } as StreamInfo));
  const handlers = createStreamInfoHandlers({ info: { get, save } as unknown as StreamInfoService, builtins: {} as BuiltinCommands, goals: {} as TwitchGoals });
  const ask = async (): Promise<StreamInfo> => handlers["streamInfo.get"]({});
  return { answers, get, handlers, ask };
}

it("the panel in two windows asks Twitch once, and the next time asks again", async () => {
  const { answers, get, ask } = setup();
  const both = [ask(), ask()];
  expect(get).toHaveBeenCalledTimes(1);
  answers[0]!("now");
  expect(await Promise.all(both)).toEqual([{ title: "now" }, { title: "now" }]);
  void ask();
  expect(get).toHaveBeenCalledTimes(2);
});

it("what was being asked before a save is not given to one who asks after it", async () => {
  const { answers, get, handlers, ask } = setup();
  const before = ask();
  await handlers["streamInfo.save"]({});
  const after = ask();
  expect(get).toHaveBeenCalledTimes(2);
  answers[0]!("old");
  answers[1]!("new");
  expect([await before, await after]).toEqual([{ title: "old" }, { title: "new" }]);
});
