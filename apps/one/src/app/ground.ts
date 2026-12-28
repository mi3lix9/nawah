// What a phone shows for a moment where the app hasn't drawn yet: under a keyboard on its way up, or in a window that
// just unfolded. It is one plain color, so in a conversation it is the wallpaper's own, on the whole.

/** The average of the hex colors in a fill (a color, or a gradient of some); `fallback` when it has none. */
export const averageOf = (fill: string | undefined, fallback: string): string => {
  const colors = fill?.match(/#[0-9a-f]{6}\b/gi) ?? []
  if (colors.length === 0) return fallback
  const part = (at: number) =>
    Math.round(colors.reduce((sum, c) => sum + Number.parseInt(c.slice(at, at + 2), 16), 0) / colors.length)
      .toString(16)
      .padStart(2, "0")
  return `#${part(1)}${part(3)}${part(5)}`
}

/** Whether this address shows messages over the wallpaper. */
export const overWallpaper = (path: string) => /^\/(c|t|ch|feed)\/.|^\/g\/[^/]+\/(r|ch)\/./.test(path)
