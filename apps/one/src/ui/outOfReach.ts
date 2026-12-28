const IOS = process.env.ONE_PLATFORM === "ios"

/** `inert`, for a screen reader too: on iOS that only takes the taps, and VoiceOver finds everything in there (One 3.11.1). */
export const outOfReach = (out: boolean): { inert: boolean; "aria-hidden"?: true } => ({
  inert: out,
  ...(IOS && out ? { "aria-hidden": true as const } : {}),
})

/** The class for that element. iOS draws the children of a plain box beside it, where `aria-hidden` doesn't reach them;
 *  a box with a stacking context of its own holds them. */
export const OWN_VIEW = IOS ? "isolate" : ""
