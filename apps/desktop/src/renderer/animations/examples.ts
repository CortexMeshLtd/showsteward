/**
 * New animations as documents (S-O90): the small examples that already work, and one made round a video or a moving picture.
 * Pure, so its test can check every one of them.
 */
import {
  ANIMATION_LIMITS,
  parseAnimationDocument,
  writeEffect,
  writeSound,
  type AnimationDocument,
  type AnimationDocumentInput,
  type Asset,
} from "@showsteward/protocol";

const STAGE = { width: 1920, height: 1080 };
type HtmlInput = Extract<AnimationDocumentInput, { kind: "html" }>;

function made(input: AnimationDocumentInput): AnimationDocument {
  const parsed = parseAnimationDocument(input);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.value;
}
const base = (id: string, name: string, durationMs: number) => ({
  format: "showsteward-animation" as const,
  version: 3 as const,
  id,
  name: name.slice(0, ANIMATION_LIMITS.maxNameLength),
  stage: STAGE,
  durationMs,
});
const html = (id: string, name: string, durationMs: number, more: Pick<HtmlInput, "html" | "css"> & Partial<HtmlInput>): AnimationDocument =>
  made({ ...base(id, name, durationMs), kind: "html", samples: { user: "mossy_owl" }, ...more });

export interface Example {
  readonly key: string;
  /** Its card. */
  readonly title: string;
  readonly about: string;
  /** What a new one is called. */
  readonly name: string;
  /** It is made round a picture of the streamer's, chosen first. */
  readonly picture?: true;
  readonly make: (id: string, name: string, picture: string) => AnimationDocument;
}

const CARD = `  background: var(--ss-card);
  color: var(--ss-card-text);
  font-family: var(--ss-font);`;

