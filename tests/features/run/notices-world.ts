/**
 * What ShowSteward tells me by itself (Studio, Warnings): in the app, by Windows and with a sound. The app's own are toasts on the
 * dashboard; where a story has no page, they are read here as the dashboard is sent them.
 */
import {
  NOTICE_EVENT_LABELS,
  type Notice,
  type NoticeEvent,
  type NoticeRoute,
  type NotificationPrefs,
  type WarningVoice,
} from "../../../packages/protocol/src/index.js";
import type { Client, World } from "./world.js";

/** The switches of each kind of message, by their headings on the Warnings page. */
export const PLACES: Record<string, keyof NoticeRoute> = { "In the app": "app", Windows: "system", Sound: "sound" };
export function noticeCalled(name: string): NoticeEvent {
  const found = Object.entries(NOTICE_EVENT_LABELS).find(([, { label }]) => label === name);
  if (!found)
    throw new Error(
      `No message is called "${name}". There are: ${Object.values(NOTICE_EVENT_LABELS)
        .map(({ label }) => label)
        .join(" · ")}`,
    );
  return found[0] as NoticeEvent;
}

export class NoticesWorld {
  /** All of them since I last did something. */
  now: Notice[] = [];
  /** The warning said aloud in a window now, and the device it is said on. */
  voice: WarningVoice | null = null;

  constructor(private readonly world: World) {}
  starts(client: Client): void {
    client.subscribe("notifications.notice", (notice) => void this.now.push(notice));
    client.subscribe("warnings.voice", ({ voice }) => void (this.voice = voice));
  }
  /** What the app itself says of it: each message's title and what is under it. */
  inTheApp(): { title: string; text: string }[] {
    return this.now.filter(({ app }) => app);
  }
  async change(to: (prefs: NotificationPrefs) => NotificationPrefs): Promise<void> {
    await this.world.puts(async (client) => {
      const { value } = await client.request("settings.get", { area: "notifications" });
      return client.request("settings.set", { area: "notifications", value: to(value as NotificationPrefs) });
    });
  }
}
