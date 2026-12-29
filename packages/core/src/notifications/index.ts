/**
 * Notifications (X-08) and the main window's other shared states: test mode (D-21) and the
 * start-up report for settings that could not be read (X-06).
 */
export { dashboardLayoutArea, guidanceArea, mainIconsArea, notificationsArea } from "./area.js";
export {
  CONNECTION_GRACE_MS,
  createNotifications,
  eventNotice,
  routeNotice,
  type Notifications,
  type NotificationsDeps,
  type ObsView,
  type TwitchView,
} from "./notifications.js";
export { createStartupReport, type StartupReporter } from "./startup.js";
export { sampleChatLines } from "./test-lines.js";
