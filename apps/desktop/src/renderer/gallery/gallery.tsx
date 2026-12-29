/**
 * The design-system gallery: every component in every state, dark and light side by side, in
 * the real window. Development only (route #gallery, Ctrl+Shift+G); loaded on demand, so it
 * costs the dashboard nothing. Each section is drawn once per theme, so ids never clash.
 */
import { useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from "react";
import {
  ART_TONES,
  ArtThumb,
  Badge,
  Banner,
  Button,
  Chip,
  COLOR_TOKENS,
  composite,
  CONTRAST_PAIRS,
  contrastRatio,
  EmptyState,
  Field,
  HealthChip,
  HealthPill,
  Icon,
  ICON_NAMES,
  NavItem,
  parseColor,
  Progress,
  RailItem,
  Segmented,
  Slider,
  Stage,
  Tabs,
  THEMES,
  TINT_TOKENS,
  Tooltip,
  useConfirm,
  useToaster,
  type ButtonVariant,
  type ConfirmOptions,
  type Rgba,
  type Theme,
} from "@showsteward/ui";

const Spec = ({ cap, children }: { cap: string; children?: ReactNode }): ReactElement => (
  <div className="g-spec">
    {children}
    <span className="g-cap">{cap}</span>
  </div>
);
const Row = ({ children }: { children: ReactNode }): ReactElement => <div className="g-row">{children}</div>;
const nothing = (): void => undefined;

interface SectionSpec {
  title: string;
  note: string;
  Pane: (props: { theme: Theme }) => ReactElement;
}

// ---------- tokens ----------

interface ContrastRow {
  pair: (typeof CONTRAST_PAIRS)[number];
  ratio: number;
  pass: boolean;
}

function ColourPane(): ReactElement {
  const details = useRef<HTMLDetailsElement>(null);
  const [rows, setRows] = useState<ContrastRow[] | null>(null);
  // Measures every contrast pair from the computed colours of this pane, once it is on the page.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const host = details.current;
      if (!host) return;
      const probe = document.createElement("i");
      probe.setAttribute("aria-hidden", "true");
      host.append(probe);
      const read = (token: string): Rgba => {
        probe.style.setProperty("color", `var(${token})`);
        return parseColor(getComputedStyle(probe).color) ?? { r: 0, g: 0, b: 0, a: 1 };
      };
      setRows(
        CONTRAST_PAIRS.map((pair) => {
          const under = pair.over ? read(pair.over) : undefined;
          const bg = under ? composite(read(pair.on), under) : read(pair.on);
          const ratio = contrastRatio(composite(read(pair.fg), bg), bg);
          return { pair, ratio, pass: ratio >= pair.min };
        }),
      );
      probe.remove();
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  const fails = rows?.filter((r) => !r.pass).length ?? 0;
  const summary = !rows
    ? "Contrast: measuring…"
    : fails === 0
      ? `Contrast: all ${rows.length} pairs pass WCAG 2.2 AA (open for the figures)`
      : `Contrast: ${fails} of ${rows.length} pairs fail AA (open for the figures)`;
  return (
    <>
      <div className="g-swatches">
        {[...COLOR_TOKENS, ...TINT_TOKENS].map((token) => (
          <div className="g-swatch" key={token}>
            <i style={{ background: `var(${token})` }} />
            <code>{token}</code>
          </div>
        ))}
      </div>
      <details ref={details}>
        <summary>{summary}</summary>
        <table className="g-contrast">
          <thead>
            <tr>
              <th>Pair</th>
              <th>Sample</th>
              <th>Ratio</th>
              <th>Needs</th>
              <th>Result</th>
            </tr>
          </thead>
          <tbody>
            {rows?.map(({ pair, ratio, pass }, i) => (
              <tr key={i}>
                <td>
                  <code>{pair.fg}</code>
                  {" on "}
                  <code>{pair.on}</code>
                  {pair.over ? <span className="dim">{` over ${pair.over}`}</span> : null}
                  <div className="dim small">{pair.use}</div>
                </td>
                <td>
                  <span
                    className="sample"
                    style={{
                      color: `var(${pair.fg})`,
                      background: pair.over ? `linear-gradient(var(${pair.on}), var(${pair.on})), var(${pair.over})` : `var(${pair.on})`,
                    }}
                  >
                    Aa
                  </span>
                </td>
                <td className="num">{`${ratio.toFixed(2)}:1`}</td>
                <td className="num">{`${pair.min}:1`}</td>
                <td>
                  {pass ? (
                    <Chip tone="good" icon="check">
                      AA
                    </Chip>
                  ) : (
                    <Chip tone="bad" icon="alert">
                      Fails
                    </Chip>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </>
  );
}

const TypePane = (): ReactElement => (
  <>
    <Spec cap="h1 · 24 / 650">
      <h1>Status</h1>
    </Spec>
    <Spec cap="h2 · 17 / 650">
      <h2>Background service</h2>
    </Spec>
    <Spec cap="h3 · 14 / 650">
      <h3>Health checks</h3>
    </Spec>
    <Spec cap="h4 · 12 / 650, capitals">
      <h4>Connections</h4>
    </Spec>
    <Spec cap="body · 14">
      <p>ShowSteward keeps trying to reconnect by itself.</p>
    </Spec>
    <Spec cap=".muted · .dim · .small">
      <p>
        <span className="muted">Secondary text</span>
        {" · "}
        <span className="dim">hint text</span>
        {" · "}
        <span className="small">small print</span>
      </p>
    </Spec>
    <Spec cap=".num · code · link">
      <p>
        <span className="num">1:42:07 · 4,812</span>
        {" · "}
        <code>http://127.0.0.1:4777/</code>
        {" · "}
        <a href="#gallery">a link</a>
      </p>
    </Spec>
    <Spec cap=".brand (wordmark)">
      <span className="brand">ShowSteward</span>
    </Spec>
  </>
);

const SpacePane = (): ReactElement => (
  <>
    <Row>
      {(["--space-1", "--space-2", "--space-3", "--space-4", "--space-5", "--space-6", "--space-7"] as const).map((t) => (
        <Spec cap={t} key={t}>
          <div className="g-bar" style={{ width: `var(${t})` }} />
        </Spec>
      ))}
    </Row>
    <Row>
      {(["--r-xs", "--r-sm", "--r", "--r-lg"] as const).map((t) => (
        <Spec cap={t} key={t}>
          <div className="g-radius" style={{ borderRadius: `var(${t})` }} />
        </Spec>
      ))}
    </Row>
    <Row>
      <Spec cap="floating layer: --shadow">
        <div className="toast">Shadow</div>
      </Spec>
      <Spec cap="motion">
        <span className="muted small">120 / 150 / 180 ms; off with reduced motion</span>
      </Spec>
    </Row>
  </>
);

const IconsPane = (): ReactElement => (
  <>
    <div className="g-icons">
      {ICON_NAMES.map((name) => (
        <div key={name}>
          <Icon name={name} />
          {name}
        </div>
      ))}
    </div>
    <Row>
      <Spec cap="sm">
        <Icon name="bell" size="sm" />
      </Spec>
      <Spec cap="md">
        <Icon name="bell" />
      </Spec>
      <Spec cap="lg">
        <Icon name="bell" size="lg" />
      </Spec>
      <Spec cap="xl">
        <Icon name="bell" size="xl" />
      </Spec>
    </Row>
  </>
);

// ---------- controls ----------

function ButtonsPane(): ReactElement {
  const toaster = useToaster();
  const [saving, setSaving] = useState(false);
  const [testMode, setTestMode] = useState(false);
  const variants: ButtonVariant[] = ["default", "primary", "ghost", "danger"];
  const cols = ["Rest", "Hover", "Pressed", "Focus", "Disabled", "Busy"];
  const name = (variant: ButtonVariant): string => (variant === "default" ? "Button" : variant[0]!.toUpperCase() + variant.slice(1));
  return (
    <>
      <div className="g-matrix">
        <span />
        {cols.map((c) => (
          <span className="g-cap" key={c}>
            {c}
          </span>
        ))}
        {variants.map((variant) => [
          <span className="g-cap" key={`${variant}-cap`}>
            {variant}
          </span>,
          <Button key={`${variant}-rest`} label={name(variant)} variant={variant} />,
          <Button key={`${variant}-hover`} label={name(variant)} variant={variant} data-preview="hover" />,
          <Button key={`${variant}-active`} label={name(variant)} variant={variant} data-preview="active" />,
          <Button key={`${variant}-focus`} label={name(variant)} variant={variant} data-preview="focus" />,
          <Button key={`${variant}-disabled`} label="Disabled" variant={variant} disabled />,
          <Button key={`${variant}-busy`} label={name(variant)} variant={variant} busy />,
        ])}
      </div>
      <h4>Sizes</h4>
      <Row>
        <Spec cap="sm">
          <Button label="Small" size="sm" icon="plus" />
        </Spec>
        <Spec cap="md">
          <Button label="Medium" icon="plus" />
        </Spec>
        <Spec cap="lg">
          <Button label="Large" size="lg" variant="primary" />
        </Spec>
      </Row>
      <h4>Icon only (tooltip on hover or focus)</h4>
      <Row>
        {(["sm", "md", "lg"] as const).map((size) => (
          <Spec cap={`icon ${size}`} key={size}>
            <Tooltip text="Refresh">
              <Button label="Refresh" icon="refresh" iconOnly size={size} variant="ghost" />
            </Tooltip>
          </Spec>
        ))}
        <Spec cap="icon, bordered">
          <Tooltip text="More">
            <Button label="More" icon="more" iconOnly />
          </Tooltip>
        </Spec>
      </Row>
      <h4>Toggle and live busy</h4>
      <Row>
        <Spec cap="toggle (aria-pressed)">
          <Button label="Test mode" icon="zap" pressed={testMode} onClick={() => setTestMode(!testMode)} />
        </Spec>
        <Spec cap="toggle, on">
          <Button label="Test mode" icon="zap" pressed />
        </Spec>
        <Spec cap="click: busy, then a toast">
          <Button
            label="Save"
            variant="primary"
            icon="check"
            busy={saving}
            onClick={() => {
              setSaving(true);
              setTimeout(() => {
                setSaving(false);
                toaster.show({ kind: "done", title: "Saved" });
              }, 1500);
            }}
          />
        </Spec>
      </Row>
    </>
  );
}

const SegmentedPane = (): ReactElement => (
  <Row>
    <Spec cap="layouts">
      <Segmented label="Layout" options={[{ label: "Landscape" }, { label: "Portrait" }, { label: "Compact" }]} />
    </Spec>
    <Spec cap="with a disabled option">
      <Segmented label="Log" options={[{ label: "Warnings" }, { label: "Everything" }, { label: "Debug", disabled: true }]} />
    </Spec>
  </Row>
);

const TabsPane = (): ReactElement => (
  <div className="panel">
    <Tabs
      label="Example tabs"
      tabs={["General", "Alerts", "Sounds", "Advanced"].map((name, i) => ({
        label: name,
        disabled: i === 3,
        panel: <p className="muted">{`${name} settings would be here.`}</p>,
      }))}
    />
  </div>
);

const InputsPane = (): ReactElement => (
  <>
    <div className="grid g2">
      <Field label="Channel name" help="As it appears in your Twitch address.">
        <input className="input" defaultValue="comedymonkey" />
      </Field>
      <Field label="Placeholder">
        <input className="input" placeholder="Find someone" />
      </Field>
      <Field label="Focus">
        <input className="input" defaultValue="Focused" data-preview="focus" />
      </Field>
      <Field label="Overlay port" error="Use a port from 1024 to 65535.">
        <input className="input" defaultValue="80" inputMode="numeric" />
      </Field>
      <Field label="Disabled">
        <input className="input" defaultValue="Can't change this" disabled />
      </Field>
      <Field label="Read only">
        <input className="input" defaultValue="Copy me" readOnly />
      </Field>
      <Field label="Profile">
        <select className="select">
          <option>Main</option>
          <option>Charity weekend</option>
        </select>
      </Field>
      <Field label="Select, disabled">
        <select className="select" disabled>
          <option>Main</option>
        </select>
      </Field>
    </div>
    <div className="search">
      <Icon name="search" size="sm" />
      <input className="input" placeholder="Search" aria-label="Search" />
    </div>
    <Field label="Message">
      <textarea className="input" rows={3} defaultValue="Thanks for the raid!" />
    </Field>
  </>
);

function ChecksPane(): ReactElement {
  const radioName = `radio-${useId()}`;
  const switchId = `sw-${useId()}`;
  const box = (label: string, props: { defaultChecked?: boolean; disabled?: boolean } = {}, focus = false): ReactElement => (
    <label className="check" key={label}>
      <input className="box" type="checkbox" {...props} data-preview={focus ? "focus" : undefined} />
      {label}
    </label>
  );
  const radio = (label: string, props: { defaultChecked?: boolean; disabled?: boolean } = {}): ReactElement => (
    <label className="check" key={label}>
      <input className="radio" type="radio" name={radioName} {...props} />
      {label}
    </label>
  );
  const sw = (label: string, props: { defaultChecked?: boolean; disabled?: boolean } = {}, focus = false): ReactElement => (
    <label className="check" key={label}>
      <input className="switch" type="checkbox" role="switch" {...props} data-preview={focus ? "focus" : undefined} />
      {label}
    </label>
  );
  return (
    <>
      <Row>
        {box("Off")}
        {box("On", { defaultChecked: true })}
        <label className="check">
          <input
            className="box"
            type="checkbox"
            ref={(el) => {
              if (el) el.indeterminate = true;
            }}
          />
          Some
        </label>
        {box("Focus", {}, true)}
        {box("Disabled", { disabled: true })}
        {box("Disabled on", { disabled: true, defaultChecked: true })}
      </Row>
      <div className="g-row" role="radiogroup" aria-label="Example radios">
        {radio("Off")}
        {radio("On", { defaultChecked: true })}
        {radio("Disabled", { disabled: true })}
      </div>
      <Row>
        {sw("Off")}
        {sw("On", { defaultChecked: true })}
        {sw("Focus", {}, true)}
        {sw("Disabled", { disabled: true })}
        {sw("Disabled on", { disabled: true, defaultChecked: true })}
      </Row>
      <div className="card">
        <div className="setting">
          <div className="grow">
            <label htmlFor={switchId}>Slow mode</label>
            <span>10 seconds between messages</span>
          </div>
          <input className="switch" type="checkbox" role="switch" defaultChecked id={switchId} />
        </div>
        <div className="setting">
          <div className="grow">
            <b>Followers only</b>
            <span>Any follow age</span>
          </div>
          <input className="switch" type="checkbox" role="switch" aria-label="Followers only" />
        </div>
      </div>
    </>
  );
}

const SlidersPane = (): ReactElement => {
  const make = (label: string, value: number, extra: { disabled?: boolean } = {}, className = "slider", focus = false): ReactElement => (
    <Spec cap={label} key={label}>
      <div className="row">
        <Icon name="music" size="sm" />
        <Slider className={className} min={0} max={100} defaultValue={value} aria-label={label} {...extra} data-preview={focus ? "focus" : undefined} />
      </div>
    </Spec>
  );
  return (
    <div className="grid g2">
      {make("Music volume", 40)}
      {make("Accent fill", 70, {}, "slider accent")}
      {make("Focus", 55, {}, "slider", true)}
      {make("Disabled", 30, { disabled: true })}
    </div>
  );
};

// ---------- surfaces ----------

function PanelsPane(): ReactElement {
  const name = `pick-${useId()}`;
  const pick = (title: string, text: string, checked = false): ReactElement => (
    <label className="card pick" key={title}>
      <input className="sr-only" type="radio" name={name} defaultChecked={checked} />
      <b>{title}</b>
      <p className="small muted">{text}</p>
    </label>
  );
  return (
    <>
      <section className="panel">
        <div className="panel-head">
          <h3>Chat</h3>
          <Chip>Slow 10s</Chip>
          <span className="spacer" />
          <Button label="Chatters" icon="list" size="sm" variant="ghost" />
          <Tooltip text="Panel options">
            <Button label="Panel options" icon="more" iconOnly size="sm" variant="ghost" />
          </Tooltip>
        </div>
        <div className="panel-body">
          <p className="muted">Panel body with --pad padding.</p>
        </div>
      </section>
      <div className="card">
        <h3>A card</h3>
        <p className="muted small">Cards group a few related things.</p>
      </div>
      <div className="grid g3">
        {pick("Marquee", "Cinema sign", true)}
        {pick("Clean", "Minimal, see-through")}
        {pick("Neon", "High energy")}
      </div>
      <div className="grid g3">
        <div className="tile">
          <span>Passed</span>
          <b>9</b>
          <small>checked a minute ago</small>
        </div>
        <div className="tile warn">
          <span>Warnings</span>
          <b>2</b>
          <small>nothing is broken</small>
        </div>
        <div className="tile bad">
          <span>Problems</span>
          <b>1</b>
          <small>OBS is closed</small>
        </div>
      </div>
      <Row>
        <div className="stat">
          <b>128</b>
          <span>viewers</span>
        </div>
        <div className="stat">
          <b>4,812</b>
          <span>followers</span>
        </div>
      </Row>
    </>
  );
}

const ART_ICONS = ["heart", "star", "repeat", "gift", "zap", "send", "dollar", "sparkle"] as const;

const ArtPane = (): ReactElement => (
  <>
    <Row>
      {ART_TONES.map((tone, i) => (
        <Spec cap={tone} key={tone}>
          <ArtThumb icon={ART_ICONS[i % ART_ICONS.length] ?? "zap"} tone={tone} />
        </Spec>
      ))}
    </Row>
    <Row>
      <Spec cap="width 128, lg icon">
        <ArtThumb icon="zap" tone="c" width={128} iconSize="lg" />
      </Spec>
      <Spec cap="faded">
        <ArtThumb icon="zap" tone="c" faded />
      </Spec>
    </Row>
    <div className="grid g2">
      <Spec cap="stage: game">
        <Stage />
      </Spec>
      <Spec cap="stage: plain">
        <Stage backdrop="plain" />
      </Spec>
    </div>
  </>
);

const ListPane = (): ReactElement => (
  <div className="panel">
    <ul className="list">
      <li className="item">
        <Icon name="obs" className="lead" />
        <div className="grow">
          <div className="t">OBS</div>
          <div className="s">33.0.3 connected</div>
        </div>
        <HealthChip state="ok" />
      </li>
      <li className="item" data-preview="hover">
        <Icon name="music" className="lead" />
        <div className="grow">
          <div className="t">Hovered row</div>
          <div className="s">Background lifts on hover</div>
        </div>
        <HealthChip state="degraded" />
      </li>
      <li>
        <button className="item hover" type="button" aria-current="true">
          <Icon name="tv" className="lead" />
          <div className="grow">
            <div className="t">Selected row</div>
            <div className="s">A pink edge marks it</div>
          </div>
        </button>
      </li>
      <li className="item">
        <Icon name="plug" className="lead" />
        <div className="grow">
          <div className="t">Plex</div>
          <div className="s">"Attic" is offline. Local music still plays.</div>
        </div>
        <HealthChip state="failed" />
        <Button label="Fix" size="sm" />
      </li>
    </ul>
  </div>
);

// ---------- status ----------

const StatusPane = (): ReactElement => (
  <>
    <Row>
      <Spec cap="dots">
        <span className="row">
          {["", "good", "warn", "bad", "info", "live"].map((t) => (
            <span key={t} className={t ? `dot ${t}` : "dot"} />
          ))}
        </span>
      </Spec>
    </Row>
    <Row>
      <Chip>Neutral</Chip>
      <Chip tone="good" icon="check">
        Good
      </Chip>
      <Chip tone="warn" icon="alert">
        Warning
      </Chip>
      <Chip tone="bad" icon="alert">
        Problem
      </Chip>
      <Chip tone="info" icon="info">
        Info
      </Chip>
      <Chip tone="accent" dot>
        Live
      </Chip>
    </Row>
    <Row>
      <Spec cap="health check: ok">
        <HealthChip state="ok" />
      </Spec>
      <Spec cap="degraded">
        <HealthChip state="degraded" />
      </Spec>
      <Spec cap="failed">
        <HealthChip state="failed" />
      </Spec>
    </Row>
    <Row>
      <Spec cap="top-bar pill: ok">
        <HealthPill state="ok" />
      </Spec>
      <Spec cap="degraded">
        <HealthPill state="degraded" />
      </Spec>
      <Spec cap="failed">
        <HealthPill state="failed" />
      </Spec>
      <Spec cap="reconnecting">
        <span className="health warn">
          <span className="spinner sm" />
          Reconnecting…
        </span>
      </Spec>
    </Row>
    <Row>
      <Badge kind="mod">mod</Badge>
      <Badge kind="vip">vip</Badge>
      <Badge kind="sub">sub</Badge>
      <Badge kind="host">you</Badge>
      <Badge kind="new">first message</Badge>
      <Badge>bot</Badge>
    </Row>
    <div className="grid g2">
      <Spec cap="progress 30%">
        <Progress value={0.3} label="Downloading update" />
      </Spec>
      <Spec cap="progress 75%">
        <Progress value={0.75} label="Scanning library" />
      </Spec>
    </div>
    <Row>
      <Spec cap="key">
        <span>
          <kbd className="kbd">Ctrl</kbd>
          {" + "}
          <kbd className="kbd">Shift</kbd>
          {" + "}
          <kbd className="kbd">G</kbd>
        </span>
      </Spec>
      <Spec cap="spinner">
        <span className="spinner" />
      </Spec>
    </Row>
  </>
);

const BannersPane = (): ReactElement => (
  <>
    <Banner
      tone="info"
      title="Found V1 on this PC"
      text="11 commands, 6 alerts, 2 music folders and your playlists."
      actions={<Button label="Import" size="sm" />}
    />
    <Banner tone="good" title="OBS is connected" text="Both ShowSteward sources are in place." />
    <Banner
      tone="warn"
      icon="wifi"
      title="The background service is not answering"
      text="ShowSteward keeps trying to reconnect by itself."
      actions={<Button label="Details" size="sm" variant="ghost" />}
    />
    <Banner
      tone="bad"
      title="The overlay server is not running"
      text="Port 4777 is in use by another program."
      actions={<Button label="Choose another port" size="sm" />}
    />
    <Banner tone="neutral" title="Neutral" text="For notes that are neither good nor bad." />
    <Spec cap="strip">
      <Banner tone="warn" icon="zap" title="Test mode is on" text="Alerts and commands play, but nothing is sent to Twitch." className="strip" />
    </Spec>
  </>
);

// ---------- floating layers ----------

function ToastsPane({ theme }: { theme: Theme }): ReactElement {
  const toaster = useToaster();
  return (
    <>
      <div className="toasts static">
        <button className="btn sm" type="button">
          2 more
        </button>
        <div className="toast good">
          <Icon name="check" />
          <div className="grow">
            <b>Layout saved</b>
          </div>
        </div>
        <div className="toast info">
          <Icon name="info" />
          <div className="grow">
            <b>Rookwood is raiding with 34 viewers</b>
            <span>The raid alert is playing now.</span>
          </div>
        </div>
        <div className="toast warn">
          <Icon name="alert" />
          <div className="grow">
            <b>The next track can't be played</b>
            <span>The file for "Kettle Weather" has moved.</span>
          </div>
          <Button label="Skip it" size="sm" />
        </div>
        <div className="toast bad">
          <Icon name="alert" />
          <div className="grow">
            <b>The alert sound could not play</b>
            <span>The file "airhorn.mp3" has moved.</span>
          </div>
          <Button label="Find file" size="sm" />
          <Button label="Dismiss" icon="x" iconOnly size="sm" variant="ghost" />
        </div>
      </div>
      {theme === "dark" ? (
        <Row>
          <Button label="Done" size="sm" onClick={() => toaster.show({ kind: "done", title: "Command !gg saved" })} />
          <Button
            label="Info"
            size="sm"
            onClick={() => toaster.show({ kind: "info", title: "Rookwood is raiding with 34 viewers", text: "The raid alert is playing now." })}
          />
          <Button
            label="Warning"
            size="sm"
            onClick={() => toaster.show({ kind: "warning", title: "The next track can't be played", action: { label: "Skip it", run: nothing } })}
          />
          <Button
            label="Problem"
            size="sm"
            onClick={() =>
              toaster.show({
                kind: "problem",
                title: "The alert sound could not play",
                text: "The file has moved.",
                action: { label: "Find file", run: nothing },
              })
            }
          />
          <Button
            label="Five at once"
            size="sm"
            onClick={() => ["One", "Two", "Three", "Four", "Five"].forEach((t) => toaster.show({ kind: "info", title: `Toast ${t}` }))}
          />
        </Row>
      ) : (
        <p className="small muted">Live toasts follow the window's theme; the buttons are in the dark pane.</p>
      )}
    </>
  );
}

function DialogsPane(): ReactElement {
  const toaster = useToaster();
  const [confirm, confirmDialog] = useConfirm();
  const ask = async (button: HTMLElement, options: ConfirmOptions, done: string): Promise<void> => {
    const ok = await confirm({ ...options, host: button.closest<HTMLElement>("[data-theme]") ?? undefined });
    toaster.show({ kind: ok ? "done" : "info", title: ok ? done : "Cancelled" });
  };
  return (
    <>
      <div className="dialog static" role="group" aria-label="Dialog preview">
        <h2>Delete the command !hydrate?</h2>
        <p>Viewers who type !hydrate will get no reply. Its count of 318 uses is removed too.</p>
        <div className="row end">
          <Button label="Cancel" variant="ghost" data-preview="focus" />
          <Button label="Delete command" variant="danger" icon="trash" />
        </div>
      </div>
      <Row>
        <Spec cap="removes something: red">
          <Button
            label="Ban someone…"
            variant="danger"
            icon="trash"
            onClick={(event) =>
              void ask(
                event.currentTarget,
                {
                  title: "Ban mossy_owl?",
                  body: "They won't be able to chat until you unban them, and their recent messages will be removed.",
                  confirmLabel: "Ban",
                  icon: "trash",
                },
                "Banned mossy_owl (not really)",
              )
            }
          />
        </Spec>
        <Spec cap="starts something: pink action">
          <Button
            label="Start a raid…"
            onClick={(event) =>
              void ask(
                event.currentTarget,
                {
                  title: "Raid Rookwood?",
                  body: "Your 128 viewers will be sent to Rookwood's channel in about 10 seconds.",
                  confirmLabel: "Start raid",
                  tone: "primary",
                },
                "Raid started (not really)",
              )
            }
          />
        </Spec>
      </Row>
      {confirmDialog}
    </>
  );
}

const TooltipsPane = (): ReactElement => (
  <>
    <Row>
      <Spec cap="tooltip">
        <span className="tooltip static">Copy address</span>
      </Spec>
      <Spec cap="coach tip">
        <span className="tip static">Drag a panel by its header. Drag edges to resize.</span>
      </Spec>
    </Row>
    <Row>
      <Spec cap="hover or Tab to me">
        <Tooltip text="Copy address">
          <Button label="Copy address" icon="copy" iconOnly />
        </Tooltip>
      </Spec>
      <Spec cap="tooltip that adds a description">
        <Tooltip text="Checks every connection now instead of waiting a minute">
          <Button label="Run checks again" icon="refresh" size="sm" />
        </Tooltip>
      </Spec>
    </Row>
  </>
);

const MenuPane = (): ReactElement => (
  <div className="menu" role="group" aria-label="Menu preview">
    <h4 className="row">mossy_owl</h4>
    <button type="button">
      <Icon name="edit" />
      Reply
    </button>
    <button type="button">
      <Icon name="copy" />
      Copy message
    </button>
    <hr />
    <button className="danger" type="button">
      <Icon name="trash" />
      Delete message
    </button>
  </div>
);

const EmptyPane = (): ReactElement => (
  <div className="card">
    <EmptyState
      icon="bell"
      title="No alerts yet"
      text="Alerts play on stream when someone follows, subscribes, cheers or raids."
      action={<Button label="Add an alert" variant="primary" icon="plus" />}
    />
  </div>
);

// ---------- navigation and frame ----------

const NavigationPane = (): ReactElement => (
  <div className="g-nav-demo">
    <nav className="rail" aria-label="Rail example">
      <RailItem label="Dashboard" icon="home" current onSelect={nothing} />
      <RailItem label="Alerts" icon="bell" onSelect={nothing} data-preview="hover" />
      <RailItem label="Commands" icon="command" onSelect={nothing} />
      <RailItem label="Mixer" icon="sliders" disabledReason="not on this computer" />
      <RailItem label="Reward requests, 3 waiting" icon="award" count={3} onSelect={nothing} />
      <RailItem label="Update ready" icon="download" pip onSelect={nothing} />
      <RailItem label="Studio" icon="settings" onSelect={nothing} />
    </nav>
    <nav className="sidebar" aria-label="Sidebar example">
      <h4>Stream</h4>
      <ul>
        <li>
          <NavItem label="Home" icon="home" current onSelect={nothing} />
        </li>
        <li>
          <NavItem label="Alerts (hover)" icon="bell" onSelect={nothing} data-preview="hover" />
        </li>
        <li>
          <NavItem label="Commands" icon="command" onSelect={nothing} />
        </li>
      </ul>
      <h4>Look</h4>
      <ul>
        <li>
          <NavItem label="Overlays" icon="layers" external onSelect={nothing} />
        </li>
        <li>
          <NavItem label="Appearance" icon="palette" disabledReason="Comes in a later version" />
        </li>
      </ul>
      <h4>Connections</h4>
      <ul>
        <li>
          <NavItem label="OBS" icon="obs" chip={{ text: "1", tone: "warn" }} onSelect={nothing} />
        </li>
        <li>
          <NavItem label="Twitch" icon="tv" onSelect={nothing} />
        </li>
      </ul>
    </nav>
  </div>
);

const FramePane = (): ReactElement => (
  <div className="window g-frame">
    <div className="titlebar">
      <span className="brand">ShowSteward</span>
      <span className="title">comedymonkey · Minecraft</span>
    </div>
    <div className="window-body">
      <nav className="rail" aria-label="Frame example">
        <RailItem label="Dashboard" icon="home" current onSelect={nothing} />
        <RailItem label="Alerts" icon="bell" onSelect={nothing} />
        <span className="spacer" />
        <RailItem label="Studio" icon="settings" onSelect={nothing} />
      </nav>
      <div className="main-col">
        <div className="topbar">
          <Chip tone="accent" dot>
            LIVE 1:42:07
          </Chip>
          <div className="stat">
            <b>128</b>
            <span>viewers</span>
          </div>
          <span className="spacer" />
          <HealthPill state="ok" />
        </div>
        <div className="content">
          <div className="content-head">
            <div className="grow">
              <h1>Status</h1>
              <p>Content area with its heading.</p>
            </div>
          </div>
          <div className="card">A card in the content area.</div>
        </div>
      </div>
    </div>
  </div>
);

const SECTIONS: readonly SectionSpec[] = [
  {
    title: "Colour",
    note: "Every colour role, then the contrast of each pair that matters, measured live from this page against WCAG 2.2 AA.",
    Pane: ColourPane,
  },
  { title: "Type", note: "The system UI face (Segoe UI Variable on Windows), tabular figures for counts and timers.", Pane: TypePane },
  { title: "Space, shape, depth", note: "Spacing steps, radii (8 px controls, 12 px dialogs), and shadows only on floating layers.", Pane: SpacePane },
  { title: "Icons", note: "Drawn for ShowSteward on a 24 px grid (from the mock-ups). Sizes sm 14, md 18, lg 24, xl 40.", Pane: IconsPane },
  { title: "Buttons", note: "Variants in every state. Busy keeps the size and ignores clicks. Try the live one at the end.", Pane: ButtonsPane },
  { title: "Segmented control", note: "A single choice among a few. Arrow keys move and choose.", Pane: SegmentedPane },
  { title: "Tabs", note: "Arrow keys move between tabs and show their panel; Home and End jump to the ends.", Pane: TabsPane },
  { title: "Text inputs", note: "Label above, help or error below, tied to the input for screen readers.", Pane: InputsPane },
  {
    title: "Checkboxes, radios, switches",
    note: "Native inputs, so Space toggles and labels work. The switch is a checkbox with role=switch.",
    Pane: ChecksPane,
  },
  { title: "Sliders", note: "Native range inputs; arrow keys step. The filled part follows the value.", Pane: SlidersPane },
  { title: "Panels, cards, tiles", note: "Panels hold dashboard and settings content; pick cards are choices (radio inputs inside labels).", Pane: PanelsPane },
  {
    title: "Art and preview stage",
    note: "Art thumbnails stand for an animation, a set or a pack (16:9, in the mock-ups' colours); the stage is the box a preview plays in.",
    Pane: ArtPane,
  },
  { title: "List rows", note: "Rows in a panel: plain, hovered, selected (aria-current), and rows you can act on.", Pane: ListPane },
  { title: "Status", note: "Status is never colour alone: pills carry a word and an icon. Health states: ok, degraded, failed.", Pane: StatusPane },
  { title: "Banners", note: "A message across a view: what happened, and one next step. The strip form sits under a top bar.", Pane: BannersPane },
  {
    title: "Toasts",
    note: "Bottom right of the window. Done goes after 3 s, info 6 s, warning 10 s; a problem stays. Three at most; older ones fold away.",
    Pane: ToastsPane,
  },
  {
    title: "Dialogs",
    note: "Native <dialog>: focus is trapped inside, Esc cancels, and focus returns to the button that opened it. The safe choice has focus.",
    Pane: DialogsPane,
  },
  {
    title: "Tooltips and coach tips",
    note: "Tooltips name icon-only controls; they show on hover and keyboard focus, and Esc hides them. Coach tips are first-use guidance.",
    Pane: TooltipsPane,
  },
  {
    title: "Menu",
    note: "Look only for now: the drop-down list the mock-ups use for chat actions and the status popover. Keyboard handling arrives with the first screen that opens one.",
    Pane: MenuPane,
  },
  { title: "Empty state", note: "When a list has nothing in it yet: what it is for, and one way to start.", Pane: EmptyPane },
  {
    title: "Navigation",
    note: "The dashboard's icon rail and the Studio's grouped sidebar. Unbuilt screens stay focusable and say why.",
    Pane: NavigationPane,
  },
  { title: "App frame", note: "Title area with the wordmark, rail, top bar and content, as the dashboard window uses them.", Pane: FramePane },
];

function Section({ spec, id }: { spec: SectionSpec; id: string }): ReactElement {
  const { Pane } = spec;
  return (
    <section className="g-section" id={id} aria-labelledby={`${id}-t`}>
      <h2 id={`${id}-t`}>{spec.title}</h2>
      {spec.note && <p>{spec.note}</p>}
      <div className="g-panes">
        {THEMES.map((theme) => (
          <div className="g-pane" data-theme={theme} aria-label={`${spec.title}, ${theme} theme`} key={theme}>
            <span className="chip g-theme">{theme}</span>
            <Pane theme={theme} />
          </div>
        ))}
      </div>
    </section>
  );
}

export function Gallery(): ReactElement {
  const base = useId();
  const [show, setShow] = useState<"both" | "dark" | "light">("both");
  const [density, setDensity] = useState<"comfortable" | "compact" | undefined>(undefined);
  useEffect(() => {
    if (document.querySelector('link[href="gallery.css"]')) return;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "gallery.css";
    document.head.append(link);
  }, []);
  const sectionId = (i: number): string => `g-${base}-${i}`;
  return (
    <div className="gallery" data-show={show} data-density={density}>
      <header className="g-head">
        <div className="grow">
          <h1>Design system</h1>
          <p>
            Every component in every state, dark and light. Development only: Ctrl+Shift+G or #gallery opens it. Forced states (hover, focus, pressed) are
            previews; the live ones respond to the mouse and keyboard.
          </p>
        </div>
        <Spec cap="show">
          <Segmented
            label="Themes shown"
            options={[{ label: "Both" }, { label: "Dark" }, { label: "Light" }]}
            onChange={(i) => setShow((["both", "dark", "light"] as const)[i] ?? "both")}
          />
        </Spec>
        <Spec cap="density">
          <Segmented
            label="Density"
            options={[{ label: "Comfortable" }, { label: "Compact" }]}
            onChange={(i) => setDensity(i === 0 ? "comfortable" : "compact")}
          />
        </Spec>
        <a className="btn ghost" href="#dashboard">
          <Icon name="left" size="sm" />
          Back to Status
        </a>
      </header>
      <nav className="g-toc" aria-label="Gallery sections">
        {SECTIONS.map((s, i) => (
          <Button
            key={s.title}
            label={s.title}
            size="sm"
            variant="ghost"
            onClick={() => document.getElementById(sectionId(i))?.scrollIntoView({ block: "start" })}
          />
        ))}
      </nav>
      {SECTIONS.map((s, i) => (
        <Section key={s.title} spec={s} id={sectionId(i)} />
      ))}
    </div>
  );
}
