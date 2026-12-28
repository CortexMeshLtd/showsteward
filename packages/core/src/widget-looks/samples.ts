/** Something to draw where nobody has followed or donated yet, or no counter is picked: the look preview's (preview.ts) and the layout demo's. */
const SAMPLES: Readonly<Record<string, Record<string, unknown>>> = {
  counter: { label: "Deaths", value: 12 },
  "latest-follower": { name: "mossy_owl" },
  "latest-donation": { name: "DeeDeeBricks", amount: "£5.00" },
};

/** Undefined where the widget has something of its own to show, or none is made up for its kind. */
export function sampleValues(type: string, props: Readonly<Record<string, unknown>>): Record<string, unknown> | undefined {
  const value = type === "counter" ? props.value : props.name;
  return value === undefined || value === null || value === "" ? SAMPLES[type] : undefined;
}
