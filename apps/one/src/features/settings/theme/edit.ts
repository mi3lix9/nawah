// Changing the theme: every change shows at once, belongs to this device, and makes a ready theme "Custom".
import { customTheme, type NawahTheme, type Wallpaper } from "@nawah/ui/theme"
import { getUi, setUi } from "../../../app/ui.ts"
import { markSaved } from "../save.ts"

/** The ready theme my changes began from, and its photo: what "Undo my changes" goes back to. */
let before: { readonly theme: NawahTheme; readonly image: string | null } | null = null
export const canUndo = (theme: NawahTheme, image: string | null) =>
  before !== null && (before.theme !== theme || before.image !== image)
export const undoEdits = () => {
  if (!before) return
  setUi({ chatTheme: before.theme, wallpaperImage: before.image })
  before = null
  markSaved()
}

export const pickTheme = (chatTheme: NawahTheme) => {
  before = null
  setUi({ chatTheme })
  markSaved()
}

const edit = (f: (theme: NawahTheme) => NawahTheme, image?: string | null) => {
  const { chatTheme, wallpaperImage } = getUi()
  if (chatTheme.name !== "Custom" || before === null) before = { theme: chatTheme, image: wallpaperImage }
  setUi({ chatTheme: f(chatTheme), ...(image === undefined ? {} : { wallpaperImage: image }) })
  markSaved()
}

export const setAccent = (accent: string) => edit((th) => customTheme(th, { ...th, accent }))

/** 1 to 4 colors; none: the same as buttons. */
export const setBubble = (bubble: ReadonlyArray<string>) =>
  edit((th) => {
    const { bubble: _, ...rest } = th
    return customTheme(th, bubble.length ? { ...rest, bubble } : rest)
  })

/** The buttons or the bubbles of a ready theme, by day and by night. */
export const takeFrom = (ready: NawahTheme, what: "accent" | "bubble") =>
  edit((th) => {
    const own = what === "accent" ? ready.accent : (ready.bubble ?? [ready.accent])
    const next = customTheme({ ...th, [what]: undefined }, { ...th, [what]: own })
    const look = (s: "light" | "dark") => {
      const color = ready[s]?.[what]
      return color || next[s] ? { [s]: { ...next[s], ...(color ? { [what]: color } : {}) } } : {}
    }
    return { ...next, ...look("light"), ...look("dark") }
  })

/** A wallpaper, or none; it takes a photo's place. */
export const setWallpaper = (wallpaper: Wallpaper | null) =>
  edit((th) => {
    const { wallpaper: _, ...rest } = th
    return customTheme(th, wallpaper ? { ...rest, wallpaper } : rest)
  }, null)

export const setPhoto = (image: string | null) => edit((th) => th, image)
