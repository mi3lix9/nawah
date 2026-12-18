// Screen classes by window width, as Material's window size classes: phone, foldable (open), tablet or desktop.
export type SizeClass = "phone" | "foldable" | "tablet"

/**
 * Material 3 breakpoints: compact under 600dp, medium 600–839dp, expanded 840dp and up. A compact height (under
 * 480dp: a phone on its side) stays one pane, as Telegram does; two panes there leave room for one message.
 */
export const sizeClassFor = (width: number, height = Infinity): SizeClass =>
  height < 480 || width < 600 ? "phone" : width >= 840 ? "tablet" : "foldable"
