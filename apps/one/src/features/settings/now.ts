// What each setting is now, in a few words: the values in the Settings list and in My account.
import { rulesPaused, type Store, themeName } from "@nawah/client"
import { useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import type { PushState } from "./push.ts"

/** Status rules: how many are on, or that they are paused or off. */
export const rulesWord = (store: Store, now: number) => {
  const s = store.statusRules
  const on = s.groups.filter((g) => g.enabled).length
  return on === 0 ? t("set.off") : rulesPaused(s, now) ? t("rules.paused") : t("set.rulesOn", { count: on })
}

export const pushWord = (push: PushState) =>
  push === "none" ? t("set.pushNone") : typeof push === "string" ? "" : t(push.settings.enabled ? "set.on" : "set.off")

/** "Classic · Dark". */
export const useThemeWord = () => {
  const name = useUi((u) => u.chatTheme.name)
  const mode = useUi((u) => u.theme)
  return `${themeName(name)} · ${t(`me.${mode}`)}`
}
