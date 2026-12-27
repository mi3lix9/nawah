// The account menu (shadcn's NavUser): right click or a long press on my photo, the Settings tab. Status, Do not
// disturb, Profile, Sign out. A tap on the tab opens Settings, where status sits under my profile too.
import { presenceOf, timeLabel } from "@nawah/client"
import type { PersonWithStatus } from "@nawah/contracts"
import { type Dot, dotLabel } from "@nawah/ui/names"
import type { ReactNode } from "react"
import { navigate, settingsHref } from "../../app/nav.ts"
import { customWords, myStatus } from "../../app/select.ts"
import { openSheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useAuth, useSessionState } from "../../session/provider.tsx"
import { cn, ContextMenu, type ContextMenuItem, Menu, press } from "../../ui/index.ts"
import { useStatusActions } from "../status/actions.ts"
import { PersonAvatar } from "./avatars.tsx"

const Header = ({ me }: { me: PersonWithStatus }) => {
  const st = myStatus(useSessionState().store, me)
  return (
    <div className="flex items-center gap-3 px-2 py-2">
      <PersonAvatar person={me.person} size={36} dot={st.dnd ? "dnd" : st.presence} />
      <div className="min-w-0 leading-tight">
        <p dir="auto" className="truncate text-body font-semibold">
          {me.person.displayName}
        </p>
        <p dir="ltr" className="truncate text-meta text-muted">
          @{me.person.handle}
        </p>
      </div>
    </div>
  )
}

const useAccountMenu = (me: PersonWithStatus) => {
  const { store } = useSessionState()
  const auth = useAuth()
  const status = useStatusActions()
  const st = myStatus(store, me)
  const custom = st.custom
  const items: ReadonlyArray<ContextMenuItem> = [
    {
      value: "status",
      label: custom
        ? custom.until
          ? `${customWords(custom)} · ${t("me.clearsAt", { time: timeLabel(custom.until) })}`
          : customWords(custom)
        : t("setStatus"),
      icon: "smile",
      separated: true,
    },
    ...(custom ? [{ value: "clear", label: t("clearStatus"), icon: "close" as const }] : []),
    {
      value: "auto",
      label: st.dnd ? t("automatic") : `${t("automatic")} · ${dotLabel(st.presence)}`,
      ...(st.dnd ? {} : { icon: "check" as const }),
      checked: !st.dnd,
      separated: true,
    },
    { value: "dnd", label: t("presence.dnd"), ...(st.dnd ? { icon: "check" as const } : {}), checked: st.dnd },
    { value: "profile", label: t("mySettings.profile"), icon: "user", separated: true },
    { value: "signOut", label: t("common.signOut"), icon: "logout", separated: true },
  ]
  return {
    items,
    pick: (v: string) => {
      if (v === "status") openSheet({ _tag: "Status" })
      else if (v === "clear") void status.clear()
      else if (v === "auto" ? st.dnd : v === "dnd" ? !st.dnd : false) void status.toggleDnd()
      else if (v === "profile") navigate(settingsHref("profile"))
      else if (v === "signOut") void auth.signOut()
    },
  }
}

/** `children` (the Settings tab) opens the account menu on a right click or a long press. */
export const AccountMenu = ({
  me,
  className,
  children,
}: {
  me: PersonWithStatus
  className?: string
  children: ReactNode
}) => {
  const { items, pick } = useAccountMenu(me)
  return (
    <ContextMenu label={t("accountMenu")} header={<Header me={me} />} items={items} className={className} onPick={pick}>
      {children}
    </ContextMenu>
  )
}

/** My photo before the search: a press opens the same menu. */
export const AccountButton = ({ me, dnd, dot }: { me: PersonWithStatus; dnd: boolean; dot: Dot }) => {
  const { items, pick } = useAccountMenu(me)
  return (
    <Menu
      label={t("accountMenu")}
      align="start"
      items={items}
      onPick={pick}
      trigger={
        <button
          type="button"
          className={cn("-ms-1 flex h-hit w-hit shrink-0 items-center justify-center rounded-pill", press)}
        >
          <span className="sr-only">
            {[t("accountMenu"), dnd ? t("presence.dnd") : null].filter(Boolean).join(", ")}
          </span>
          <PersonAvatar person={me.person} size={36} dot={dnd ? "dnd" : dot} />
        </button>
      }
    />
  )
}

/** My photo at the start of a tab's list: my status and my account, one press away from every tab. */
export const MyPhoto = () => {
  const { store } = useSessionState()
  const { me } = store
  return me ? <AccountButton me={me} dnd={myStatus(store, me).dnd} dot={presenceOf(store, me)} /> : null
}
