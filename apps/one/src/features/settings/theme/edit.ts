// Changing the theme: every change shows at once, belongs to this device, and makes a ready theme "Custom".
import { customTheme, type NawahTheme, type Wallpaper } from "@nawah/ui/theme"
import { getUi, setUi } from "../../../app/ui.ts"
import { t } from "../../../i18n.ts"
import { toasts } from "../../../ui/toasts.ts"
import { markSaved } from "../save.ts"
import { type Look, withLook } from "./look.ts"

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

/** A ready theme, or a pasted one. In place of one I made it can be taken back: mine is nowhere else. */
export const pickTheme = (chatTheme: NawahTheme) => {
  const mine = getUi().chatTheme
  const began = before
  before = null
  setUi({ chatTheme })
  markSaved()
  if (mine.name === "Custom" && chatTheme !== mine)
    toasts.show(t("set.themeReplaced"), {
      label: t("con.undo"),
      onClick: () => {
        before = began
        setUi({ chatTheme: mine })
      },
    })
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
export const takeFrom = (ready: NawahTheme, what: Look) => edit((th) => withLook(th, ready, what))

/** What `setWallpaper` makes of a theme. */
export const withWallpaper = (th: NawahTheme, wallpaper: Wallpaper | null): NawahTheme => {
  const { wallpaper: _, ...rest } = th
  return customTheme(th, wallpaper ? { ...rest, wallpaper } : rest)
}
/** A wallpaper, or none; it takes a photo's place. */
export const setWallpaper = (wallpaper: Wallpaper | null) => edit((th) => withWallpaper(th, wallpaper), null)

export const setPhoto = (image: string | null) => edit((th) => th, image)
