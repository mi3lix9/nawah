// Mute and "Tell me about" in a menu, the same for a chat, a Group and a Room.
import { MUTE_CHOICES, type MuteFor } from "@nawah/client"
import type { ChatRef, NotifyLevel } from "@nawah/contracts"
import { t } from "../../i18n.ts"
import type { MenuItem } from "../../ui/index.ts"
import { LEVELS } from "./levels.ts"

const MUTE = "n:mute:"
const LEVEL = "n:level:"

/** `level` null: a Room that follows its Group. */
export const notifyItems = (o: {
  readonly muted: boolean
  readonly level: NotifyLevel | null
  readonly room?: boolean
}): ReadonlyArray<MenuItem> => [
  o.muted
    ? { value: `${MUTE}off`, label: t("mute.unmute"), icon: "bell" }
    : {
        value: "n:mute",
        label: t("mute.title"),
        icon: "bellOff",
        children: MUTE_CHOICES.map((c) => ({ value: MUTE + c, label: t(`mute.${c}`) })),
      },
  {
    value: "n:level",
    label: t("level.title"),
    icon: "bell",
    children: [
      ...(o.room ? [{ value: `${LEVEL}group`, label: t("level.group"), checked: o.level === null }] : []),
      ...LEVELS.map((l) => ({ value: LEVEL + l, label: t(`level.${l}`), checked: o.level === l })),
    ],
  },
]

/** Runs a picked item; false when it isn't one of them. */
export const pickNotify = (
  value: string,
  chat: ChatRef,
  act: {
    readonly mute: (chat: ChatRef, choice: MuteFor | null) => void
    readonly level: (chat: ChatRef, level: NotifyLevel | null) => void
  },
): boolean => {
  if (value.startsWith(MUTE)) act.mute(chat, value === `${MUTE}off` ? null : (value.slice(MUTE.length) as MuteFor))
  else if (value.startsWith(LEVEL))
    act.level(chat, value === `${LEVEL}group` ? null : (value.slice(LEVEL.length) as NotifyLevel))
  else return false
  return true
}
