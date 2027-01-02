/**
 * What chance picks, where a scenario says so ("chance picks"): a giveaway's draw, a raffle's winners, a wheel's choice, a game's
 * outcome. One after another, as they are said; when none is left, chance is real again.
 */
import { CRYPTO_DRAW, type PickedFor, type Random } from "../../../packages/core/src/giveaways/index.js";
import type { CoreDeps } from "../../../packages/core/src/app/core-deps.js";

/** A number that is surely this one of so many. */
const nth = (index: number, count: number): number => (index + 0.5) / count;

export class Chance {
  /** By what it is for: "the draw", "Raffle", "Slots", or a wheel's name. */
  private readonly said = new Map<string, string[]>();
  /** The wheel I try on its own page. */
  tries: Extract<PickedFor, { wheel: unknown }>["wheel"] | null = null;
  /** What everybody in a heist rolls, whoever they are: below their chance, they get away. */
  heistRolls: number | null = null;
  /** The rest of a spin of the slots: each reel still to stop. */
  private reels: string[] = [];

  picks(what: string, names: string[]): void {
    this.said.set(what, names);
  }
  /** What was said and never came. */
  get left(): string[] {
    return [...this.said].flatMap(([what, names]) => names.map((name) => `${name} for ${what}`));
  }

  readonly deps: NonNullable<CoreDeps["chanceForTests"]> = {
    draw: {
      index: (count, among) => {
        for (const names of [this.said.get("the draw"), this.said.get("Raffle")]) {
          const at = names?.length ? (among ?? []).findIndex(({ name }) => name === names[0]) : -1;
          if (at < 0) continue;
          names!.shift();
          return at;
        }
        return CRYPTO_DRAW.index(count);
      },
    },
    random: (about) => (about && this.number(about)) ?? Math.random(),
  };

  private number(about: PickedFor): ReturnType<Random> | undefined {
    if ("wheel" in about) return this.choice(about.wheel);
    if ("tried" in about) return this.tries ? this.choice(this.tries) : undefined;
    if ("heist" in about) {
      if (this.heistRolls !== null) return this.heistRolls;
      const names = this.said.get("Heist");
      return names && (names.includes(about.heist) ? 0 : 0.999);
    }
    if ("duel" in about) {
      const winner = this.said.get("Duel")?.shift();
      return winner === undefined ? undefined : winner === about.duel.from ? 0 : 0.999;
    }
    if ("reel" in about) {
      const at = this.reels.length > 0 ? about.reel.indexOf(this.reels.shift()!) : -1;
      return at < 0 ? undefined : nth(at, about.reel.length);
    }
    const spin = this.said.get("Slots")?.shift();
    return spin === undefined ? undefined : this.spun(spin.split(" "), about.slots);
  }
  private choice({ name, choices }: Extract<PickedFor, { wheel: unknown }>["wheel"]): number | undefined {
    const wanted = this.said.get(name)?.[0];
    const on = choices.filter(({ off }) => !off);
    const at = on.findIndex(({ label }) => label === wanted);
    if (at < 0) return undefined;
    this.said.get(name)!.shift();
    const shares = (of: typeof on): number => of.reduce((sum, one) => sum + one.shares, 0);
    return (shares(on.slice(0, at)) + on[at]!.shares / 2) / shares(on);
  }
  /** The reels a spin stops on, as the game asks for them: what it comes to first, and then what it needs to show that. */
  private spun([a = "", b = "", c = ""]: string[], { jackpot, three, two }: Extract<PickedFor, { slots: unknown }>["slots"]): number {
    const [first, second, third] = [1 / jackpot.oneIn, 1 / three.oneIn, 1 / two.oneIn];
    if (a === b && b === c) {
      this.reels = a.startsWith("7") ? [] : [a];
      return a.startsWith("7") ? first / 2 : first + second / 2;
    }
    const odd = a === b ? 2 : a === c ? 1 : b === c ? 0 : -1;
    if (odd < 0) {
      this.reels = [a, b, c];
      return (first + second + third + 1) / 2;
    }
    const all = [a, b, c];
    this.reels = [all[odd === 0 ? 1 : 0]!, all[odd]!, String(odd)];
    return first + second + third / 2;
  }
}
