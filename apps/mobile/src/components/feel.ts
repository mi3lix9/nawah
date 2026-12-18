// Haptics, and the destructive confirm that goes with them. Both no-ops where the phone has no haptics.
import * as Haptics from "expo-haptics"
import { Alert } from "react-native"
import { t } from "../i18n/index.ts"

/** A light tick: a toggle, a picked option, a tab. */
export const tick = () => void Haptics.selectionAsync().catch(() => {})

/** A warning buzz, as a destructive confirm opens. */
export const warn = () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {})

/** A success buzz: joined, created. */
export const success = () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})

/** "Delete …?" with Cancel and a red action; buzzes as it opens. */
export const confirmDestructive = (o: { title: string; body?: string; action: string; onConfirm: () => void }) => {
  warn()
  Alert.alert(o.title, o.body, [
    { text: t("common.cancel"), style: "cancel" },
    { text: o.action, style: "destructive", onPress: o.onConfirm },
  ])
}
