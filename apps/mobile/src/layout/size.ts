// Screen classes by window width, as Material's window size classes: phone, foldable (open), tablet or desktop.
export type SizeClass = "phone" | "foldable" | "tablet"

/** Material 3 breakpoints: compact under 600dp, medium 600–839dp, expanded 840dp and up. */
export const sizeClassFor = (width: number): SizeClass =>
  width >= 840 ? "tablet" : width >= 600 ? "foldable" : "phone"
