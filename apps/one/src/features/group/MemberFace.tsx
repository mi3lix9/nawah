import { botDot, botStateWords, statusWords } from "@nawah/client"
import { formatNumber } from "@nawah/ui/i18n"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { BotAvatar, PersonAvatar } from "../shell/avatars.tsx"
import type { Member, MemberItem } from "./memberList.ts"

/** `plain`: without the dot of who is here. */
export const MemberFace = ({ m, size = 40, plain = false }: { m: Member; size?: number; plain?: boolean }) => {
  const { store } = useSessionState()
  return m.kind === "person" ? (
    <PersonAvatar person={m.p.person} size={size} {...(plain ? {} : { dot: m.presence })} />
  ) : (
    <BotAvatar bot={m.b.bot} size={size} {...(plain ? {} : { dot: botDot(store, m.b) })} />
  )
}

/** What a member does now, under their name. */
export const useMemberLine = () => {
  const { store } = useSessionState()
  return (m: Member) =>
    m.kind === "person"
      ? statusWords(store, m.p, Date.now())
      : botStateWords(botDot(store, m.b), (store.botStatus[m.id] ?? m.b.status).detail)
}

/** "Designers · 12" */
export const headWords = (item: Extract<MemberItem, { kind: "head" }>) =>
  [
    item.title === null ? (item.role?.name ?? "") : t(`gs.${item.title}`),
    item.count === null ? "" : formatNumber(item.count),
  ]
    .filter(Boolean)
    .join(" · ")
