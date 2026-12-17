import AsyncStorage from "@react-native-async-storage/async-storage"
import { type LocalePref, resolveLocale, setLocale } from "@nawah/ui/i18n"
import { reloadAppAsync } from "expo"
import { getLocales } from "expo-localization"
import { I18nManager } from "react-native"
import { startupLocale } from "./i18n/index.ts"

const LOCALE_KEY = "nawah.locale"
/** The direction the last automatic reload aimed for, so a reload that didn't take isn't repeated. */
const TRIED_KEY = "nawah.localeReload"

const systemTags = () => getLocales().map((l) => l.languageTag)
const read = (k: string) => AsyncStorage.getItem(k).catch(() => null)

export const loadLocalePref = async (): Promise<LocalePref> => {
  const p = await read(LOCALE_KEY)
  return p === "en" || p === "ar" ? p : "system"
}

/** Before the first render: sets the locale and the layout direction; restarts once if the direction changed. */
export const startLocale = async (): Promise<void> => {
  const [pref, tried] = await Promise.all([read(LOCALE_KEY), read(TRIED_KEY)])
  const s = startupLocale({
    pref,
    systemTags: systemTags(),
    isRTL: I18nManager.isRTL,
    triedRtl: tried === null ? null : tried === "rtl",
  })
  setLocale(s.locale)
  // allowRTL(false) too: forceRTL(false) alone leaves an Arabic-language phone right to left.
  I18nManager.allowRTL(s.rtl)
  I18nManager.forceRTL(s.rtl)
  if (s.needsReload) {
    // Reload only once the attempt is stored: without it, a reload that doesn't take would repeat forever.
    const stored = await AsyncStorage.setItem(TRIED_KEY, s.rtl ? "rtl" : "ltr").then(
      () => true,
      () => false,
    )
    if (stored) await reloadAppAsync("layout direction changed")
  } else if (tried !== null && s.rtl === I18nManager.isRTL) {
    void AsyncStorage.removeItem(TRIED_KEY).catch(() => {})
  }
}

/** Me → Language: saved on this phone, then the app restarts in the new language and direction. */
export const setLocalePref = async (pref: LocalePref) => {
  await AsyncStorage.setItem(LOCALE_KEY, pref).catch(() => {})
  await AsyncStorage.removeItem(TRIED_KEY).catch(() => {})
  const rtl = resolveLocale(pref, systemTags()) === "ar"
  I18nManager.allowRTL(rtl)
  I18nManager.forceRTL(rtl)
  await reloadAppAsync("language changed")
}
