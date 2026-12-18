/** The kit page's light/dark switch: the tokens key off `:root[data-theme]`. */
export const setTheme = (theme: "light" | "dark") => document.documentElement.setAttribute("data-theme", theme)
