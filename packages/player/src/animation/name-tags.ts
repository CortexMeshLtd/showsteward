/**
 * The name tag of who set an animation off (O-05, O-06): "tin_can_tom used !hype", "Rookwood redeemed Hydrate!", in the
 * bottom left corner of a stage for as long as the play lasts. The theme's HTML draws it, or the streamer's own for it
 * (decision 96) in a closed frame over that, which is ready before the first one and used again for the next: so there is one box for
 * good, as an <iframe> can't be moved in the page without starting again. The theme's is under it, and shows at once whenever the frame can't.
 */
import type { AnimationPlayTag, LookFrame } from "@showsteward/protocol";
import type { Drawing } from "../looks/drawings.js";
import type { LookNow } from "../looks/look-now.js";
import type { SmallCover, WidgetContext } from "../widgets/types.js";

export interface NameTagSample extends AnimationPlayTag {
  /** Another one is another tag. */
  readonly id: string;
}

/** The Studio previews' made-up one, a stage's `tagSample`. The Core never sends it. */
export function parseNameTagSample(raw: unknown): NameTagSample | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { id, kind, name, what } = raw as Record<string, unknown>;
  if (typeof id !== "string" || (kind !== "command" && kind !== "reward") || typeof name !== "string" || typeof what !== "string") return null;
  return name.length > 100 || what.length > 200 ? null : { id, kind, name, what };
}

export interface NameTagProps {
  /** Switched off: no tag. */
  readonly nameTag: boolean;
  readonly tagLook: LookFrame | null;
  readonly tagSample: NameTagSample | null;
}

const VERBS: Readonly<Record<AnimationPlayTag["kind"], string>> = { command: "used", reward: "redeemed" };

export const nameTagNow = ({ kind, name, what }: AnimationPlayTag): LookNow => ({
  texts: { name, verb: VERBS[kind], what },
  vars: {},
  classes: [kind],
  newness: null,
  size: null,
  align: "left",
  part: "tags",
});

export interface NameTags {
  /** The latest play that has one. */
  show(play: string, tag: AnimationPlayTag): void;
  /** Its words have changed, if it is that play's that is on show. */
  say(play: string, tag: AnimationPlayTag): void;
  /** That play is over, or has no tag any more. */
  drop(play: string): void;
  set(props: NameTagProps): void;
}

export function mountNameTags(ctx: Pick<WidgetContext, "element" | "draw" | "cover">, first: NameTagProps): NameTags {
  const doc = ctx.element.ownerDocument;
  let props = first;
  let box: HTMLElement | null = null;
  let cover: SmallCover | null = null;
  let on: { readonly play: string; readonly element: HTMLElement; readonly drawing: Drawing | null; said: AnimationPlayTag; readonly sample: boolean } | null =
    null;

  const theBox = (): HTMLElement => {
    if (!box) {
      box = doc.createElement("div");
      box.className = "ss-tag-box";
      ctx.element.append(box);
    }
    return box;
  };
  const clear = (): void => {
    if (!on) return;
    on.drawing?.remove();
    on.element.remove();
    on = null;
    cover?.changed();
  };
  const show = (play: string, said: AnimationPlayTag, sample: boolean): void => {
    if (on?.play !== play || on.sample !== sample) {
      clear();
      const element = doc.createElement("div");
      element.className = "ss-anim-tag";
      theBox().append(element);
      on = { play, element, drawing: ctx.draw?.(element, "name-tag") ?? null, said, sample };
    }
    on.said = said;
    on.drawing?.say(nameTagNow(said));
    cover?.changed();
  };
  /** The previews' stands there while no real one does. */
  const drawSample = (): void => {
    const { tagSample, nameTag } = props;
    if (on && !on.sample) return;
    if (!tagSample || !nameTag) return clear();
    show(tagSample.id, tagSample, true);
  };
  const ready = (): void => {
    if (props.tagLook) cover ??= ctx.cover?.(theBox(), "name-tag", () => on && nameTagNow(on.said)) ?? null;
    cover?.look(props.nameTag ? props.tagLook : null);
  };

  ready();
  drawSample();
  return {
    show(play, tag) {
      if (props.nameTag) show(play, tag, false);
    },
    say(play, tag) {
      if (on?.play === play && !on.sample) show(play, tag, false);
    },
    drop(play) {
      if (on?.play !== play || on.sample) return;
      clear();
      drawSample();
    },
    set(next) {
      props = next;
      ready();
      if (!next.nameTag) clear();
      drawSample();
    },
  };
}
