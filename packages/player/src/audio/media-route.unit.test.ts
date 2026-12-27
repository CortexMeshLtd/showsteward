import { describe, expect, it, vi } from "vitest";
import { startMedia } from "./media-route.js";

const media = (play: () => Promise<void>) => ({ play }) as unknown as HTMLMediaElement;
const refusal = (name: string) => () => Promise.reject(Object.assign(new Error(name), { name }));

describe("startMedia (REL-18)", () => {
  it("says so when a file will not play, and says nothing when it plays or was stopped before it started", async () => {
    const failed = vi.fn();
    startMedia(media(refusal("NotSupportedError")), failed);
    await Promise.resolve();
    await Promise.resolve();
    expect(failed).toHaveBeenCalledTimes(1);
    startMedia(media(refusal("AbortError")), failed);
    startMedia(
      media(() => Promise.resolve()),
      failed,
    );
    await Promise.resolve();
    await Promise.resolve();
    expect(failed).toHaveBeenCalledTimes(1);
  });
});
