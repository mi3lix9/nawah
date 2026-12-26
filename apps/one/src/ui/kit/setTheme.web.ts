import { writePref } from "../../session/storage.ts"

export const isDark = () => document.documentElement.getAttribute("data-theme") === "dark"
/** The kit page's light/dark switch: the tokens key off `:root[data-theme]`. */
export const setTheme = (theme: "light" | "dark") => document.documentElement.setAttribute("data-theme", theme)
/** The language is read once, at the start: the page loads again. */
export const setLanguage = (locale: "en" | "ar") => {
  writePref("locale", locale)
  location.reload()
}
