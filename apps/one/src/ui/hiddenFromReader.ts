/** What goes with `inert`: on iOS that takes the taps, and VoiceOver still finds everything in there (One 3.11.1). */
export const hiddenFromReader = (hidden: boolean): { "aria-hidden"?: true } =>
  process.env.ONE_PLATFORM === "ios" && hidden ? { "aria-hidden": true } : {}
