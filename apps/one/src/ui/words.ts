// The words the components say themselves. Everything else comes from the screen that uses them.
import { makeT, type Translation } from "@nawah/ui/i18n"

const en = {
  bot: "Bot",
  back: "Back",
  close: "Close",
  cancel: "Cancel",
  clear: "Clear",
  undo: "Undo",
  loading: "Loading",
  tryAgain: "Try again",
  failedTitle: "This didn't load",
  failedText: "The server didn't answer. Check your internet, then try again.",
  notices: "Notices",
} as const

const ar: Translation<typeof en> = {
  bot: "بوت",
  back: "رجوع",
  close: "إغلاق",
  cancel: "إلغاء",
  clear: "مسح",
  undo: "تراجع",
  loading: "جارٍ التحميل",
  tryAgain: "إعادة المحاولة",
  failedTitle: "تعذّر التحميل",
  failedText: "لم يجب الخادم. تحقق من الإنترنت ثم حاول مجددًا.",
  notices: "التنبيهات",
}

export const word = makeT(en, ar)
