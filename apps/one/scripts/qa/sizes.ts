/** The windows a screen is looked at in: width → height. */
export const HEIGHTS: Readonly<Record<number, number>> = {
  320: 640, 390: 844, 844: 390, 700: 900, 1024: 768, 1440: 900, 1920: 1080,
} // prettier-ignore
export const MODES = ["light", "dark", "ar", "reduced"] as const
/** Text at 200% (the root's font size at 32 px): only when it is asked for, on phones. */
export const LARGE = { mode: "large", widths: [320, 390] } as const
