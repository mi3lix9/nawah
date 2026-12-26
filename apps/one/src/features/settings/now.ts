// What each setting is now, in a few words: the values in the Settings list and in My account.
import { rulesPaused, type Store, themeName } from "@nawah/client"
import { useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import type { PushState } from "./push.ts"
import type { Permission } from "./pushDevice.ts"

/** Status rules: how many are on, or that they are paused or off. */
export const rulesWord = (store: Store, now: number) => {
  const s = store.statusRules
  const on = s.groups.filter((g) => g.enabled).length
  return on === 0 ? t("set.off") : rulesPaused(s, now) ? t("rules.paused") : t("set.rulesOn", { count: on })
}

/** `here`: this device's permission. On everywhere but here is said, for that is what someone looks for. */
export const pushWord = (push: PushState, here: Permission | null) =>
  push === "none"
    ? t("set.pushNone")
    : typeof push === "string"
      ? ""
      : !push.settings.enabled
        ? t("set.off")
        : here === "refused"
          ? t("push.blocked")
          : here === "ask"
            ? t("set.pushHere")
            : t("set.on")

/** "Classic · Dark". */
export const useThemeWord = () => {
  const name = useUi((u) => u.chatTheme.name)
  const mode = useUi((u) => u.theme)
  return `${themeName(name)} · ${t(`me.${mode}`)}`
}
