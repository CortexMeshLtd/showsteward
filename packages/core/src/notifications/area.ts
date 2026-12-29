/**
 * The settings areas of the main window's shared states: X-08's notification preferences, what
 * the dashboard has already shown once (X-11's tips, X-09's "What's new"), the dashboard's
 * panel layouts (D-01, D-02, D-24), and the icons in its bar (D-62).
 */
import {
  DEFAULT_DASHBOARD_LAYOUTS,
  DEFAULT_GUIDANCE,
  DEFAULT_MAIN_ICONS,
  DEFAULT_NOTIFICATION_PREFS,
  migrateDashboardLayoutsV1,
  parseDashboardLayouts,
  parseGuidance,
  parseMainIcons,
  parseNotificationPrefs,
  type DashboardLayouts,
  type GuidanceSettings,
  type MainIconsSettings,
  type NotificationPrefs,
} from "@showsteward/protocol";
import { defineArea } from "../settings/index.js";

export const notificationsArea = defineArea<NotificationPrefs>({
  name: "notifications",
  version: 1,
  defaults: DEFAULT_NOTIFICATION_PREFS,
  parse: parseNotificationPrefs,
});

export const guidanceArea = defineArea<GuidanceSettings>({
  name: "guidance",
  version: 1,
  defaults: DEFAULT_GUIDANCE,
  parse: parseGuidance,
});

/**
 * The dashboard's three layouts and which one is on show (dashboard-layout.ts in the protocol).
 * Version 1 kept columns of stacked panels; version 2 keeps a tree of rows and columns, so panels
 * can sit side by side anywhere (decision 42).
 */
export const dashboardLayoutArea = defineArea<DashboardLayouts>({
  name: "dashboard-layout",
  version: 2,
  defaults: DEFAULT_DASHBOARD_LAYOUTS,
  parse: parseDashboardLayouts,
  migrations: [{ from: 1, migrate: migrateDashboardLayoutsV1 }],
});

/** D-62 (decision 95): which icons are in the main window's bar. The same for every profile. */
export const mainIconsArea = defineArea<MainIconsSettings>({
  name: "main-icons",
  version: 1,
  defaults: DEFAULT_MAIN_ICONS,
  parse: parseMainIcons,
});
