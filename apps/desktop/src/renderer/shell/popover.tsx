/**
 * A panel that opens under a button in the top bar (mock-up `.menu.pop`): D-04's connections and
 * D-21's test menu. The one shared pop-over is in the design system now (packages/ui menu.tsx,
 * decision 62): placed inside the window, above the button when there is no room below, and
 * scrolling inside itself in a short window. Kept here so existing imports still work.
 */
export { Popover, type PopoverProps } from "@showsteward/ui";
