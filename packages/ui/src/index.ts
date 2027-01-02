/**
 * Design system shared by both windows and the web deck: tokens, React components, icons.
 * Browser code only. Pages bundle it (with React) from source; see README.md.
 * Styles: link `showsteward-ui.css`.
 */
export { Icon, ICON_NAMES, type IconName, type IconProps, type IconSize } from "./icons/icons.js";
export {
  THEMES,
  DENSITIES,
  ACCENT_COLOURS,
  COLOR_TOKENS,
  TINT_TOKENS,
  SIZE_TOKENS,
  MOTION_TOKENS,
  LAYER_TOKENS,
  CONTRAST_PAIRS,
  type Theme,
  type Density,
  type AccentColour,
  type ColorToken,
  type TintToken,
  type ContrastPair,
} from "./tokens/tokens.js";
export { parseColor, composite, contrastRatio, type Rgba } from "./tokens/contrast.js";
export { Button, buttonClass, useBusy, type ButtonProps, type ButtonVariant, type ButtonSize } from "./components/button.js";
export { Field, Slider, sliderFill, type FieldProps } from "./components/form.js";
export { Tabs, Segmented, type TabsProps, type TabItem, type SegmentedProps, type SegmentedOption } from "./components/tabs.js";
export { nextIndex, type Orientation } from "./components/roving.js";
export { PageColumns } from "./components/page-columns.js";
export {
  Chip,
  HealthChip,
  HealthPill,
  Badge,
  Banner,
  Progress,
  EmptyState,
  HEALTH_LOOK,
  toneClass,
  type Tone,
  type HealthState,
  type ChipProps,
  type BadgeKind,
  type BannerProps,
  type EmptyStateProps,
} from "./components/status.js";
export { ToasterContext, ToastProvider, useToaster, type Toaster, type ToastProviderProps } from "./components/toast.js";
export {
  createToastQueue,
  TOAST_LIFETIME_MS,
  type ToastKind,
  type ToastInput,
  type ToastAction,
  type ToastQueue,
  type ToastState,
} from "./components/toast-queue.js";
export { Dialog, ConfirmDialog, useConfirm, focusReturn, autofocus, type ConfirmOptions, type DialogProps, type FocusTarget } from "./components/dialog.js";
export { Tooltip, mergeRefs, type TooltipOptions, type TooltipPlacement, type TooltipProps } from "./components/tooltip.js";
export { RailItem, NavItem, navKeyDown, type NavItemOptions, type RailItemOptions } from "./components/nav.js";
export { RailPanel, RailPanels, useRailPanel, type RailPanelControl, type RailPanelProps } from "./components/rail-panel.js";
export { Drawer, type DrawerProps } from "./components/drawer.js";
export { ArtThumb, Stage, ART_TONES, type ArtTone, type ArtThumbProps, type StageProps } from "./components/art.js";
// Decision 62: the shared page frame, setting rows, switches and menus every Studio page uses.
export {
  PageHeader,
  Crumbs,
  BackBar,
  PageFrameContext,
  EditorFooter,
  SkipLink,
  SkipPast,
  type PageHeaderProps,
  type Crumb,
  type PageFrame,
  type EditorFooterProps,
  type EditorStatusTone,
} from "./components/page.js";
export {
  SettingRow,
  FoldRow,
  Switch,
  InsertChips,
  type SettingRowProps,
  type FoldRowProps,
  type SettingNames,
  type SwitchProps,
  type InsertChipsProps,
  type InsertValue,
} from "./components/settings.js";
export { MenuButton, Popover, useFloating, type MenuItem, type MenuFilter, type MenuButtonProps, type PopoverProps } from "./components/menu.js";
export { placeBeside, placeFloating, TOO_LITTLE_ROOM, type AnchorBox, type FloatingPlace, type PlaceOptions, type Size } from "./components/place.js";
export { usePopoverClose, givesFocusBack, type PopoverClose, type PopoverFocus } from "./components/popover-close.js";
// S-02's Language: the shared parts spell ShowSteward's own words in British or American English.
export { spell, spellNode, spelt, setSpelling, type Spelling } from "./spelling.js";