export const EXAMPLES: readonly Example[] = [
  {
    key: "text-pop",
    title: "Text pop",
    about: "A name that pops in, stays, and fades. Good for follows and commands.",
    name: "My text pop",
    make: (id, name) =>
      html(id, name, 4000, {
        footprint: "part",
        leavesAt: 3500,
        html: `<!-- Whoever set it off is {user}. A command or an alert can put other words in the line called main. -->
<div class="middle">
  <p class="name" data-line="main" data-fit>{user}</p>
</div>
${writeSound({ name: "soft-chime" })}
`,
        css: `.middle {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
}
.name {
  max-width: 1400px;
  margin: 0;
  padding: 30px 70px;
  border-radius: 40px;
${CARD}
  font-size: 130px;
  font-weight: 800;
  line-height: 1.15;
  animation: pop 0.5s cubic-bezier(0.3, 1.6, 0.5, 1) both;
}
/* The last half second has the class going-out. */
.going-out .name {
  animation: fade 0.5s ease-in both;
}
@keyframes pop {
  from { opacity: 0; transform: scale(0.4); }
}
@keyframes fade {
  to { opacity: 0; transform: translateY(-40px); }
}
`,
      }),
  },
  {
    key: "picture-drop",
    title: "Picture drop",
    about: "Your picture drops in from the top, with a line of words under it.",
    name: "My picture drop",
    picture: true,
    make: (id, name, picture) =>
      html(id, name, 5000, {
        footprint: "part",
        leavesAt: 4500,
        html: `<div class="middle">
  <img class="picture" src="${picture}" alt="">
  <p class="words" data-line="main" data-fit>{user}</p>
</div>
`,
        css: `.middle {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 30px;
}
.picture {
  max-width: 900px;
  max-height: 560px;
  animation: drop 0.9s cubic-bezier(0.3, 1.4, 0.5, 1) both;
}
.words {
  max-width: 1200px;
  margin: 0;
  padding: 18px 50px;
  border-radius: 24px;
${CARD}
  font-size: 72px;
  font-weight: 700;
  animation: rise 0.4s 0.5s ease-out both;
}
.going-out .middle {
  animation: fade 0.5s ease-in both;
}
@keyframes drop {
  from { opacity: 0; transform: translateY(-900px); }
}
@keyframes rise {
  from { opacity: 0; transform: translateY(40px); }
}
@keyframes fade {
  to { opacity: 0; }
}
`,
      }),
  },
  {
    key: "celebration",
    title: "Big celebration",
    about: "Confetti across the whole screen, with a big name in the middle.",
    name: "My celebration",
    make: (id, name) =>
      html(id, name, 5000, {
        footprint: "full-screen",
        leavesAt: 4500,
        html: `${writeEffect("confetti")}
<div class="middle">
  <p class="name" data-line="main" data-fit>{user}</p>
</div>
`,
        css: `.middle {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
}
.name {
  max-width: 1600px;
  margin: 0;
  color: #fff;
  font: 900 220px/1.1 var(--ss-font);
  text-align: center;
  -webkit-text-stroke: 14px var(--ss-accent);
  paint-order: stroke fill;
  animation: pop 0.6s cubic-bezier(0.3, 1.6, 0.5, 1) both, sway 2s 0.6s ease-in-out infinite alternate;
}
.going-out .middle {
  animation: fade 0.5s ease-in both;
}
@keyframes pop {
  from { opacity: 0; transform: scale(0.2) rotate(-12deg); }
}
@keyframes sway {
  from { rotate: -2deg; }
  to { rotate: 2deg; }
}
@keyframes fade {
  to { opacity: 0; transform: scale(1.2); }
}
`,
      }),
  },
  {
    key: "name-bar",
    title: "Name bar",
    about: "Slides in at the bottom left with two lines, and stays until you hide it.",
    name: "My name bar",
    make: (id, name) =>
      html(id, name, 6000, {
        footprint: "corner",
        leavesAt: 5500,
        untilHidden: true,
        html: `<div class="bar">
  <p class="name" data-line="main" data-fit>{user}</p>
  <p class="under" data-line="second">Guest today</p>
</div>
`,
        css: `.bar {
  position: absolute;
  bottom: 90px;
  left: 90px;
  max-width: 900px;
  padding: 24px 50px 26px 36px;
  border-left: 14px solid var(--ss-accent);
  border-radius: 0 24px 24px 0;
${CARD}
  animation: slide 0.5s ease-out both;
}
.bar p {
  margin: 0;
}
.name {
  font-size: 64px;
  font-weight: 800;
}
.under {
  font-size: 36px;
}
.going-out .bar {
  animation: fade 0.5s ease-in both;
}
@keyframes slide {
  from { opacity: 0; transform: translateX(-600px); }
}
@keyframes fade {
  to { opacity: 0; }
}
`,
      }),
  },
  {
    key: "blank",
    title: "Blank",
    about: "Nothing but the screen: 1920 across and 1080 down.",
    name: "My animation",
    make: (id, name) =>
      html(id, name, 5000, {
        leavesAt: 4500,
        html: `<div class="screen">

</div>
`,
        css: `.screen {
  position: absolute;
  inset: 0;
}
`,
      }),
  },
];

/** What a file is called without its ending: "Party parrot" for "party-parrot.gif". */
export function nameFromFile(file: string): string {
  const words = file
    .replace(/\.[A-Za-z0-9]{2,5}$/, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return words ? words[0]!.toUpperCase() + words.slice(1) : "My video";
}

const lengthOf = ({ durationMs }: Pick<Asset, "durationMs">): number =>
  Math.min(ANIMATION_LIMITS.maxDurationMs, Math.max(ANIMATION_LIMITS.minDurationMs, durationMs ?? 5000));

/** One that plays this video over the whole screen. A GIF is a picture that moves, so it is HTML with the picture in it. */
export function videoAnimation(id: string, file: Pick<Asset, "id" | "name" | "kind" | "durationMs">): AnimationDocument {
  const name = nameFromFile(file.name);
  if (file.kind === "video") return made({ ...base(id, name, lengthOf(file)), kind: "video", footprint: "full-screen", video: { asset: file.id } });
  return html(id, name, lengthOf(file), {
    footprint: "full-screen",
    html: `<img class="gif" src="${file.id}" alt="">\n`,
    css: `/* Smaller, or somewhere else: change these. */
.gif {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
}
`,
  });
}

/** "My text pop", or "My text pop 2" when there is one. */
export function freeName(name: string, taken: readonly { readonly name: string }[]): string {
  const names = new Set(taken.map((t) => t.name.trim().toLowerCase()));
  for (let n = 1; ; n++) {
    const next = n === 1 ? name : `${name.slice(0, ANIMATION_LIMITS.maxNameLength - 4)} ${n}`;
    if (!names.has(next.toLowerCase())) return next;
  }
}
