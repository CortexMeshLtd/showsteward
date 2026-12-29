/**
 * S-13 "Costs points" (decision record 60): a command's price in viewer points, in the editor's "When it runs"
 * card (audit mock-up commands-editor-steps, UX-001): the switch, the price and currency on one line, and the
 * words for when they can't afford it behind "Words when short". Off to start with; taken only once everything
 * else let the command run. With viewer points off (S-50) it is greyed and the command runs for free. Channel
 * rewards never get one: they are paid with Twitch's own points.
 */
import { useId, useState, type ReactElement, type RefObject } from "react";
import { COMMAND_PRICE_WORDS, commandPriceShortLine, POINTS_LIMITS, type CommandPrice, type PointsState } from "@showsteward/protocol";
import { Button, Switch } from "@showsteward/ui";
import { ErrorLine, invalidProps } from "./commands-ui.js";
import { readWhole } from "../points/points-format.js";
import { VarText } from "../shell/var-text.js";

/** The section as typed: the amount stays text until it is saved. */
export interface PriceForm {
  on: boolean;
  amount: string;
  currency: string;
  short: string;
}

const START_AMOUNT = 100;

/** The form for a command's price, or a new one (off, 100, the first currency, the ready-made line). */
export function priceFormOf(price: CommandPrice | null | undefined, name: string): PriceForm {
  if (price) return { on: price.on, amount: String(price.amount), currency: price.currency, short: price.short };
  return { on: false, amount: String(START_AMOUNT), currency: "", short: name ? commandPriceShortLine(name) : "" };
}

/** Why the price can't be saved, or null. Only asked while it is on. */
export function priceProblem(form: PriceForm): string | null {
  if (!form.on) return null;
  const n = readWhole(form.amount);
  return n === null || n < 1 || n > POINTS_LIMITS.points ? `The price: write a whole number from 1 to ${POINTS_LIMITS.points.toLocaleString("en-GB")}.` : null;
}

/**
 * What commands.save gets: the price while on, or off but kept when the command had one (so switching it back
 * on brings it back). Missing for a command that never had one.
 */
export function priceOut(form: PriceForm, had: CommandPrice | null | undefined, firstCurrency: string): CommandPrice | undefined {
  if (!form.on && !had) return undefined;
  const n = readWhole(form.amount);
  const amount = n !== null && n >= 1 && n <= POINTS_LIMITS.points ? n : (had?.amount ?? START_AMOUNT);
  return { on: form.on, amount, currency: form.currency || had?.currency || firstCurrency, short: form.short };
}

const WORD_HELP: Readonly<Record<(typeof COMMAND_PRICE_WORDS)[number], string>> = {
  user: "Who used the command",
  price: "The price",
  currency: "Your currency's name",
  balance: "What they have",
};

export function CommandPriceSection({
  form,
  name,
  points,
  editable,
  error,
  errorId,
  amountBox,
  onChange,
}: {
  form: PriceForm;
  /** The command's name without "!", for the ready-made line. */
  name: string;
  points: PointsState | null;
  editable: boolean;
  error: string | undefined;
  errorId: string;
  amountBox: RefObject<HTMLInputElement | null>;
  /** `now`: save at once (a switch or a choice), else once its box is left. */
  onChange: (next: PriceForm, now: boolean) => void;
}): ReactElement {
  const [wordsOpen, setWordsOpen] = useState(false);
  const wordsId = useId();
  const off = points !== null && !points.on;
  const disabled = !editable || off;
  const currencies = points?.currencies ?? [];
  const currency = form.currency || currencies[0]?.id || "";
  const set = (patch: Partial<PriceForm>, now: boolean): void => onChange({ ...form, currency, ...patch }, now);
  const amountRow = (
    <>
      <input
        ref={amountBox}
        className="input num cmd-price-amount"
        inputMode="numeric"
        aria-label="Price"
        value={form.amount}
        disabled={disabled}
        {...invalidProps(errorId, error)}
        onChange={(e) => set({ amount: e.currentTarget.value }, false)}
      />
      <select
        className="select cmd-price-currency"
        aria-label="Currency"
        value={currency}
        disabled={disabled}
        onChange={(e) => set({ currency: e.currentTarget.value }, true)}
      >
        {currencies.length === 0 && <option value={currency}>Coins</option>}
        {currencies.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
    </>
  );
  return (
    <div className={off ? "cmd-price compact is-off" : "cmd-price compact"}>
      <span className="cmd-when-label">Costs points</span>
      <div className="row wrap cmd-when-line">
        <Switch
          label="Costs points"
          title={off ? "Viewer points are off" : "Taken once the checks pass. If anything stops it, it costs nothing. You and your mods pay too."}
          on={form.on}
          disabled={disabled}
          onChange={(on) => set({ on, short: on && !form.short && name ? commandPriceShortLine(name) : form.short }, true)}
        />
        {form.on ? amountRow : !off && <span className="small muted">Free</span>}
        {off && <span className="small muted">Viewer points are off</span>}
        {form.on && (
          <Button
            label="Words when short"
            variant="ghost"
            size="sm"
            aria-expanded={wordsOpen}
            aria-controls={wordsId}
            onClick={() => setWordsOpen(!wordsOpen)}
          />
        )}
      </div>
      <ErrorLine id={errorId} text={error} />
      {form.on && wordsOpen && (
        <div id={wordsId} className="field cmd-price-short">
          <VarText
            label="When they can't afford it"
            value={form.short}
            maxLength={POINTS_LIMITS.line}
            disabled={disabled}
            chipsClassName="cmd-price-words"
            values={COMMAND_PRICE_WORDS.map((w) => ({ token: `{${w}}`, help: WORD_HELP[w] }))}
            onChange={(text) => set({ short: text.slice(0, POINTS_LIMITS.line) }, false)}
            onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
          />
          <span className="help">Left empty, nothing is said and the command quietly doesn&apos;t run.</span>
        </div>
      )}
    </div>
  );
}
