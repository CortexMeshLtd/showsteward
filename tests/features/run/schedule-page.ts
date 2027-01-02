/** The Schedule page, as it is drawn: the week and the streams in it. */
import type { Screen } from "./screen.js";

export interface StreamSeen {
  day: string;
  time: string;
  title: string;
  details: string;
  marks: string;
}
const squash = (words: string): string => words.replace(/\s+/g, " ").trim();
/** The streams of the week that is called this, from its Monday on. */
export async function weekCalled(on: Screen, name: string): Promise<StreamSeen[]> {
  const week = on.page.getByRole("list", { name, exact: true }).filter({ visible: true });
  if ((await week.count()) !== 1) {
    const there = await on.page.locator(".sch-week").evaluateAll((all) => (all as unknown as { ariaLabel: string }[]).map(({ ariaLabel }) => ariaLabel));
    throw new Error(`The week "${name}" isn't on the page. There is: ${there.join(" · ") || "none"}`);
  }
  const seen: StreamSeen[] = [];
  for (const day of await week.getByRole("listitem").all())
    for (const stream of await day.locator(".sch-stream").all()) {
      const said = async (part: string): Promise<string[]> => (await stream.locator(part).allInnerTexts()).map(squash);
      seen.push({
        day: ((await day.getAttribute("aria-label")) ?? "").split(" ")[0]!,
        time: (await said("b")).join(),
        title: (await said(".sch-title")).join(),
        details: (await said(".sch-what")).join(),
        marks: (await said(".sch-chips .chip")).join(", "),
      });
    }
  return seen;
}
