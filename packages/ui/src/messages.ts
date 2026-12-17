// Words the ui package shows. Each app has its own catalog on top of these and @nawah/client's.
import { makeT, type Translation } from "./i18n.ts"

export const uiEn = {
  "dot.online": "Online",
  "dot.away": "Away",
  "dot.dnd": "Do not disturb",
  "dot.offline": "Offline",
  "dot.idle": "Idle",
  "dot.working": "Working",
  "dot.needs-you": "Needs you",
  "dot.off": "Off",
  dismiss: "Dismiss",
  "badge.bot": "BOT",
} as const

export const uiAr: Translation<typeof uiEn> = {
  "dot.online": "متصل",
  "dot.away": "بعيد",
  "dot.dnd": "عدم الإزعاج",
  "dot.offline": "غير متصل",
  "dot.idle": "خامل",
  "dot.working": "يعمل",
  "dot.needs-you": "يحتاجك",
  "dot.off": "متوقف",
  dismiss: "إغلاق",
  "badge.bot": "بوت",
}

export const tUi = makeT(uiEn, uiAr)
