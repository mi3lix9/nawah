/** The windows a screen is looked at in: width → height. */
export const HEIGHTS: Readonly<Record<number, number>> = {
  320: 640, 390: 844, 844: 390, 700: 900, 1024: 768, 1440: 900, 1920: 1080,
} // prettier-ignore
export const MODES = ["light", "dark", "ar", "reduced"] as const
