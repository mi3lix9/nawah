// The server owner's starting accent and language (specs/server-owner §8): they show until the person picks their own.
import type { ServerInfo } from "@nawah/contracts"
import { locale, resolveLocale } from "@nawah/ui/i18n"
import { startTheme } from "@nawah/ui/theme"
import { One } from "one"
import { restart } from "../app/restart" // no extension: the platform file wins
import { getUi, setUi } from "../app/ui.ts"
import type { Server } from "./server.ts"
import { savedInfo } from "./serverInfo.ts"
import { readPref, writePref } from "./storage.ts"

/** The language to run in: mine (also when I picked the device's), else the server's, else the device's. */
export const startLocale = (info: ServerInfo) =>
  resolveLocale(
    readPref("locale") ?? info.rules.language,
    One.Localization.getLocales().map((l) => l.languageTag),
  )

/** The server's accent, unless I picked a theme. */
export const applyServerLook = (info: ServerInfo) => {
  if (readPref("chatTheme") !== null) return
  const theme = startTheme(info.rules.accent)
  if (theme.accent === getUi().chatTheme.accent) return
  setUi({ chatTheme: theme })
  writePref("chatTheme", null) // still nobody's choice, also when it is plain Classic
}

/** The language is read once at start: another one restarts the app, as in Settings › Language. Only when the answer was
 *  kept (storage can fail), or each start would restart again. */
export const followServerLanguage = (server: Server | null) => {
  const info = savedInfo(server)
  if (info && startLocale(info) !== locale()) restart()
}
